import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "..");
const CLI = resolve(ROOT, "src/cli.ts");
const ACTION = resolve(ROOT, "src/action.ts");

test("CLI check passes on clean-mcp.json and emits SARIF", async () => {
  const { stdout } = await execFileAsync(
    process.execPath,
    [CLI, "check", "examples/clean-mcp.json", "--format", "sarif"],
    { cwd: ROOT },
  );
  const sarif = JSON.parse(stdout) as { version: string; runs: Array<{ results: unknown[] }> };
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs[0]?.results.length, 0);
});

test("CLI check passes on openai-chat-tools.json with openai-strict", async () => {
  const { stdout } = await execFileAsync(
    process.execPath,
    [CLI, "check", "examples/openai-chat-tools.json", "--providers", "openai-strict"],
    { cwd: ROOT },
  );
  assert.match(stdout, /PASSED/);
});

test("CLI check fails with exit code 1 on broken-tools.json", async () => {
  await assert.rejects(
    execFileAsync(process.execPath, [CLI, "check", "examples/broken-tools.json", "--format", "json"], {
      cwd: ROOT,
    }),
    (err: { code?: number; stdout?: string }) => {
      assert.equal(err.code, 1);
      const parsed = JSON.parse(err.stdout ?? "{}") as { summary?: { errors?: number } };
      assert.ok((parsed.summary?.errors ?? 0) > 0);
      return true;
    },
  );
});

test("CLI diff detects breaking changes between clean-mcp.json and head-mcp.json", async () => {
  await assert.rejects(
    execFileAsync(
      process.execPath,
      [CLI, "diff", "examples/clean-mcp.json", "examples/head-mcp.json", "--format", "markdown"],
      { cwd: ROOT },
    ),
    (err: { code?: number; stdout?: string }) => {
      assert.equal(err.code, 1);
      assert.match(err.stdout ?? "", /<!-- toolrift-report -->/);
      assert.match(err.stdout ?? "", /breaking/);
      return true;
    },
  );
});

test("CLI connects to live stdio mock MCP server and snapshots normalized catalog", async () => {
  const { stdout } = await execFileAsync(
    process.execPath,
    [CLI, "snapshot", "--stdio", `${process.execPath} examples/mock-mcp-server.mjs`],
    { cwd: ROOT },
  );

  const snapshot = JSON.parse(stdout) as {
    schemaVersion: string;
    serverInfo?: { name?: string };
    tools: Array<{ name: string }>;
  };
  assert.equal(snapshot.schemaVersion, "1.0");
  assert.equal(snapshot.serverInfo?.name, "mock-mcp-server");
  assert.equal(snapshot.tools[0]?.name, "ping_service");
});

test("GitHub Action entrypoint writes outputs and step summary in check mode", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "toolrift-action-"));
  const outputPath = join(tempDir, "github_output.txt");
  const summaryPath = join(tempDir, "step_summary.md");
  try {
    await execFileAsync(process.execPath, [ACTION], {
      cwd: ROOT,
      env: {
        ...process.env,
        INPUT_TARGET: "examples/clean-mcp.json",
        INPUT_PROVIDERS: "openai-strict,mcp",
        INPUT_MODE: "check",
        INPUT_COMMENT_ON_PR: "false",
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: summaryPath,
      },
    });

    const outText = readFileSync(outputPath, "utf8");
    const summaryText = readFileSync(summaryPath, "utf8");
    assert.match(outText, /passed=true/);
    assert.match(outText, /errors=0/);
    assert.match(summaryText, /<!-- toolrift-report -->/);
    assert.match(summaryText, /Passed/);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
