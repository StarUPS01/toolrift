import { walkSchema } from "./schema-walk.js";
const OPENAI_STRICT_UNSUPPORTED_KEYWORDS = [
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
    "oneOf",
];
const GEMINI_UNSUPPORTED_KEYWORDS = [
    "additionalProperties",
    "$schema",
    "$defs",
    "definitions",
    "const",
    "patternProperties",
];
function hasProvider(providers, target) {
    if (providers.includes("all"))
        return true;
    if (target === "openai" && providers.includes("openai-strict"))
        return true;
    return providers.includes(target);
}
function isObjectSchema(schema) {
    return schema.type === "object" || (typeof schema.properties === "object" && schema.properties !== null);
}
function hasTypeDeclaration(schema) {
    return (schema.type !== undefined ||
        schema.enum !== undefined ||
        schema.const !== undefined ||
        schema.$ref !== undefined ||
        Array.isArray(schema.anyOf) ||
        Array.isArray(schema.oneOf) ||
        Array.isArray(schema.allOf));
}
/**
 * Evaluates cross-provider JSON Schema portability and OpenAI/Gemini strict-mode rules.
 */
export function runProviderCompatRules(tool, config) {
    const findings = [];
    const checkOpenAiStrict = hasProvider(config.providers, "openai-strict") || tool.strict === true;
    const checkGemini = hasProvider(config.providers, "gemini");
    const root = tool.inputSchema;
    // Tool description quality
    const trimmedDesc = tool.description.trim();
    if (!trimmedDesc) {
        findings.push({
            ruleId: "schema/empty-description",
            severity: "warn",
            toolName: tool.name,
            path: "$.description",
            message: "Tool description is empty.",
            suggestion: "Describe when the model should call this tool and what it returns.",
        });
    }
    else if (trimmedDesc.length < config.minDescriptionLength) {
        findings.push({
            ruleId: "schema/short-description",
            severity: "warn",
            toolName: tool.name,
            path: "$.description",
            message: `Tool description is very short (${trimmedDesc.length} chars; minimum recommended ${config.minDescriptionLength}).`,
            suggestion: "Expand the description with concrete purpose, inputs, and side-effect notes.",
        });
    }
    // Root schema shape checks
    if (!isObjectSchema(root)) {
        findings.push({
            ruleId: "schema/invalid-root-type",
            severity: "error",
            toolName: tool.name,
            path: "$.inputSchema",
            message: 'Root tool input schema must declare type: "object".',
            suggestion: 'Set { "type": "object", "properties": {}, "additionalProperties": false }.',
        });
    }
    for (const combinator of ["oneOf", "allOf", "anyOf"]) {
        if (Array.isArray(root[combinator])) {
            findings.push({
                ruleId: "schema/non-portable-combinator",
                severity: "error",
                toolName: tool.name,
                path: `$.inputSchema.${combinator}`,
                message: `Top-level "${combinator}" on root parameter schema is rejected by OpenAI/Anthropic/Gemini.`,
                suggestion: "Wrap variants inside a root object property instead.",
            });
        }
    }
    // String capacity check for OpenAI schemas
    if (hasProvider(config.providers, "openai")) {
        const serialized = JSON.stringify(root);
        if (serialized.length > 120_000) {
            findings.push({
                ruleId: "openai/string-definition-limit",
                severity: "error",
                toolName: tool.name,
                path: "$.inputSchema",
                provider: "openai",
                message: `Serialized schema length (${serialized.length} chars) exceeds OpenAI 120,000 char limit.`,
                suggestion: "Split large schemas or trim verbose enum/description text.",
            });
        }
    }
    walkSchema(root, {
        onUnresolvedRef: (ref, ctx) => {
            findings.push({
                ruleId: "schema/unresolved-ref",
                severity: "error",
                toolName: tool.name,
                path: `${ctx.path}.$ref`,
                message: `Unresolved local $ref "${ref}".`,
                suggestion: "Ensure the target exists under $defs or definitions, or inline the subschema.",
            });
        },
        onCircularRef: (ref, ctx) => {
            findings.push({
                ruleId: "schema/circular-ref",
                severity: "warn",
                toolName: tool.name,
                path: `${ctx.path}.$ref`,
                message: `Circular $ref detected for "${ref}".`,
                suggestion: "Unroll recursive definitions for strict-mode tool calling.",
            });
        },
        onNode: (schema, ctx) => {
            // Property-level checks
            if (ctx.propertyName) {
                if (!hasTypeDeclaration(schema)) {
                    findings.push({
                        ruleId: "schema/untyped-property",
                        severity: "warn",
                        toolName: tool.name,
                        path: ctx.path,
                        message: `Property "${ctx.propertyName}" does not declare a type, enum, anyOf, or $ref.`,
                        suggestion: 'Add an explicit JSON Schema "type" (e.g., "string", "number", "boolean").',
                    });
                }
                if (!schema.description || !String(schema.description).trim()) {
                    findings.push({
                        ruleId: "schema/missing-property-description",
                        severity: "warn",
                        toolName: tool.name,
                        path: `${ctx.path}.description`,
                        message: `Property "${ctx.propertyName}" has no description.`,
                        suggestion: "Add a short description explaining format, units, or valid values.",
                    });
                }
            }
            if (Array.isArray(schema.enum) && schema.enum.length > 1000 && hasProvider(config.providers, "openai")) {
                findings.push({
                    ruleId: "openai/enum-limit-exceeded",
                    severity: "error",
                    toolName: tool.name,
                    path: `${ctx.path}.enum`,
                    provider: "openai",
                    message: `Enum has ${schema.enum.length} values, exceeding OpenAI's 1,000 enum limit.`,
                    suggestion: "Accept a freeform string or validate allowed values server-side.",
                });
            }
            if (isObjectSchema(schema)) {
                const propKeys = Object.keys(schema.properties ?? {});
                if (propKeys.length > 5000 && hasProvider(config.providers, "openai")) {
                    findings.push({
                        ruleId: "openai/property-limit-exceeded",
                        severity: "error",
                        toolName: tool.name,
                        path: `${ctx.path}.properties`,
                        provider: "openai",
                        message: `Object has ${propKeys.length} properties, exceeding OpenAI's 5,000 property limit.`,
                    });
                }
                if (checkOpenAiStrict) {
                    if (ctx.objectDepth > 5) {
                        findings.push({
                            ruleId: "openai/nesting-depth-exceeded",
                            severity: "error",
                            toolName: tool.name,
                            path: ctx.path,
                            provider: "openai-strict",
                            message: `Object nesting depth ${ctx.objectDepth} exceeds OpenAI strict mode max depth of 5.`,
                            suggestion: "Flatten nested objects into shallower parameters.",
                        });
                    }
                    if (schema.additionalProperties !== false) {
                        findings.push({
                            ruleId: "openai/missing-additional-properties-false",
                            severity: "error",
                            toolName: tool.name,
                            path: `${ctx.path}.additionalProperties`,
                            provider: "openai-strict",
                            message: 'OpenAI strict mode requires "additionalProperties": false on every object schema.',
                            suggestion: 'Add "additionalProperties": false to this object schema.',
                        });
                    }
                    const requiredSet = new Set(Array.isArray(schema.required) ? schema.required : []);
                    const missingReq = propKeys.filter((k) => !requiredSet.has(k));
                    if (missingReq.length > 0) {
                        findings.push({
                            ruleId: "openai/missing-required-property",
                            severity: "error",
                            toolName: tool.name,
                            path: `${ctx.path}.required`,
                            provider: "openai-strict",
                            message: `OpenAI strict mode requires all properties in required[]; missing: ${missingReq.join(", ")}.`,
                            suggestion: 'Add all properties to "required" and use { "anyOf": [{ "type": "..." }, { "type": "null" }] } for optional fields.',
                        });
                    }
                }
            }
            if (checkOpenAiStrict) {
                for (const kw of OPENAI_STRICT_UNSUPPORTED_KEYWORDS) {
                    if (kw in schema && schema[kw] !== undefined) {
                        const suggestion = kw === "oneOf"
                            ? 'Replace "oneOf" with "anyOf" for OpenAI strict mode.'
                            : `Remove "${kw}" from the strict-mode schema and enforce or describe it in instructions/server validation.`;
                        findings.push({
                            ruleId: "openai/unsupported-keyword",
                            severity: "error",
                            toolName: tool.name,
                            path: `${ctx.path}.${kw}`,
                            provider: "openai-strict",
                            message: `Keyword "${kw}" is unsupported or rejected in OpenAI strict mode.`,
                            suggestion,
                        });
                    }
                }
            }
            if (checkGemini) {
                for (const kw of GEMINI_UNSUPPORTED_KEYWORDS) {
                    if (kw in schema && schema[kw] !== undefined) {
                        findings.push({
                            ruleId: "gemini/unsupported-keyword",
                            severity: "warn",
                            toolName: tool.name,
                            path: `${ctx.path}.${kw}`,
                            provider: "gemini",
                            message: `Keyword "${kw}" is not part of standard Gemini FunctionDeclaration Schema subsets.`,
                            suggestion: `Strip or transform "${kw}" before passing tool declarations to Gemini.`,
                        });
                    }
                }
            }
        },
    });
    return findings;
}
//# sourceMappingURL=provider-compat.js.map