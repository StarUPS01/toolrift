import { spawn } from "node:child_process";
import { normalizeCatalog } from "./normalize.ts";
import type { ServerInfo, ToolCatalog } from "../types.ts";

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string; data?: unknown };
}

export interface McpFetchOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const PROTOCOL_VERSION = "2025-03-26";

/**
 * Connects to a live MCP server over stdio using newline-delimited JSON-RPC 2.0,
 * completes the initialize handshake, paginates tools/list, and terminates cleanly.
 */
export async function fetchToolsFromStdio(
  command: string,
  options: McpFetchOptions = {},
): Promise<ToolCatalog> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const child = spawn(command, {
    shell: true,
    stdio: ["pipe", "pipe", "pipe"],
  });

  let stdoutBuffer = "";
  let stderrBuffer = "";
  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (res: JsonRpcResponse) => void; reject: (err: Error) => void }
  >();

  const rejectAll = (err: Error): void => {
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  };

  const cleanup = (): void => {
    if (!child.killed) {
      child.kill("SIGTERM");
      setTimeout(() => {
        if (!child.killed) child.kill("SIGKILL");
      }, 500).unref();
    }
  };

  child.stderr.on("data", (chunk: Buffer) => {
    stderrBuffer += chunk.toString("utf8");
    if (stderrBuffer.length > 8192) {
      stderrBuffer = stderrBuffer.slice(-8192);
    }
  });

  child.stdout.on("data", (chunk: Buffer) => {
    stdoutBuffer += chunk.toString("utf8");
    let newlineIndex: number;
    while ((newlineIndex = stdoutBuffer.indexOf("\n")) !== -1) {
      const line = stdoutBuffer.slice(0, newlineIndex).trim();
      stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
      if (!line) continue;

      try {
        const msg = JSON.parse(line) as JsonRpcResponse;
        if (typeof msg.id === "number" && pending.has(msg.id)) {
          const waiter = pending.get(msg.id);
          pending.delete(msg.id);
          waiter?.resolve(msg);
        }
      } catch {
        // Ignore non-JSON diagnostic stdout lines emitted by some servers during startup.
      }
    }
  });

  child.on("error", (err) => {
    rejectAll(new Error(`Failed to spawn MCP server (${command}): ${err.message}`));
  });

  child.on("exit", (code, signal) => {
    if (pending.size > 0) {
      const detail = stderrBuffer.trim() ? `\nServer stderr:\n${stderrBuffer.trim()}` : "";
      rejectAll(
        new Error(
          `MCP server exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "null"}).${detail}`,
        ),
      );
    }
  });

  const sendRequest = (method: string, params?: Record<string, unknown>): Promise<JsonRpcResponse> => {
    const id = nextId++;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params: params ?? {} });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        const detail = stderrBuffer.trim() ? `\nServer stderr:\n${stderrBuffer.trim()}` : "";
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for MCP ${method}.${detail}`));
      }, timeoutMs);

      pending.set(id, {
        resolve: (res) => {
          clearTimeout(timer);
          if (res.error) {
            reject(
              new Error(`MCP ${method} error (${res.error.code ?? -1}): ${res.error.message ?? "unknown"}`),
            );
          } else {
            resolve(res);
          }
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      child.stdin.write(`${payload}\n`);
    });
  };

  const sendNotification = (method: string, params?: Record<string, unknown>): void => {
    const payload = JSON.stringify({ jsonrpc: "2.0", method, ...(params ? { params } : {}) });
    child.stdin.write(`${payload}\n`);
  };

  try {
    const initRes = await sendRequest("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "toolrift", version: "0.2.0" },
    });

    const rawServerInfo = initRes.result?.serverInfo as Record<string, unknown> | undefined;
    const serverInfo: ServerInfo | undefined = rawServerInfo
      ? {
          name: typeof rawServerInfo.name === "string" ? rawServerInfo.name : undefined,
          version: typeof rawServerInfo.version === "string" ? rawServerInfo.version : undefined,
          protocolVersion:
            typeof initRes.result?.protocolVersion === "string"
              ? initRes.result.protocolVersion
              : undefined,
        }
      : undefined;

    sendNotification("notifications/initialized");

    const allTools: unknown[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const listRes = await sendRequest("tools/list", cursor ? { cursor } : {});
      const tools = listRes.result?.tools;
      if (Array.isArray(tools)) {
        allTools.push(...tools);
      }
      const nextCursor = listRes.result?.nextCursor;
      if (typeof nextCursor === "string" && nextCursor.length > 0) {
        cursor = nextCursor;
      } else {
        break;
      }
    }

    return normalizeCatalog(
      { tools: allTools },
      { source: `stdio:${command}`, format: "mcp", serverInfo },
    );
  } finally {
    cleanup();
  }
}

/**
 * Parses either JSON or SSE text/event-stream bodies returned by Streamable HTTP MCP servers.
 */
function parseHttpRpcBody(contentType: string, bodyText: string): JsonRpcResponse {
  if (contentType.includes("text/event-stream")) {
    const dataLines: string[] = [];
    for (const line of bodyText.split(/\r?\n/)) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      } else if (line.trim() === "" && dataLines.length > 0) {
        const candidate = dataLines.join("\n").trim();
        dataLines.length = 0;
        if (candidate && candidate !== "[DONE]") {
          const parsed = JSON.parse(candidate) as JsonRpcResponse;
          if ("result" in parsed || "error" in parsed) return parsed;
        }
      }
    }
    if (dataLines.length > 0) {
      return JSON.parse(dataLines.join("\n")) as JsonRpcResponse;
    }
    throw new Error("SSE response contained no JSON-RPC payload.");
  }

  return JSON.parse(bodyText) as JsonRpcResponse;
}

/**
 * Connects to a Streamable HTTP / JSON-RPC MCP endpoint, initializes a session,
 * paginates tools/list, and normalizes the returned tool catalog.
 */
export async function fetchToolsFromHttp(
  url: string,
  options: McpFetchOptions = {},
): Promise<ToolCatalog> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let sessionId: string | undefined;
  let nextId = 1;

  const postRpc = async (
    method: string,
    params?: Record<string, unknown>,
    isNotification = false,
  ): Promise<JsonRpcResponse | undefined> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...options.headers,
      };
      if (sessionId) headers["Mcp-Session-Id"] = sessionId;

      const body = JSON.stringify(
        isNotification
          ? { jsonrpc: "2.0", method, ...(params ? { params } : {}) }
          : { jsonrpc: "2.0", id: nextId++, method, params: params ?? {} },
      );

      const response = await fetch(url, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });

      const respSession = response.headers.get("mcp-session-id");
      if (respSession) sessionId = respSession;

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(`HTTP ${response.status} from MCP endpoint ${url}: ${text.slice(0, 300)}`);
      }

      if (isNotification || response.status === 202) return undefined;

      const contentType = response.headers.get("content-type") ?? "application/json";
      const text = await response.text();
      if (!text.trim()) return undefined;
      const rpc = parseHttpRpcBody(contentType, text);
      if (rpc.error) {
        throw new Error(
          `MCP ${method} error (${rpc.error.code ?? -1}): ${rpc.error.message ?? "unknown"}`,
        );
      }
      return rpc;
    } finally {
      clearTimeout(timer);
    }
  };

  const initRes = await postRpc("initialize", {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "toolrift", version: "0.2.0" },
  });

  const rawServerInfo = initRes?.result?.serverInfo as Record<string, unknown> | undefined;
  const serverInfo: ServerInfo | undefined = rawServerInfo
    ? {
        name: typeof rawServerInfo.name === "string" ? rawServerInfo.name : undefined,
        version: typeof rawServerInfo.version === "string" ? rawServerInfo.version : undefined,
        protocolVersion:
          typeof initRes?.result?.protocolVersion === "string"
            ? initRes.result.protocolVersion
            : undefined,
      }
    : undefined;

  await postRpc("notifications/initialized", undefined, true).catch(() => undefined);

  const allTools: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const listRes = await postRpc("tools/list", cursor ? { cursor } : {});
    const tools = listRes?.result?.tools;
    if (Array.isArray(tools)) {
      allTools.push(...tools);
    }
    const nextCursor = listRes?.result?.nextCursor;
    if (typeof nextCursor === "string" && nextCursor.length > 0) {
      cursor = nextCursor;
    } else {
      break;
    }
  }

  return normalizeCatalog(
    { tools: allTools },
    { source: url, format: "mcp", serverInfo },
  );
}
