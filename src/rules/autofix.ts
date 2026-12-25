import { estimateToolTokens } from "../tokens.ts";
import type { JsonSchema, NormalizedTool, ToolCatalog } from "../types.ts";

const STRICT_REMOVED_KEYWORDS = [
  "default",
  "pattern",
  "format",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "propertyNames",
  "patternProperties",
  "allOf",
  "not",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function makeNullable(schema: JsonSchema): JsonSchema {
  if (Array.isArray(schema.anyOf)) {
    const alreadyNullable = schema.anyOf.some((branch) => branch.type === "null");
    if (alreadyNullable) return schema;
    return { ...schema, anyOf: [...schema.anyOf, { type: "null" }] };
  }
  const { description, ...rest } = schema;
  const wrapped: JsonSchema = {
    anyOf: [rest, { type: "null" }],
  };
  if (description !== undefined) {
    wrapped.description = description;
  }
  return wrapped;
}

function transformSchemaNode(node: JsonSchema, isRoot = false): JsonSchema {
  const next: JsonSchema = { ...node };

  if (isRoot && !next.type && !isRecord(next.properties)) {
    next.type = "object";
    next.properties = {};
  } else if (isRoot && !next.type && isRecord(next.properties)) {
    next.type = "object";
  }

  for (const kw of STRICT_REMOVED_KEYWORDS) {
    if (kw in next) {
      delete next[kw];
    }
  }

  if (Array.isArray(next.oneOf)) {
    const existingAny = Array.isArray(next.anyOf) ? next.anyOf : [];
    next.anyOf = [...existingAny, ...next.oneOf];
    delete next.oneOf;
  }

  const isObj = next.type === "object" || isRecord(next.properties);
  if (isObj) {
    next.additionalProperties = false;
    const rawProps = isRecord(next.properties) ? next.properties : {};
    const existingReq = new Set(Array.isArray(next.required) ? next.required : []);
    const nextProps: Record<string, JsonSchema> = {};

    for (const [propName, propVal] of Object.entries(rawProps)) {
      if (!isRecord(propVal)) continue;
      let fixedProp = transformSchemaNode(propVal as JsonSchema, false);
      if (!existingReq.has(propName)) {
        fixedProp = makeNullable(fixedProp);
      }
      nextProps[propName] = fixedProp;
    }

    next.properties = nextProps;
    next.required = Object.keys(nextProps);
  }

  if (isRecord(next.items)) {
    next.items = transformSchemaNode(next.items as JsonSchema, false);
  } else if (Array.isArray(next.items)) {
    next.items = next.items.map((item) =>
      isRecord(item) ? transformSchemaNode(item as JsonSchema, false) : item,
    );
  }

  if (Array.isArray(next.anyOf)) {
    next.anyOf = next.anyOf.map((branch) =>
      isRecord(branch) ? transformSchemaNode(branch as JsonSchema, false) : branch,
    );
  }

  for (const defsKey of ["$defs", "definitions"] as const) {
    const defs = next[defsKey];
    if (isRecord(defs)) {
      const nextDefs: Record<string, JsonSchema> = {};
      for (const [k, v] of Object.entries(defs)) {
        nextDefs[k] = isRecord(v) ? transformSchemaNode(v as JsonSchema, false) : (v as JsonSchema);
      }
      next[defsKey] = nextDefs;
    }
  }

  return next;
}

/**
 * Deterministically transforms tool schemas to satisfy OpenAI Strict Mode:
 * sets additionalProperties: false on objects, converts oneOf -> anyOf,
 * removes unsupported constraint keywords, and wraps optional fields as nullable in required[].
 */
export function autoFixStrictCatalog(catalog: ToolCatalog): ToolCatalog {
  const fixedTools: NormalizedTool[] = catalog.tools.map((tool) => {
    const fixedSchema = transformSchemaNode(tool.inputSchema, true);
    return {
      ...tool,
      inputSchema: fixedSchema,
      estimatedTokens: estimateToolTokens({
        name: tool.name,
        description: tool.description,
        inputSchema: fixedSchema,
        outputSchema: tool.outputSchema,
        annotations: tool.annotations,
      }),
    };
  });

  const totalTokens = fixedTools.reduce((sum, t) => sum + t.estimatedTokens, 0);
  return {
    ...catalog,
    generatedAt: new Date().toISOString(),
    totalTokens,
    tools: fixedTools,
  };
}
