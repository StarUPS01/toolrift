import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { loadCatalog } from "./parsers/load-catalog.ts";
import type { CheckConfig, SourceFormat, ToolCatalog } from "./types.ts";

export interface UiServerOptions {
  port?: number;
  host?: string;
  config: CheckConfig;
  target?: string;
  baseTarget?: string;
  stdio?: string;
  url?: string;
  headers?: Record<string, string>;
  format?: SourceFormat;
  timeoutMs?: number;
}

export interface UiServerHandle {
  server: Server;
  url: string;
  close: () => Promise<void>;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readRequestJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolvePromise, reject) => {
    let raw = "";
    let size = 0;
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      size += Buffer.byteLength(chunk, "utf8");
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on("end", () => {
      try {
        const parsed = JSON.parse(raw || "{}") as unknown;
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          reject(new Error("Expected JSON object body."));
          return;
        }
        resolvePromise(parsed as Record<string, unknown>);
      } catch {
        reject(new Error("Invalid JSON request body."));
      }
    });
    req.on("error", reject);
  });
}

function resolveStaticAsset(docsRoot: string, requestPath: string): string | undefined {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(requestPath);
  } catch {
    return undefined;
  }
  const cleanPath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  const absPath = resolve(docsRoot, cleanPath);
  if (absPath !== docsRoot && !absPath.startsWith(`${docsRoot}${sep}`)) {
    return undefined;
  }
  if (!existsSync(absPath)) return undefined;
  const stats = statSync(absPath);
  if (stats.isDirectory()) {
    const nestedIndex = resolve(absPath, "index.html");
    return existsSync(nestedIndex) ? nestedIndex : undefined;
  }
  return absPath;
}

/**
 * Starts the localhost interactive toolrift web workbench server.
 * Serves the static UI from docs/ and provides /api/bootstrap + /api/inspect
 * for preloaded catalogs and live stdio/HTTP MCP inspection.
 */
export async function startUiServer(options: UiServerOptions): Promise<UiServerHandle> {
  const docsRoot = resolve(import.meta.dirname, "../docs");
  if (!existsSync(resolve(docsRoot, "index.html"))) {
    throw new Error(`UI assets not found in ${docsRoot}. Run npm run build first.`);
  }

  let headCatalog: ToolCatalog | undefined;
  let baseCatalog: ToolCatalog | undefined;

  if (options.target || options.stdio || options.url) {
    headCatalog = await loadCatalog({
      target: options.target,
      stdio: options.stdio,
      url: options.url,
      headers: options.headers,
      format: options.format,
      timeoutMs: options.timeoutMs,
    });
  }

  if (options.baseTarget) {
    baseCatalog = await loadCatalog({
      target: options.baseTarget,
      format: options.format,
    });
  }

  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 4173;

  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", `http://${host}:${port}`);

    if (req.method === "GET" && reqUrl.pathname === "/api/bootstrap") {
      sendJson(res, 200, {
        mode: "local",
        initialTab: baseCatalog ? "diff" : "check",
        config: options.config,
        headCatalog,
        baseCatalog,
      });
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/inspect") {
      try {
        const body = await readRequestJson(req);
        const stdio = typeof body.stdio === "string" ? body.stdio.trim() : undefined;
        const url = typeof body.url === "string" ? body.url.trim() : undefined;
        if (!stdio && !url) {
          sendJson(res, 400, { error: "Provide either stdio command or url." });
          return;
        }
        const catalog = await loadCatalog({
          stdio,
          url,
          headers: options.headers,
          timeoutMs: options.timeoutMs,
        });
        sendJson(res, 200, { catalog });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendJson(res, 400, { error: msg });
      }
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }

    const assetPath = resolveStaticAsset(docsRoot, reqUrl.pathname);
    if (!assetPath) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    const ext = extname(assetPath).toLowerCase();
    const mime = MIME_TYPES[ext] ?? "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": mime,
      "Cache-Control": "no-store",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    res.end(readFileSync(assetPath));
  });

  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolvePromise());
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const boundUrl = `http://${host}:${actualPort}`;

  return {
    server,
    url: boundUrl,
    close: () =>
      new Promise<void>((resolveClose, rejectClose) => {
        server.close((err) => {
          if (err) rejectClose(err);
          else resolveClose();
        });
      }),
  };
}

/**
 * Best-effort opens a URL in the user's default desktop browser.
 */
export function openInBrowser(url: string): void {
  try {
    if (process.platform === "darwin") {
      spawn("open", [url], { stdio: "ignore", detached: true }).unref();
    } else if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
    } else {
      spawn("xdg-open", [url], { stdio: "ignore", detached: true }).unref();
    }
  } catch {
    // Ignore browser-launch failures in headless environments.
  }
}
