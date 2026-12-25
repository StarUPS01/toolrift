#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig, parseProvidersFlag } from "./config.ts";
import { diffCatalogs } from "./diff/diff-catalogs.ts";
import { loadCatalog } from "./parsers/load-catalog.ts";
import { formatCheckJson, formatDiffJson } from "./reporters/json.ts";
import { formatCheckMarkdown, formatDiffMarkdown } from "./reporters/markdown.ts";
import { formatCheckPretty, formatDiffPretty } from "./reporters/pretty.ts";
import { formatCheckSarif } from "./reporters/sarif.ts";
import { checkCatalog } from "./rules/engine.ts";
import { ALL_RULES } from "./rules/registry.ts";
import { openInBrowser, startUiServer } from "./ui-server.ts";
import type {
  CheckConfig,
  DiffFailOnThreshold,
  FailOnThreshold,
  SourceFormat,
} from "./types.ts";

const VERSION = "0.2.0";

const HELP_TEXT = `toolrift v${VERSION} — MCP & AI tool contract linter, token budget guard, and PR diff tool

Usage:
  toolrift check [target] [options]       Lint tool schemas, MCP annotations, safety & token budgets
  toolrift diff <base> [head] [options]   Compare two tool catalogs for breaking changes & token delta
  toolrift ui [target] [options]          Launch the interactive local Web Workbench
  toolrift snapshot [target] -o <file>    Capture normalized tool catalog snapshot JSON
  toolrift rules                          List all built-in lint rules
  toolrift init [--ci] [--force]          Create .toolriftrc.json (and optional GitHub workflow)

Targets:
  <file.json>                             Local MCP tools/list, OpenAI, Anthropic, or Gemini JSON
  -                                       Read JSON catalog from stdin
  git:<ref>:<path>                        Read catalog from git history (e.g. git:origin/main:tools.json)
  --stdio "<cmd>"                         Connect to a live MCP server over stdio
  --url <endpoint>                        Connect to a live Streamable HTTP MCP server

Common Options:
  -p, --providers <list>                  Comma-separated: openai-strict,openai,anthropic,gemini,mcp,all
  --format <fmt>                          Output format: pretty, json, sarif (check), markdown
  --input-format <fmt>                    auto, mcp, openai-chat, openai-responses, anthropic, gemini
  --max-tokens <n>                        Fail when total catalog tokens exceed n (default: 4000)
  --max-tool-tokens <n>                   Warn when a single tool exceeds n tokens (default: 500)
  --fail-on <level>                       check: error|warn|none | diff: breaking|error|warn|none
  --git-base <ref> --file <path>          Shorthand for diff git:<ref>:<path> <path>
  --base <target>                         Base catalog path for ui diff view
  --port <n>                              Local port for toolrift ui (default: 4173)
  --no-open                               Do not automatically open browser in toolrift ui
  -H, --header "Key: Value"               HTTP header for --url (repeatable)
  --timeout <ms>                          MCP server timeout in milliseconds (default: 15000)
  -c, --config <path>                     Path to config JSON file
  -o, --out <path>                        Write output to file instead of stdout
  -h, --help                              Show help
  -v, --version                           Show version
`;

function parseHeaders(rawHeaders: string[] | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const entry of rawHeaders ?? []) {
    const colon = entry.indexOf(":");
    if (colon === -1) {
      throw new Error(`Invalid --header "${entry}". Expected "Key: Value".`);
    }
    const key = entry.slice(0, colon).trim();
    const val = entry.slice(colon + 1).trim();
    if (key) headers[key] = val;
  }
  return headers;
}

function parseIntFlag(raw: string | undefined, name: string): number | undefined {
  if (raw === undefined) return undefined;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid --${name} value "${raw}". Must be a positive integer.`);
  }
  return parsed;
}

function writeOutput(content: string, outPath?: string): void {
  if (outPath) {
    const abs = resolve(process.cwd(), outPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, `${content}\n`, "utf8");
  } else {
    process.stdout.write(`${content}\n`);
  }
}

function buildConfigOverrides(values: {
  providers?: string;
  "max-tokens"?: string;
  "max-tool-tokens"?: string;
  "fail-on"?: string;
}): Partial<CheckConfig> {
  const overrides: Partial<CheckConfig> = {};
  if (values.providers) overrides.providers = parseProvidersFlag(values.providers);
  const maxTotal = parseIntFlag(values["max-tokens"], "max-tokens");
  if (maxTotal !== undefined) overrides.maxTotalTokens = maxTotal;
  const maxTool = parseIntFlag(values["max-tool-tokens"], "max-tool-tokens");
  if (maxTool !== undefined) overrides.maxToolTokens = maxTool;
  if (values["fail-on"]) overrides.failOn = values["fail-on"] as FailOnThreshold;
  return overrides;
}

async function runCheck(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      stdio: { type: "string" },
      url: { type: "string" },
      header: { type: "string", short: "H", multiple: true },
      format: { type: "string", default: "pretty" },
      "input-format": { type: "string", default: "auto" },
      providers: { type: "string", short: "p" },
      "max-tokens": { type: "string" },
      "max-tool-tokens": { type: "string" },
      "fail-on": { type: "string" },
      config: { type: "string", short: "c" },
      timeout: { type: "string" },
      out: { type: "string", short: "o" },
    },
  });

  const config = loadConfig(values.config, buildConfigOverrides(values));
  const catalog = await loadCatalog({
    target: positionals[0],
    stdio: values.stdio,
    url: values.url,
    headers: parseHeaders(values.header),
    format: values["input-format"] as SourceFormat,
    timeoutMs: parseIntFlag(values.timeout, "timeout"),
  });

  const report = checkCatalog(catalog, config);
  let output: string;
  switch (values.format) {
    case "json":
      output = formatCheckJson(report);
      break;
    case "sarif":
      output = formatCheckSarif(report);
      break;
    case "markdown":
      output = formatCheckMarkdown(report);
      break;
    case "pretty":
      output = formatCheckPretty(report);
      break;
    default:
      throw new Error(`Unsupported --format "${values.format}". Use pretty, json, sarif, or markdown.`);
  }

  writeOutput(output, values.out);
  return report.summary.passed ? 0 : 1;
}

async function runSnapshot(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      stdio: { type: "string" },
      url: { type: "string" },
      header: { type: "string", short: "H", multiple: true },
      "input-format": { type: "string", default: "auto" },
      timeout: { type: "string" },
      out: { type: "string", short: "o" },
    },
  });

  const catalog = await loadCatalog({
    target: positionals[0],
    stdio: values.stdio,
    url: values.url,
    headers: parseHeaders(values.header),
    format: values["input-format"] as SourceFormat,
    timeoutMs: parseIntFlag(values.timeout, "timeout"),
  });

  writeOutput(JSON.stringify(catalog, null, 2), values.out);
  return 0;
}

async function runDiff(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      "git-base": { type: "string" },
      file: { type: "string" },
      stdio: { type: "string" },
      url: { type: "string" },
      header: { type: "string", short: "H", multiple: true },
      format: { type: "string", default: "pretty" },
      "input-format": { type: "string", default: "auto" },
      providers: { type: "string", short: "p" },
      "max-tokens": { type: "string" },
      "max-tool-tokens": { type: "string" },
      "fail-on": { type: "string", default: "breaking" },
      config: { type: "string", short: "c" },
      timeout: { type: "string" },
      out: { type: "string", short: "o" },
    },
  });

  let baseTarget = positionals[0];
  let headTarget = positionals[1];

  if (values["git-base"]) {
    const filePath = values.file ?? positionals[0];
    if (!filePath) {
      throw new Error("--git-base requires --file <path> or a positional file argument.");
    }
    baseTarget = `git:${values["git-base"]}:${filePath}`;
    if (!values.stdio && !values.url) {
      headTarget = filePath;
    }
  }

  if (!baseTarget) {
    throw new Error("diff requires <base> and <head> (or --git-base <ref> --file <path>).");
  }
  if (!headTarget && !values.stdio && !values.url) {
    throw new Error("diff requires <head>, --stdio, or --url as the head catalog.");
  }

  const overrides = buildConfigOverrides({
    providers: values.providers,
    "max-tokens": values["max-tokens"],
    "max-tool-tokens": values["max-tool-tokens"],
  });
  const config = loadConfig(values.config, overrides);
  const timeoutMs = parseIntFlag(values.timeout, "timeout");
  const headers = parseHeaders(values.header);

  const [baseCatalog, headCatalog] = await Promise.all([
    loadCatalog({
      target: baseTarget,
      format: values["input-format"] as SourceFormat,
    }),
    loadCatalog({
      target: headTarget,
      stdio: values.stdio,
      url: values.url,
      headers,
      format: values["input-format"] as SourceFormat,
      timeoutMs,
    }),
  ]);

  const report = diffCatalogs(baseCatalog, headCatalog, {
    config,
    failOn: values["fail-on"] as DiffFailOnThreshold,
  });

  let output: string;
  switch (values.format) {
    case "json":
      output = formatDiffJson(report);
      break;
    case "markdown":
      output = formatDiffMarkdown(report);
      break;
    case "pretty":
      output = formatDiffPretty(report);
      break;
    default:
      throw new Error(`Unsupported --format "${values.format}". Use pretty, json, or markdown.`);
  }

  writeOutput(output, values.out);
  return report.summary.passed ? 0 : 1;
}

function runRules(): number {
  const lines = ["Built-in toolrift rules:\n"];
  for (const r of ALL_RULES) {
    lines.push(`  ${r.id.padEnd(42)} [${r.defaultSeverity.padEnd(5)}] (${r.category}) ${r.description}`);
  }
  process.stdout.write(`${lines.join("\n")}\n`);
  return 0;
}

function runInit(args: string[]): number {
  const { values } = parseArgs({
    args,
    options: {
      ci: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
    },
  });

  const configPath = resolve(process.cwd(), ".toolriftrc.json");
  if (!existsSync(configPath) || values.force) {
    const starterConfig = {
      providers: ["openai-strict", "mcp"],
      maxToolTokens: 500,
      maxTotalTokens: 4000,
      minDescriptionLength: 12,
      similarityThreshold: 0.68,
      failOn: "error",
      requireAnnotations: true,
      rules: {},
    };
    writeFileSync(configPath, `${JSON.stringify(starterConfig, null, 2)}\n`, "utf8");
    process.stdout.write(`Created ${configPath}\n`);
  } else {
    process.stdout.write(`Skipped ${configPath} (already exists; pass --force to overwrite)\n`);
  }

  if (values.ci) {
    const wfPath = resolve(process.cwd(), ".github/workflows/toolrift.yml");
    if (!existsSync(wfPath) || values.force) {
      mkdirSync(dirname(wfPath), { recursive: true });
      const workflow = `name: toolrift

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  contract-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: StarUPS01/toolrift@v0.1.0
        with:
          target: tools.json
          providers: openai-strict,mcp
          comment-on-pr: "true"
`;
      writeFileSync(wfPath, workflow, "utf8");
      process.stdout.write(`Created ${wfPath}\n`);
    } else {
      process.stdout.write(`Skipped ${wfPath} (already exists; pass --force to overwrite)\n`);
    }
  }

  return 0;
}

async function runUi(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      base: { type: "string" },
      "git-base": { type: "string" },
      file: { type: "string" },
      stdio: { type: "string" },
      url: { type: "string" },
      header: { type: "string", short: "H", multiple: true },
      "input-format": { type: "string", default: "auto" },
      providers: { type: "string", short: "p" },
      "max-tokens": { type: "string" },
      "max-tool-tokens": { type: "string" },
      config: { type: "string", short: "c" },
      timeout: { type: "string" },
      port: { type: "string" },
      "no-open": { type: "boolean", default: false },
    },
  });

  const config = loadConfig(values.config, buildConfigOverrides(values));
  let target = positionals[0];
  let baseTarget = values.base;

  if (values["git-base"]) {
    const filePath = values.file ?? positionals[0];
    if (!filePath) {
      throw new Error("--git-base requires --file <path> or a positional file argument.");
    }
    baseTarget = `git:${values["git-base"]}:${filePath}`;
    if (!values.stdio && !values.url) target = filePath;
  }

  const handle = await startUiServer({
    port: parseIntFlag(values.port, "port") ?? 4173,
    config,
    target,
    baseTarget,
    stdio: values.stdio,
    url: values.url,
    headers: parseHeaders(values.header),
    format: values["input-format"] as SourceFormat,
    timeoutMs: parseIntFlag(values.timeout, "timeout"),
  });

  process.stdout.write(`toolrift ui listening at ${handle.url}\nPress Ctrl+C to stop.\n`);
  if (!values["no-open"]) {
    openInBrowser(handle.url);
  }

  await new Promise<void>((resolvePromise) => {
    const shutdown = () => {
      handle.close().finally(resolvePromise);
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  });

  return 0;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const first = argv[0];

  if (!first || first === "-h" || first === "--help") {
    process.stdout.write(HELP_TEXT);
    return;
  }

  if (first === "-v" || first === "--version") {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  let exitCode = 0;
  switch (first) {
    case "check":
      exitCode = await runCheck(argv.slice(1));
      break;
    case "diff":
      exitCode = await runDiff(argv.slice(1));
      break;
    case "ui":
      exitCode = await runUi(argv.slice(1));
      break;
    case "snapshot":
      exitCode = await runSnapshot(argv.slice(1));
      break;
    case "rules":
      exitCode = runRules();
      break;
    case "init":
      exitCode = runInit(argv.slice(1));
      break;
    default:
      throw new Error(`Unknown command "${first}". Run "toolrift --help" for usage.`);
  }

  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`toolrift error: ${msg}\n`);
  process.exitCode = 1;
});
