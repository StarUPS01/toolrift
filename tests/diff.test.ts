import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { diffCatalogs } from "../src/diff/diff-catalogs.ts";
import { normalizeCatalog } from "../src/parsers/normalize.ts";
import { formatDiffMarkdown } from "../src/reporters/markdown.ts";

test("detects breaking changes, annotation weakening, and token deltas", () => {
  const base = normalizeCatalog(
    {
      tools: [
        {
          name: "search_docs",
          description: "Search documentation pages.",
          annotations: { readOnlyHint: true, openWorldHint: false },
          inputSchema: {
            type: "object",
            additionalProperties: false,
            required: ["query"],
            properties: {
              query: { type: "string", description: "Search query." },
              mode: { type: "string", enum: ["fast", "deep"], description: "Search mode." },
            },
          },
        },
        {
          name: "legacy_ping",
          description: "Legacy health check endpoint.",
          annotations: { readOnlyHint: true, openWorldHint: false },
          inputSchema: { type: "object", additionalProperties: false, required: [], properties: {} },
        },
      ],
    },
    { source: "base.json" },
  );

  const head = normalizeCatalog(
    {
      tools: [
        {
          name: "search_docs",
          description: "Search documentation pages with workspace scoping.",
          annotations: { readOnlyHint: false, openWorldHint: true },
          inputSchema: {
            type: "object",
            additionalProperties: false,
            required: ["query", "workspaceId"],
            properties: {
              query: { type: "string", description: "Search query." },
              mode: { type: "string", enum: ["fast"], description: "Search mode." },
              workspaceId: { type: "string", description: "Required workspace ID." },
            },
          },
        },
      ],
    },
    { source: "head.json" },
  );

  const diff = diffCatalogs(base, head, { config: DEFAULT_CONFIG, failOn: "breaking" });
  const kinds = new Set(diff.items.map((i) => i.kind));

  assert.equal(diff.summary.passed, false);
  assert.ok(kinds.has("tool-removed"));
  assert.ok(kinds.has("param-added-required"));
  assert.ok(kinds.has("enum-values-removed"));
  assert.ok(kinds.has("annotation-weakened"));
  assert.equal(diff.toolCountDelta, -1);

  const md = formatDiffMarkdown(diff);
  assert.match(md, /<!-- toolrift-report -->/);
  assert.match(md, /search_docs/);
  assert.match(md, /legacy_ping/);
});

test("passes non-breaking optional parameter addition", () => {
  const base = normalizeCatalog({
    tools: [
      {
        name: "list_users",
        description: "List workspace users.",
        annotations: { readOnlyHint: true, openWorldHint: false },
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["orgId"],
          properties: {
            orgId: { type: "string", description: "Organization ID." },
          },
        },
      },
    ],
  });

  const head = normalizeCatalog({
    tools: [
      {
        name: "list_users",
        description: "List workspace users.",
        annotations: { readOnlyHint: true, openWorldHint: false },
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["orgId"],
          properties: {
            orgId: { type: "string", description: "Organization ID." },
            cursor: { type: "string", description: "Optional pagination cursor." },
          },
        },
      },
    ],
  });

  const diff = diffCatalogs(base, head, {
    config: { ...DEFAULT_CONFIG, providers: ["mcp"] },
    failOn: "breaking",
  });
  assert.equal(diff.summary.breaking, 0);
  assert.equal(diff.summary.nonBreaking, 1);
  assert.equal(diff.summary.passed, true);
});

test("flags new OpenAI strict-mode error when optional param omits required/nullability", () => {
  const base = normalizeCatalog({
    tools: [
      {
        name: "list_users",
        description: "List workspace users.",
        annotations: { readOnlyHint: true, openWorldHint: false },
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["orgId"],
          properties: {
            orgId: { type: "string", description: "Organization ID." },
          },
        },
      },
    ],
  });

  const head = normalizeCatalog({
    tools: [
      {
        name: "list_users",
        description: "List workspace users.",
        annotations: { readOnlyHint: true, openWorldHint: false },
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["orgId"],
          properties: {
            orgId: { type: "string", description: "Organization ID." },
            cursor: { type: "string", description: "Optional pagination cursor." },
          },
        },
      },
    ],
  });

  const diff = diffCatalogs(base, head, { config: DEFAULT_CONFIG, failOn: "breaking" });
  assert.equal(diff.summary.newErrors, 1);
  assert.equal(diff.summary.passed, false);
});
