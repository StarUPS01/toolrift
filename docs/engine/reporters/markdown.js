export const PR_COMMENT_MARKER = "<!-- toolrift-report -->";
function escapeCell(value) {
    return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}
function renderFindingsTable(findings) {
    const lines = [];
    lines.push("| Severity | Tool | Path | Rule | Message |");
    lines.push("| :--- | :--- | :--- | :--- | :--- |");
    for (const f of findings) {
        const icon = f.severity === "error" ? "🔴 error" : f.severity === "warn" ? "🟡 warn" : "🔵 info";
        lines.push(`| ${icon} | \`${escapeCell(f.toolName)}\` | \`${escapeCell(f.path)}\` | \`${escapeCell(f.ruleId)}\` | ${escapeCell(f.message)} |`);
    }
    return lines;
}
export function formatCheckMarkdown(report) {
    const { summary, catalog } = report;
    const status = summary.passed ? "✅ Passed" : "❌ Failed";
    const lines = [
        PR_COMMENT_MARKER,
        `## toolrift Contract Check — ${status}`,
        "",
        `- **Source:** \`${catalog.source}\` (\`${catalog.sourceFormat}\`)`,
        `- **Tools:** ${summary.toolCount} | **Est. Tokens:** ~${summary.totalTokens} / ${report.config.maxTotalTokens}`,
        `- **Findings:** ${summary.errors} errors, ${summary.warnings} warnings, ${summary.infos} info`,
        "",
    ];
    if (report.findings.length > 0) {
        lines.push("<details>");
        lines.push(`<summary>View ${report.findings.length} finding(s)</summary>`);
        lines.push("");
        lines.push(...renderFindingsTable(report.findings));
        lines.push("");
        lines.push("</details>");
    }
    else {
        lines.push("All tools passed provider compatibility, safety, and token budget checks.");
    }
    return lines.join("\n");
}
export function formatDiffMarkdown(report) {
    const status = report.summary.passed ? "✅ Passed" : "❌ Failed";
    const tokSign = report.tokenDelta >= 0 ? "+" : "";
    const toolSign = report.toolCountDelta >= 0 ? "+" : "";
    const lines = [
        PR_COMMENT_MARKER,
        `## toolrift Contract & Token Diff — ${status}`,
        "",
        "| Metric | Base | Head | Delta |",
        "| :--- | ---: | ---: | ---: |",
        `| Tools | ${report.baseToolCount} | ${report.headToolCount} | ${toolSign}${report.toolCountDelta} |`,
        `| Est. Tokens | ~${report.baseTokens} | ~${report.headTokens} | ${tokSign}${report.tokenDelta} (${tokSign}${report.tokenDeltaPercent}%) |`,
        `| Breaking Changes | — | — | ${report.summary.breaking} |`,
        `| New Lint Errors / Warnings | — | — | ${report.summary.newErrors} / ${report.summary.newWarnings} |`,
        "",
    ];
    if (report.items.length > 0) {
        lines.push("### Contract Changes");
        lines.push("");
        lines.push("| Impact | Tool | Path | Change |");
        lines.push("| :--- | :--- | :--- | :--- |");
        for (const item of report.items) {
            const icon = item.impact === "breaking" ? "🔴 breaking" : item.impact === "warn" ? "🟡 warn" : "🟢 info";
            lines.push(`| ${icon} | \`${escapeCell(item.toolName)}\` | \`${escapeCell(item.path)}\` | ${escapeCell(item.message)} |`);
        }
        lines.push("");
    }
    else {
        lines.push("No tool contract schema or annotation changes detected.");
        lines.push("");
    }
    if (report.newFindings.length > 0) {
        lines.push("<details open>");
        lines.push(`<summary>New lint regressions (${report.newFindings.length})</summary>`);
        lines.push("");
        lines.push(...renderFindingsTable(report.newFindings));
        lines.push("");
        lines.push("</details>");
        lines.push("");
    }
    if (report.resolvedFindingsCount > 0) {
        lines.push(`🎉 Resolved **${report.resolvedFindingsCount}** pre-existing lint finding(s).`);
    }
    return lines.join("\n");
}
//# sourceMappingURL=markdown.js.map