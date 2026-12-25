export const DEFAULT_CONFIG = {
    providers: ["openai-strict", "mcp"],
    maxToolTokens: 500,
    maxTotalTokens: 4000,
    minDescriptionLength: 12,
    similarityThreshold: 0.68,
    failOn: "error",
    requireAnnotations: true,
    rules: {},
};
const VALID_PROVIDERS = new Set([
    "openai-strict",
    "openai",
    "anthropic",
    "gemini",
    "mcp",
    "all",
]);
const VALID_FAIL_ON = new Set(["error", "warn", "none"]);
const VALID_RULE_SETTINGS = new Set(["error", "warn", "info", "off"]);
export function isConfigRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function mergeConfig(base, fileRaw, overrides) {
    const merged = {
        providers: [...base.providers],
        maxToolTokens: base.maxToolTokens,
        maxTotalTokens: base.maxTotalTokens,
        minDescriptionLength: base.minDescriptionLength,
        similarityThreshold: base.similarityThreshold,
        failOn: base.failOn,
        requireAnnotations: base.requireAnnotations,
        rules: { ...base.rules },
    };
    if (Array.isArray(fileRaw.providers)) {
        const providers = fileRaw.providers.filter((p) => typeof p === "string" && VALID_PROVIDERS.has(p));
        if (providers.length > 0)
            merged.providers = providers;
    }
    if (typeof fileRaw.maxToolTokens === "number" && Number.isFinite(fileRaw.maxToolTokens)) {
        merged.maxToolTokens = fileRaw.maxToolTokens;
    }
    if (typeof fileRaw.maxTotalTokens === "number" && Number.isFinite(fileRaw.maxTotalTokens)) {
        merged.maxTotalTokens = fileRaw.maxTotalTokens;
    }
    if (typeof fileRaw.minDescriptionLength === "number" &&
        Number.isFinite(fileRaw.minDescriptionLength)) {
        merged.minDescriptionLength = fileRaw.minDescriptionLength;
    }
    if (typeof fileRaw.similarityThreshold === "number" &&
        Number.isFinite(fileRaw.similarityThreshold)) {
        merged.similarityThreshold = fileRaw.similarityThreshold;
    }
    if (typeof fileRaw.failOn === "string" && VALID_FAIL_ON.has(fileRaw.failOn)) {
        merged.failOn = fileRaw.failOn;
    }
    if (typeof fileRaw.requireAnnotations === "boolean") {
        merged.requireAnnotations = fileRaw.requireAnnotations;
    }
    if (isConfigRecord(fileRaw.rules)) {
        for (const [ruleId, setting] of Object.entries(fileRaw.rules)) {
            if (typeof setting === "string" && VALID_RULE_SETTINGS.has(setting)) {
                merged.rules[ruleId] = setting;
            }
        }
    }
    if (overrides) {
        if (overrides.providers && overrides.providers.length > 0) {
            merged.providers = overrides.providers;
        }
        if (overrides.maxToolTokens !== undefined)
            merged.maxToolTokens = overrides.maxToolTokens;
        if (overrides.maxTotalTokens !== undefined)
            merged.maxTotalTokens = overrides.maxTotalTokens;
        if (overrides.minDescriptionLength !== undefined) {
            merged.minDescriptionLength = overrides.minDescriptionLength;
        }
        if (overrides.similarityThreshold !== undefined) {
            merged.similarityThreshold = overrides.similarityThreshold;
        }
        if (overrides.failOn !== undefined)
            merged.failOn = overrides.failOn;
        if (overrides.requireAnnotations !== undefined) {
            merged.requireAnnotations = overrides.requireAnnotations;
        }
        if (overrides.rules) {
            merged.rules = { ...merged.rules, ...overrides.rules };
        }
    }
    return merged;
}
export function parseProvidersFlag(raw) {
    const parts = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    const invalid = parts.filter((p) => !VALID_PROVIDERS.has(p));
    if (invalid.length > 0) {
        throw new Error(`Invalid provider target(s): ${invalid.join(", ")}. Expected one of: ${[...VALID_PROVIDERS].join(", ")}`);
    }
    return parts;
}
//# sourceMappingURL=config-core.js.map