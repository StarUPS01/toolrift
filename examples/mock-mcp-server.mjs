import { createInterface } from "node:readline";

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

const TOOLS = [
  {
    name: "ping_service",
    description: "Check health status of an internal microservice.",
    annotations: {
      title: "Ping Service",
      readOnlyHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["serviceName"],
      properties: {
        serviceName: {
          type: "string",
          description: "Registered service identifier.",
        },
      },
    },
  },
];

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          protocolVersion: "2025-03-26",
          capabilities: { tools: {} },
          serverInfo: { name: "mock-mcp-server", version: "0.1.0" },
        },
      })}\n`,
    );
  } else if (msg.method === "tools/list") {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: msg.id,
        result: { tools: TOOLS },
      })}\n`,
    );
  }
});
