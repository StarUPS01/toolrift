const VALID_TOOL_NAME_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const STOP_WORDS = new Set([
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "by",
    "for",
    "from",
    "in",
    "into",
    "is",
    "it",
    "of",
    "on",
    "or",
    "that",
    "the",
    "this",
    "to",
    "use",
    "used",
    "using",
    "with",
]);
function tokenizeForSimilarity(tool) {
    const combined = `${tool.name} ${tool.description}`
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .toLowerCase();
    const words = combined.split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
    return new Set(words);
}
function jaccardSimilarity(a, b) {
    if (a.size === 0 || b.size === 0)
        return 0;
    let intersection = 0;
    for (const token of a) {
        if (b.has(token))
            intersection++;
    }
    const union = a.size + b.size - intersection;
    return union === 0 ? 0 : intersection / union;
}
/**
 * Checks catalog-wide tool naming validity, duplicate definitions, token budgets,
 * and pairwise tool routing ambiguity.
 */
export function runBudgetAndRoutingRules(catalog, config) {
    const findings = [];
    const seenNames = new Map();
    for (const [idx, tool] of catalog.tools.entries()) {
        if (!VALID_TOOL_NAME_REGEX.test(tool.name)) {
            findings.push({
                ruleId: "naming/invalid-tool-name",
                severity: "error",
                toolName: tool.name || `<index:${idx}>`,
                path: "$.name",
                message: `Tool name "${tool.name}" must match ^[a-zA-Z0-9_-]{1,64}$ across providers.`,
                suggestion: "Use alphanumeric characters, underscores, or hyphens (max 64 chars).",
            });
        }
        const prevIndex = seenNames.get(tool.name);
        if (prevIndex !== undefined) {
            findings.push({
                ruleId: "naming/duplicate-tool-name",
                severity: "error",
                toolName: tool.name,
                path: "$.name",
                message: `Duplicate tool name "${tool.name}" (first seen at index ${prevIndex}).`,
                suggestion: "Rename one of the tools so tool names are unique across the catalog.",
            });
        }
        else {
            seenNames.set(tool.name, idx);
        }
        if (tool.estimatedTokens > config.maxToolTokens) {
            findings.push({
                ruleId: "budget/tool-token-limit",
                severity: "warn",
                toolName: tool.name,
                path: "$",
                message: `Estimated tool footprint (${tool.estimatedTokens} tokens) exceeds maxToolTokens (${config.maxToolTokens}).`,
                suggestion: "Trim redundant prose in descriptions or split oversized schemas.",
            });
        }
    }
    if (catalog.totalTokens > config.maxTotalTokens) {
        findings.push({
            ruleId: "budget/total-token-limit",
            severity: "error",
            toolName: "<catalog>",
            path: "$",
            message: `Total catalog token footprint (${catalog.totalTokens} est. tokens) exceeds maxTotalTokens (${config.maxTotalTokens}).`,
            suggestion: "Reduce per-tool schema verbosity or group/split rarely used tools.",
        });
    }
    // Pairwise routing overlap check
    const tokenSets = catalog.tools.map((t) => tokenizeForSimilarity(t));
    for (let i = 0; i < catalog.tools.length; i++) {
        const toolA = catalog.tools[i];
        const setA = tokenSets[i];
        if (!toolA || !setA || setA.size < 4)
            continue;
        for (let j = i + 1; j < catalog.tools.length; j++) {
            const toolB = catalog.tools[j];
            const setB = tokenSets[j];
            if (!toolB || !setB || setB.size < 4)
                continue;
            if (toolA.name === toolB.name)
                continue;
            const sim = jaccardSimilarity(setA, setB);
            if (sim >= config.similarityThreshold) {
                const pct = Math.round(sim * 100);
                findings.push({
                    ruleId: "routing/ambiguous-tools",
                    severity: "warn",
                    toolName: toolA.name,
                    path: "$.description",
                    message: `Tool "${toolA.name}" has ${pct}% name/description overlap with "${toolB.name}", increasing LLM misrouting risk.`,
                    suggestion: `Clarify distinct use-cases or explicitly differentiate "${toolA.name}" vs "${toolB.name}".`,
                });
            }
        }
    }
    return findings;
}
//# sourceMappingURL=budget-and-routing.js.map