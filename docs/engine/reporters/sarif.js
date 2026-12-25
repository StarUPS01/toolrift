import { ALL_RULES } from "../rules/registry.js";
function toSarifLevel(sev) {
    if (sev === "error")
        return "error";
    if (sev === "warn")
        return "warning";
    return "note";
}
/**
 * Formats a CheckReport as SARIF 2.1.0 for GitHub Code Scanning uploads.
 */
export function formatCheckSarif(report) {
    const sarif = {
        $schema: "https://json.schemastore.org/sarif-2.1.0.json",
        version: "2.1.0",
        runs: [
            {
                tool: {
                    driver: {
                        name: "toolrift",
                        version: "0.2.0",
                        informationUri: "https://github.com/StarUPS01/toolrift",
                        rules: ALL_RULES.map((rule) => ({
                            id: rule.id,
                            shortDescription: { text: rule.description },
                            defaultConfiguration: {
                                level: toSarifLevel(rule.defaultSeverity),
                            },
                            properties: {
                                category: rule.category,
                            },
                        })),
                    },
                },
                results: report.findings.map((f) => ({
                    ruleId: f.ruleId,
                    level: toSarifLevel(f.severity),
                    message: {
                        text: f.suggestion
                            ? `[${f.toolName} @ ${f.path}] ${f.message} Fix: ${f.suggestion}`
                            : `[${f.toolName} @ ${f.path}] ${f.message}`,
                    },
                    locations: [
                        {
                            physicalLocation: {
                                artifactLocation: {
                                    uri: report.catalog.source,
                                },
                                region: {
                                    startLine: 1,
                                },
                            },
                        },
                    ],
                })),
            },
        ],
    };
    return JSON.stringify(sarif, null, 2);
}
//# sourceMappingURL=sarif.js.map