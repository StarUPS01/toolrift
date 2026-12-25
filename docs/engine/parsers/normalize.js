import { estimateToolTokens } from "../tokens.js";
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function asString(value) {
    return typeof value === "string" ? value : "";
}
/**
 * Normalizes Gemini uppercase Schema types (e.g., "OBJECT", "STRING")
 * into standard lowercase JSON Schema types recursively.
 */
function normalizeSchemaTypes(schema) {
    if (!isRecord(schema))
        return {};
    const clone = { ...schema };
    if (typeof clone.type === "string") {
        clone.type = clone.type.toLowerCase();
    }
    if (isRecord(clone.properties)) {
        const nextProps = {};
        for (const [k, v] of Object.entries(clone.properties)) {
            nextProps[k] = normalizeSchemaTypes(v);
        }
        clone.properties = nextProps;
    }
    if (isRecord(clone.items)) {
        clone.items = normalizeSchemaTypes(clone.items);
    }
    else if (Array.isArray(clone.items)) {
        clone.items = clone.items.map((item) => normalizeSchemaTypes(item));
    }
    for (const key of ["anyOf", "oneOf", "allOf"]) {
        const branch = clone[key];
        if (Array.isArray(branch)) {
            clone[key] = branch.map((item) => normalizeSchemaTypes(item));
        }
    }
    for (const defsKey of ["$defs", "definitions"]) {
        const defs = clone[defsKey];
        if (isRecord(defs)) {
            const nextDefs = {};
            for (const [k, v] of Object.entries(defs)) {
                nextDefs[k] = normalizeSchemaTypes(v);
            }
            clone[defsKey] = nextDefs;
        }
    }
    return clone;
}
function extractAnnotations(raw) {
    if (!isRecord(raw))
        return undefined;
    const annotations = {};
    if (typeof raw.title === "string")
        annotations.title = raw.title;
    if (typeof raw.readOnlyHint === "boolean")
        annotations.readOnlyHint = raw.readOnlyHint;
    if (typeof raw.destructiveHint === "boolean")
        annotations.destructiveHint = raw.destructiveHint;
    if (typeof raw.idempotentHint === "boolean")
        annotations.idempotentHint = raw.idempotentHint;
    if (typeof raw.openWorldHint === "boolean")
        annotations.openWorldHint = raw.openWorldHint;
    return Object.keys(annotations).length > 0 ? annotations : undefined;
}
function detectFormat(parsed) {
    if (isRecord(parsed)) {
        // JSON-RPC wrapper from MCP tools/list
        if (parsed.jsonrpc === "2.0" && isRecord(parsed.result) && Array.isArray(parsed.result.tools)) {
            return {
                format: "mcp",
                rawTools: parsed.result.tools,
                serverInfo: isRecord(parsed.result.serverInfo)
                    ? parsed.result.serverInfo
                    : undefined,
            };
        }
        // Normalized ToolCatalog snapshot
        if (parsed.schemaVersion === "1.0" && Array.isArray(parsed.tools)) {
            const fmt = typeof parsed.sourceFormat === "string"
                ? parsed.sourceFormat
                : "mcp";
            return {
                format: fmt,
                rawTools: parsed.tools,
                serverInfo: isRecord(parsed.serverInfo) ? parsed.serverInfo : undefined,
            };
        }
        // MCP tools/list shape or { tools: [...] }
        if (Array.isArray(parsed.tools)) {
            const detected = detectArrayFormat(parsed.tools);
            return {
                format: detected,
                rawTools: parsed.tools,
                serverInfo: isRecord(parsed.serverInfo) ? parsed.serverInfo : undefined,
            };
        }
        // Gemini tool object: { functionDeclarations: [...] }
        if (Array.isArray(parsed.functionDeclarations)) {
            return { format: "gemini", rawTools: parsed.functionDeclarations };
        }
        // Single tool object fallback
        if (typeof parsed.name === "string" || isRecord(parsed.function)) {
            const items = [parsed];
            return { format: detectArrayFormat(items), rawTools: items };
        }
    }
    if (Array.isArray(parsed)) {
        // Gemini tools array: [{ functionDeclarations: [...] }]
        if (parsed.length > 0 &&
            isRecord(parsed[0]) &&
            Array.isArray(parsed[0].functionDeclarations)) {
            const flattened = parsed.flatMap((entry) => isRecord(entry) && Array.isArray(entry.functionDeclarations)
                ? entry.functionDeclarations
                : []);
            return { format: "gemini", rawTools: flattened };
        }
        return { format: detectArrayFormat(parsed), rawTools: parsed };
    }
    throw new Error("Unsupported tool catalog JSON shape. Expected MCP tools/list, OpenAI tools array, Anthropic tools, or Gemini functionDeclarations.");
}
function detectArrayFormat(items) {
    for (const item of items) {
        if (!isRecord(item))
            continue;
        if (item.type === "function" && isRecord(item.function))
            return "openai-chat";
        if (item.type === "function" && typeof item.name === "string")
            return "openai-responses";
        if (isRecord(item.input_schema))
            return "anthropic";
        if (isRecord(item.inputSchema) || isRecord(item.annotations))
            return "mcp";
        if (isRecord(item.parameters)) {
            const paramType = item.parameters.type;
            if (typeof paramType === "string" && paramType === paramType.toUpperCase() && paramType !== "") {
                return "gemini";
            }
            return "openai-responses";
        }
    }
    return "mcp";
}
function normalizeSingleTool(raw, format, index) {
    if (!isRecord(raw)) {
        throw new Error(`Tool entry at index ${index} must be a JSON object.`);
    }
    // Already normalized snapshot entry
    if (isRecord(raw.inputSchema) && typeof raw.sourceFormat === "string") {
        const inputSchema = normalizeSchemaTypes(raw.inputSchema);
        const outputSchema = isRecord(raw.outputSchema)
            ? normalizeSchemaTypes(raw.outputSchema)
            : undefined;
        const annotations = extractAnnotations(raw.annotations);
        const name = asString(raw.name);
        const description = asString(raw.description);
        return {
            name,
            description,
            inputSchema,
            ...(outputSchema ? { outputSchema } : {}),
            ...(annotations ? { annotations } : {}),
            ...(typeof raw.strict === "boolean" ? { strict: raw.strict } : {}),
            sourceFormat: raw.sourceFormat,
            estimatedTokens: estimateToolTokens({
                name,
                description,
                inputSchema,
                outputSchema,
                annotations,
            }),
        };
    }
    let name = "";
    let description = "";
    let inputSchema = {};
    let outputSchema;
    let annotations;
    let strict;
    if (format === "openai-chat" || (raw.type === "function" && isRecord(raw.function))) {
        const fn = isRecord(raw.function) ? raw.function : raw;
        name = asString(fn.name);
        description = asString(fn.description);
        inputSchema = isRecord(fn.parameters) ? normalizeSchemaTypes(fn.parameters) : {};
        if (typeof fn.strict === "boolean")
            strict = fn.strict;
    }
    else if (format === "openai-responses" || (raw.type === "function" && typeof raw.name === "string")) {
        name = asString(raw.name);
        description = asString(raw.description);
        inputSchema = isRecord(raw.parameters) ? normalizeSchemaTypes(raw.parameters) : {};
        if (typeof raw.strict === "boolean")
            strict = raw.strict;
    }
    else if (format === "anthropic" || isRecord(raw.input_schema)) {
        name = asString(raw.name);
        description = asString(raw.description);
        inputSchema = isRecord(raw.input_schema) ? normalizeSchemaTypes(raw.input_schema) : {};
    }
    else if (format === "gemini") {
        name = asString(raw.name);
        description = asString(raw.description);
        inputSchema = isRecord(raw.parameters) ? normalizeSchemaTypes(raw.parameters) : {};
    }
    else {
        // MCP tool schema
        name = asString(raw.name);
        description = asString(raw.description);
        inputSchema = isRecord(raw.inputSchema)
            ? normalizeSchemaTypes(raw.inputSchema)
            : isRecord(raw.parameters)
                ? normalizeSchemaTypes(raw.parameters)
                : {};
        if (isRecord(raw.outputSchema)) {
            outputSchema = normalizeSchemaTypes(raw.outputSchema);
        }
        annotations = extractAnnotations(raw.annotations);
    }
    return {
        name,
        description,
        inputSchema,
        ...(outputSchema ? { outputSchema } : {}),
        ...(annotations ? { annotations } : {}),
        ...(strict !== undefined ? { strict } : {}),
        sourceFormat: format,
        estimatedTokens: estimateToolTokens({
            name,
            description,
            inputSchema,
            outputSchema,
            annotations,
        }),
    };
}
/**
 * Parses and normalizes any supported tool catalog JSON payload into a ToolCatalog.
 */
export function normalizeCatalog(parsed, options = {}) {
    const detected = detectFormat(parsed);
    const effectiveFormat = options.format && options.format !== "auto" ? options.format : detected.format;
    const tools = detected.rawTools.map((raw, idx) => normalizeSingleTool(raw, effectiveFormat, idx));
    const totalTokens = tools.reduce((sum, tool) => sum + tool.estimatedTokens, 0);
    const serverInfo = options.serverInfo ?? detected.serverInfo;
    return {
        schemaVersion: "1.0",
        source: options.source ?? "inline",
        sourceFormat: effectiveFormat,
        ...(serverInfo ? { serverInfo } : {}),
        generatedAt: new Date().toISOString(),
        totalTokens,
        tools,
    };
}
//# sourceMappingURL=normalize.js.map