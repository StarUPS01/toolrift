import assert from "node:assert/strict";
import test from "node:test";
import { normalizeCatalog } from "../src/parsers/normalize.ts";

test("normalizes MCP JSON-RPC tools/list wrapper", () => {
  const catalog = normalizeCatalog({
    jsonrpc: "2.0",
    id: 1,
    result: {
      tools: [
        {
          name: "list_files",
          description: "List files in a directory.",
          annotations: { readOnlyHint: true, openWorldHint: false },
          inputSchema: {
            type: "object",
            additionalProperties: false,
            required: ["dir"],
            properties: {
              dir: { type: "string", description: "Target directory path." },
            },
          },
        },
      ],
    },
  });

  assert.equal(catalog.sourceFormat, "mcp");
  assert.equal(catalog.tools.length, 1);
  assert.equal(catalog.tools[0]?.name, "list_files");
  assert.equal(catalog.tools[0]?.annotations?.readOnlyHint, true);
  assert.ok(catalog.totalTokens > 20);
});

test("normalizes OpenAI Chat Completions tools array", () => {
  const catalog = normalizeCatalog([
    {
      type: "function",
      function: {
        name: "create_ticket",
        description: "Create a support ticket.",
        strict: true,
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["title"],
          properties: {
            title: { type: "string", description: "Ticket title." },
          },
        },
      },
    },
  ]);

  assert.equal(catalog.sourceFormat, "openai-chat");
  assert.equal(catalog.tools[0]?.strict, true);
  assert.equal(catalog.tools[0]?.inputSchema.type, "object");
});

test("normalizes OpenAI Responses API tool format", () => {
  const catalog = normalizeCatalog([
    {
      type: "function",
      name: "lookup_order",
      description: "Lookup customer order by ID.",
      strict: true,
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["orderId"],
        properties: {
          orderId: { type: "string", description: "Order ID." },
        },
      },
    },
  ]);

  assert.equal(catalog.sourceFormat, "openai-responses");
  assert.equal(catalog.tools[0]?.name, "lookup_order");
  assert.equal(catalog.tools[0]?.strict, true);
});

test("normalizes Anthropic tool format", () => {
  const catalog = normalizeCatalog([
    {
      name: "read_metrics",
      description: "Read Prometheus metrics for a service.",
      input_schema: {
        type: "object",
        required: ["service"],
        properties: {
          service: { type: "string", description: "Service name." },
        },
      },
    },
  ]);

  assert.equal(catalog.sourceFormat, "anthropic");
  assert.equal(catalog.tools[0]?.name, "read_metrics");
  assert.equal(catalog.tools[0]?.inputSchema.type, "object");
});

test("normalizes Gemini functionDeclarations with uppercase schema types", () => {
  const catalog = normalizeCatalog({
    functionDeclarations: [
      {
        name: "get_stock",
        description: "Fetch live stock quote.",
        parameters: {
          type: "OBJECT",
          required: ["symbol"],
          properties: {
            symbol: { type: "STRING", description: "Ticker symbol." },
            days: { type: "INTEGER", description: "Historical window." },
          },
        },
      },
    ],
  });

  assert.equal(catalog.sourceFormat, "gemini");
  assert.equal(catalog.tools[0]?.inputSchema.type, "object");
  assert.equal(catalog.tools[0]?.inputSchema.properties?.symbol?.type, "string");
  assert.equal(catalog.tools[0]?.inputSchema.properties?.days?.type, "integer");
});
