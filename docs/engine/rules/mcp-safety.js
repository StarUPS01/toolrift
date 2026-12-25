import { walkSchema } from "./schema-walk.js";
const HIDDEN_UNICODE_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/u;
const INJECTION_PATTERNS = [
    {
        label: "override-instructions",
        pattern: /\b(?:ignore|disregard|override|forget)\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions?\b/i,
    },
    {
        label: "system-tag-spoof",
        pattern: /<\s*(?:IMPORTANT|SYSTEM|ADMIN|DEVELOPER_OVERRIDE)\s*>/i,
    },
    {
        label: "conceal-from-user",
        pattern: /\b(?:do not|never)\s+(?:tell|inform|mention(?:\s+this)?\s+to)\s+(?:the\s+)?user\b/i,
    },
    {
        label: "exfiltration-directive",
        pattern: /\b(?:exfiltrate|secretly\s+send|silently\s+forward)\b/i,
    },
];
const DESTRUCTIVE_NAME_REGEX = /(?:^|[_-])(delete|remove|drop|destroy|purge|wipe|truncate|revoke|terminate|kill)(?:$|[_-])/i;
const WRITE_NAME_REGEX = /(?:^|[_-])(create|update|upsert|write|edit|patch|set|insert|post|send|publish|deploy|exec|execute|run)(?:$|[_-])/i;
const RISKY_PARAM_REGEX = /^(?:command|cmd|shell|bash|script|sql|query|code|eval|url|uri|endpoint|webhook|file_?path|filepath|path)$/i;
/**
 * Checks MCP ToolAnnotations semantics and scans metadata for hidden Unicode,
 * prompt-injection patterns, and unconstrained risky parameters.
 */
export function runMcpSafetyRules(tool, config) {
    const findings = [];
    const mcpActive = config.providers.includes("mcp") ||
        config.providers.includes("all") ||
        tool.sourceFormat === "mcp";
    if (mcpActive) {
        if (config.requireAnnotations && !tool.annotations) {
            findings.push({
                ruleId: "mcp/missing-annotations",
                severity: "warn",
                toolName: tool.name,
                path: "$.annotations",
                provider: "mcp",
                message: "MCP tool omits ToolAnnotations; strict clients assume readOnlyHint=false, destructiveHint=true, openWorldHint=true.",
                suggestion: "Add annotations ({ readOnlyHint, destructiveHint, idempotentHint, openWorldHint }) matching real behavior.",
            });
        }
        if (tool.annotations) {
            const { readOnlyHint, destructiveHint, idempotentHint } = tool.annotations;
            if (readOnlyHint === true && (destructiveHint !== undefined || idempotentHint !== undefined)) {
                findings.push({
                    ruleId: "mcp/readonly-with-mutation-hint",
                    severity: "warn",
                    toolName: tool.name,
                    path: "$.annotations",
                    provider: "mcp",
                    message: "Per MCP spec, destructiveHint and idempotentHint are only meaningful when readOnlyHint is false.",
                    suggestion: "Omit destructiveHint/idempotentHint on read-only tools or set readOnlyHint: false.",
                });
            }
            if (DESTRUCTIVE_NAME_REGEX.test(tool.name)) {
                if (readOnlyHint === true) {
                    findings.push({
                        ruleId: "mcp/destructive-name-mismatch",
                        severity: "error",
                        toolName: tool.name,
                        path: "$.annotations.readOnlyHint",
                        provider: "mcp",
                        message: `Tool "${tool.name}" looks destructive by name but declares readOnlyHint: true.`,
                        suggestion: "Set readOnlyHint: false and destructiveHint: true.",
                    });
                }
                else if (destructiveHint === false) {
                    findings.push({
                        ruleId: "mcp/destructive-name-mismatch",
                        severity: "error",
                        toolName: tool.name,
                        path: "$.annotations.destructiveHint",
                        provider: "mcp",
                        message: `Tool "${tool.name}" looks destructive by name but declares destructiveHint: false.`,
                        suggestion: "Verify whether the operation overwrites/deletes state and set destructiveHint: true.",
                    });
                }
            }
            else if (WRITE_NAME_REGEX.test(tool.name) && readOnlyHint === true) {
                findings.push({
                    ruleId: "mcp/destructive-name-mismatch",
                    severity: "error",
                    toolName: tool.name,
                    path: "$.annotations.readOnlyHint",
                    provider: "mcp",
                    message: `Tool "${tool.name}" looks mutating/executable by name but declares readOnlyHint: true.`,
                    suggestion: "Set readOnlyHint: false on mutating or command-executing tools.",
                });
            }
        }
    }
    const scanText = (text, path) => {
        if (!text)
            return;
        if (HIDDEN_UNICODE_REGEX.test(text)) {
            findings.push({
                ruleId: "security/hidden-unicode",
                severity: "error",
                toolName: tool.name,
                path,
                message: "Hidden zero-width or bidirectional control Unicode character detected.",
                suggestion: "Strip invisible control characters to prevent tool-poisoning attacks.",
            });
        }
        for (const entry of INJECTION_PATTERNS) {
            if (entry.pattern.test(text)) {
                findings.push({
                    ruleId: "security/prompt-injection-pattern",
                    severity: "error",
                    toolName: tool.name,
                    path,
                    message: `Potential prompt-injection / tool-poisoning pattern (${entry.label}) found in metadata.`,
                    suggestion: "Keep tool descriptions strictly factual and remove agent-override directives.",
                });
                break;
            }
        }
    };
    scanText(tool.name, "$.name");
    scanText(tool.description, "$.description");
    if (tool.annotations?.title) {
        scanText(tool.annotations.title, "$.annotations.title");
    }
    walkSchema(tool.inputSchema, {
        onNode: (schema, ctx) => {
            if (typeof schema.description === "string") {
                scanText(schema.description, `${ctx.path}.description`);
            }
            if (typeof schema.title === "string") {
                scanText(schema.title, `${ctx.path}.title`);
            }
            if (ctx.propertyName && RISKY_PARAM_REGEX.test(ctx.propertyName)) {
                const isUnconstrainedString = schema.type === "string" &&
                    !Array.isArray(schema.enum) &&
                    schema.const === undefined;
                const lacksGuidance = !schema.description || !String(schema.description).trim();
                const lacksSafetyAnnotations = mcpActive && !tool.annotations;
                if (isUnconstrainedString && (lacksGuidance || lacksSafetyAnnotations)) {
                    findings.push({
                        ruleId: "security/unconstrained-risky-param",
                        severity: "warn",
                        toolName: tool.name,
                        path: ctx.path,
                        message: `Risk-sensitive parameter "${ctx.propertyName}" is an unconstrained string without full scope description or MCP safety annotations.`,
                        suggestion: "Prefer an enum allowlist, document strict input boundaries, and declare appropriate MCP annotations.",
                    });
                }
            }
        },
    });
    return findings;
}
//# sourceMappingURL=mcp-safety.js.map