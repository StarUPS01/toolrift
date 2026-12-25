import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { normalizeCatalog } from "../src/parsers/normalize.ts";
import { autoFixStrictCatalog } from "../src/rules/autofix.ts";
import { checkCatalog } from "../src/rules/engine.ts";
import { startUiServer } from "../src/ui-server.ts";

const ROOT = resolve(import.meta.dirname, "..");

test("autoFixStrictCatalog resolves OpenAI strict-mode schema errors", () => {
  const broken = normalizeCatalog({
    tools: [
      {
        name: "create_filter",
        description: "Filter records using optional criteria and pattern constraints.",
        annotations: { readOnlyHint: true, openWorldHint: false },
        inputSchema: {
          type: "object",
          required: ["query"],
          properties: {
            query: {
              type: "string",
              description: "Search query text.",
              minLength: 2,
            },
            status: {
              type: "string",
              description: "Optional status filter.",
              default: "open",
              pattern: "^(open|closed)$",
            },
            filter: {
              oneOf: [
                { type: "string", description: "Tag name." },
                { type: "integer", description: "Tag ID." },
              ],
              description: "Tag selector.",
            },
          },
        },
      },
    ],
  });

  const before = checkCatalog(broken, DEFAULT_CONFIG);
  assert.ok(before.summary.errors > 0);

  const fixed = autoFixStrictCatalog(broken);
  const after = checkCatalog(fixed, DEFAULT_CONFIG);
  const openAiErrors = after.findings.filter(
    (f) => f.severity === "error" && f.ruleId.startsWith("openai/"),
  );
  assert.equal(openAiErrors.length, 0);
  assert.equal(fixed.tools[0]?.inputSchema.additionalProperties, false);
  assert.deepEqual(fixed.tools[0]?.inputSchema.required, ["query", "status", "filter"]);
});

test("built browser playground engine loads without node:* dependencies", async () => {
  const browserEntry = resolve(ROOT, "docs/engine/browser.js");
  assert.equal(existsSync(browserEntry), true);

  const mod = (await import(browserEntry)) as {
    normalizeCatalog: typeof normalizeCatalog;
    checkCatalog: typeof checkCatalog;
    DEFAULT_CONFIG: typeof DEFAULT_CONFIG;
  };
  const catalog = mod.normalizeCatalog({
    tools: [
      {
        name: "get_status",
        description: "Fetch service health state.",
        annotations: { readOnlyHint: true, openWorldHint: false },
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: [],
          properties: {},
        },
      },
    ],
  });
  const report = mod.checkCatalog(catalog, mod.DEFAULT_CONFIG);
  assert.equal(report.summary.passed, true);
});

test("startUiServer serves static assets, bootstrap catalogs, and live stdio inspection", async () => {
  const handle = await startUiServer({
    port: 0,
    config: DEFAULT_CONFIG,
    target: resolve(ROOT, "examples/head-mcp.json"),
    baseTarget: resolve(ROOT, "examples/clean-mcp.json"),
  });

  try {
    const htmlRes = await fetch(`${handle.url}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get("content-type") ?? "", /text\/html/);
    const html = await htmlRes.text();
    assert.match(html, /toolrift/);

    const jsRes = await fetch(`${handle.url}/engine/browser.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get("content-type") ?? "", /javascript/);

    const traversalRes = await fetch(`${handle.url}/..%2Fpackage.json`);
    assert.equal(traversalRes.status, 404);

    const bootRes = await fetch(`${handle.url}/api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = (await bootRes.json()) as {
      mode: string;
      initialTab: string;
      headCatalog?: { tools: unknown[] };
      baseCatalog?: { tools: unknown[] };
    };
    assert.equal(boot.mode, "local");
    assert.equal(boot.initialTab, "diff");
    assert.equal(boot.headCatalog?.tools.length, 2);
    assert.equal(boot.baseCatalog?.tools.length, 2);

    const inspectRes = await fetch(`${handle.url}/api/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stdio: `${process.execPath} "${resolve(ROOT, "examples/mock-mcp-server.mjs")}"`,
      }),
    });
    assert.equal(inspectRes.status, 200);
    const inspectBody = (await inspectRes.json()) as {
      catalog: { tools: Array<{ name: string }> };
    };
    assert.equal(inspectBody.catalog.tools[0]?.name, "ping_service");
  } finally {
    await handle.close();
  }
});
