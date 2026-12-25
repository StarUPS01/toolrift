import { runBudgetAndRoutingRules } from "./budget-and-routing.js";
import { runMcpSafetyRules } from "./mcp-safety.js";
import { runProviderCompatRules } from "./provider-compat.js";
function applyRuleOverrides(findings, config) {
    const result = [];
    for (const finding of findings) {
        const override = config.rules[finding.ruleId];
        if (override === "off")
            continue;
        if (override) {
            result.push({ ...finding, severity: override });
        }
        else {
            result.push(finding);
        }
    }
    return result;
}
/**
 * Runs all configured lint rules on a normalized ToolCatalog and builds a CheckReport.
 */
export function checkCatalog(catalog, config) {
    const rawFindings = [];
    for (const tool of catalog.tools) {
        rawFindings.push(...runProviderCompatRules(tool, config));
        rawFindings.push(...runMcpSafetyRules(tool, config));
    }
    rawFindings.push(...runBudgetAndRoutingRules(catalog, config));
    const findings = applyRuleOverrides(rawFindings, config);
    let errors = 0;
    let warnings = 0;
    let infos = 0;
    for (const f of findings) {
        if (f.severity === "error")
            errors++;
        else if (f.severity === "warn")
            warnings++;
        else
            infos++;
    }
    const passed = config.failOn === "none"
        ? true
        : config.failOn === "warn"
            ? errors === 0 && warnings === 0
            : errors === 0;
    return {
        catalog,
        config,
        findings,
        summary: {
            errors,
            warnings,
            infos,
            toolCount: catalog.tools.length,
            totalTokens: catalog.totalTokens,
            passed,
        },
    };
}
//# sourceMappingURL=engine.js.map