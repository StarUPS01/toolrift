import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fetchToolsFromHttp, fetchToolsFromStdio } from "./mcp-client.ts";
import { normalizeCatalog } from "./normalize.ts";
import type { SourceFormat, ToolCatalog } from "../types.ts";

export interface LoadCatalogOptions {
  target?: string;
  stdio?: string;
  url?: string;
  format?: SourceFormat;
  headers?: Record<string, string>;
  timeoutMs?: number;
  cwd?: string;
}

function readStdin(): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolvePromise(data));
    process.stdin.on("error", reject);
  });
}

function parseJson(raw: string, sourceLabel: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON in ${sourceLabel}: ${msg}`);
  }
}

/**
 * Loads a ToolCatalog from a local file, stdin ("-"), git revision ("git:<ref>:<path>"),
 * live stdio MCP server, or live Streamable HTTP MCP server.
 */
export async function loadCatalog(options: LoadCatalogOptions): Promise<ToolCatalog> {
  const cwd = options.cwd ?? process.cwd();

  if (options.stdio) {
    return fetchToolsFromStdio(options.stdio, { timeoutMs: options.timeoutMs });
  }

  if (options.url) {
    return fetchToolsFromHttp(options.url, {
      timeoutMs: options.timeoutMs,
      headers: options.headers,
    });
  }

  const target = options.target;
  if (!target) {
    throw new Error("No input target provided. Specify a file path, '-', '--stdio', or '--url'.");
  }

  if (target === "-") {
    const raw = await readStdin();
    return normalizeCatalog(parseJson(raw, "stdin"), {
      source: "stdin",
      format: options.format,
    });
  }

  if (target.startsWith("git:")) {
    const rest = target.slice(4);
    const colonIdx = rest.indexOf(":");
    if (colonIdx === -1) {
      throw new Error(`Invalid git target "${target}". Expected format: git:<ref>:<path>`);
    }
    const ref = rest.slice(0, colonIdx);
    const filePath = rest.slice(colonIdx + 1);
    const raw = execFileSync("git", ["show", `${ref}:${filePath}`], {
      cwd,
      encoding: "utf8",
    });
    return normalizeCatalog(parseJson(raw, target), {
      source: target,
      format: options.format,
    });
  }

  const absPath = resolve(cwd, target);
  const raw = readFileSync(absPath, "utf8");
  return normalizeCatalog(parseJson(raw, absPath), {
    source: target,
    format: options.format,
  });
}
