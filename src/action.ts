import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { loadConfig, parseProvidersFlag } from "./config.ts";
import { diffCatalogs } from "./diff/diff-catalogs.ts";
import { loadCatalog } from "./parsers/load-catalog.ts";
import {
  PR_COMMENT_MARKER,
  formatCheckMarkdown,
  formatDiffMarkdown,
} from "./reporters/markdown.ts";
import { formatCheckPretty, formatDiffPretty } from "./reporters/pretty.ts";
import { formatCheckSarif } from "./reporters/sarif.ts";
import { checkCatalog } from "./rules/engine.ts";
import type { CheckConfig, DiffFailOnThreshold, FailOnThreshold, SourceFormat } from "./types.ts";

function input(name: string): string {
  const envKey = `INPUT_${name.replace(/ /g, "_").toUpperCase()}`;
  const altKey = `INPUT_${name.replace(/[- ]/g, "_").toUpperCase()}`;
  return (process.env[envKey] ?? process.env[altKey] ?? "").trim();
}

function setOutput(name: string, value: string | number | boolean): void {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  appendFileSync(outFile, `${name}=${String(value)}\n`, "utf8");
}

function writeStepSummary(markdown: string): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  appendFileSync(summaryPath, `${markdown}\n`, "utf8");
}

function parseHeaders(raw: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(":");
    if (colon === -1) continue;
    headers[trimmed.slice(0, colon).trim()] = trimmed.slice(colon + 1).trim();
  }
  return headers;
}

interface GitHubEvent {
  pull_request?: {
    number?: number;
    base?: { sha?: string; ref?: string };
  };
}

async function upsertPrComment(markdown: string, token: string, prNumber: number): Promise<void> {
  const repo = process.env.GITHUB_REPOSITORY;
  const apiUrl = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
  if (!repo || !token) return;

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };

  const listUrl = `${apiUrl}/repos/${repo}/issues/${prNumber}/comments?per_page=100`;
  const listRes = await fetch(listUrl, { headers });
  if (!listRes.ok) {
    process.stderr.write(`Warning: unable to list PR comments (HTTP ${listRes.status})\n`);
    return;
  }

  const comments = (await listRes.json()) as Array<{ id: number; body?: string }>;
  const existing = comments.find((c) => typeof c.body === "string" && c.body.includes(PR_COMMENT_MARKER));

  if (existing) {
    const updateRes = await fetch(`${apiUrl}/repos/${repo}/issues/comments/${existing.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ body: markdown }),
    });
    if (!updateRes.ok) {
      process.stderr.write(`Warning: failed to update PR comment (HTTP ${updateRes.status})\n`);
    }
  } else {
    const createRes = await fetch(`${apiUrl}/repos/${repo}/issues/${prNumber}/comments`, {
      method: "POST",
      headers,
      body: JSON.stringify({ body: markdown }),
    });
    if (!createRes.ok) {
      process.stderr.write(`Warning: failed to create PR comment (HTTP ${createRes.status})\n`);
    }
  }
}

async function runAction(): Promise<void> {
  const target = input("target");
  const baseTargetInput = input("base-target");
  const stdio = input("stdio");
  const url = input("url");
  const headers = parseHeaders(input("headers"));
  const inputFormat = (input("input-format") || "auto") as SourceFormat;
  const providersRaw = input("providers");
  const maxTokensRaw = input("max-tokens");
  const maxToolTokensRaw = input("max-tool-tokens");
  const failOnRaw = input("fail-on");
  const configPath = input("config") || undefined;
  const sarifFile = input("sarif-file");
  const mode = input("mode") || "auto";
  const commentOnPr = input("comment-on-pr") !== "false";
  const token = input("github-token") || process.env.GITHUB_TOKEN || "";

  const overrides: Partial<CheckConfig> = {};
  if (providersRaw) overrides.providers = parseProvidersFlag(providersRaw);
  if (maxTokensRaw) overrides.maxTotalTokens = Number.parseInt(maxTokensRaw, 10);
  if (maxToolTokensRaw) overrides.maxToolTokens = Number.parseInt(maxToolTokensRaw, 10);
  if (failOnRaw && ["error", "warn", "none"].includes(failOnRaw)) {
    overrides.failOn = failOnRaw as FailOnThreshold;
  }

  const config = loadConfig(configPath, overrides);

  const eventPath = process.env.GITHUB_EVENT_PATH;
  let event: GitHubEvent = {};
  if (eventPath && existsSync(eventPath)) {
    event = JSON.parse(readFileSync(eventPath, "utf8")) as GitHubEvent;
  }

  const prNumber = event.pull_request?.number;
  const prBaseSha = event.pull_request?.base?.sha;

  const headCatalog = await loadCatalog({
    target: target || undefined,
    stdio: stdio || undefined,
    url: url || undefined,
    headers,
    format: inputFormat,
  });

  // Always emit SARIF if requested
  const checkReport = checkCatalog(headCatalog, config);
  if (sarifFile) {
    const absSarif = resolve(process.cwd(), sarifFile);
    mkdirSync(dirname(absSarif), { recursive: true });
    writeFileSync(absSarif, `${formatCheckSarif(checkReport)}\n`, "utf8");
  }

  // Determine effective base target for PR diff mode
  let resolvedBase = baseTargetInput;
  if (!resolvedBase && (mode === "diff" || (mode === "auto" && prNumber)) && target && prBaseSha) {
    resolvedBase = `git:${prBaseSha}:${target}`;
  }

  let markdown = "";
  let passed = checkReport.summary.passed;

  if (mode !== "check" && resolvedBase) {
    try {
      const baseCatalog = await loadCatalog({
        target: resolvedBase,
        format: inputFormat,
      });
      const diffFailOn = (failOnRaw || "breaking") as DiffFailOnThreshold;
      const diffReport = diffCatalogs(baseCatalog, headCatalog, {
        config,
        failOn: diffFailOn,
      });
      process.stdout.write(`${formatDiffPretty(diffReport)}\n`);
      markdown = formatDiffMarkdown(diffReport);
      passed = diffReport.summary.passed;

      setOutput("total_tokens", diffReport.headTokens);
      setOutput("token_delta", diffReport.tokenDelta);
      setOutput("breaking_changes", diffReport.summary.breaking);
      setOutput("errors", checkReport.summary.errors);
      setOutput("warnings", checkReport.summary.warnings);
      setOutput("passed", passed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stdout.write(
        `Base catalog (${resolvedBase}) unavailable (${msg}); falling back to check mode.\n`,
      );
      process.stdout.write(`${formatCheckPretty(checkReport)}\n`);
      markdown = formatCheckMarkdown(checkReport);
      setOutput("total_tokens", checkReport.summary.totalTokens);
      setOutput("token_delta", 0);
      setOutput("breaking_changes", 0);
      setOutput("errors", checkReport.summary.errors);
      setOutput("warnings", checkReport.summary.warnings);
      setOutput("passed", passed);
    }
  } else {
    process.stdout.write(`${formatCheckPretty(checkReport)}\n`);
    markdown = formatCheckMarkdown(checkReport);
    setOutput("total_tokens", checkReport.summary.totalTokens);
    setOutput("token_delta", 0);
    setOutput("breaking_changes", 0);
    setOutput("errors", checkReport.summary.errors);
    setOutput("warnings", checkReport.summary.warnings);
    setOutput("passed", passed);
  }

  writeStepSummary(markdown);
  if (commentOnPr && prNumber && token) {
    await upsertPrComment(markdown, token, prNumber);
  }

  if (!passed) {
    process.exitCode = 1;
  }
}

runAction().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`toolrift action error: ${msg}\n`);
  process.exitCode = 1;
});
