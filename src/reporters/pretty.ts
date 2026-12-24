import type { CheckReport, DiffReport, LintFinding, Severity } from "../types.ts";

const USE_COLOR = Boolean(process.stdout.isTTY) && !("NO_COLOR" in process.env);

function color(code: string, text: string): string {
  return USE_COLOR ? `\x1b[${code}m${text}\x1b[0m` : text;
}

const bold = (s: string) => color("1", s);
const dim = (s: string) => color("2", s);
const red = (s: string) => color("31", s);
const yellow = (s: string) => color("33", s);
const green = (s: string) => color("32", s);
const cyan = (s: string) => color("36", s);

function severityBadge(sev: Severity): string {
  if (sev === "error") return red("ERROR");
  if (sev === "warn") return yellow("WARN ");
  return cyan("INFO ");
}

function sortFindings(findings: LintFinding[]): LintFinding[] {
  const rank: Record<Severity, number> = { error: 0, warn: 1, info: 2 };
  return [...findings].sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export function formatCheckPretty(report: CheckReport): string {
  const lines: string[] = [];
  const { catalog, summary } = report;

  lines.push(bold(`toolrift check — ${catalog.source}`));
  lines.push(
    dim(
      `format: ${catalog.sourceFormat} | tools: ${summary.toolCount} | est. tokens: ${summary.totalTokens} (budget: ${report.config.maxTotalTokens})`,
    ),
  );
  lines.push("");

  const sorted = sortFindings(report.findings);
  if (sorted.length === 0) {
    lines.push(green("No contract, safety, or budget issues found."));
  } else {
    for (const f of sorted) {
      lines.push(
        `  ${severityBadge(f.severity)} ${bold(f.toolName)} ${dim(f.path)} ${dim(`[${f.ruleId}]`)}`,
      );
      lines.push(`        ${f.message}`);
      if (f.suggestion) {
        lines.push(`        ${dim(`fix: ${f.suggestion}`)}`);
      }
    }
  }

  lines.push("");
  const topTools = [...catalog.tools]
    .sort((a, b) => b.estimatedTokens - a.estimatedTokens)
    .slice(0, 5);
  if (topTools.length > 0) {
    lines.push(bold("Top tools by estimated token footprint:"));
    for (const t of topTools) {
      lines.push(`  - ${t.name}: ~${t.estimatedTokens} tokens`);
    }
    lines.push("");
  }

  const statusText = summary.passed ? green("PASSED") : red("FAILED");
  lines.push(
    `${bold("Result:")} ${statusText} (${summary.errors} errors, ${summary.warnings} warnings, ${summary.infos} info)`,
  );

  return lines.join("\n");
}

export function formatDiffPretty(report: DiffReport): string {
  const lines: string[] = [];
  const sign = report.tokenDelta >= 0 ? "+" : "";
  const toolSign = report.toolCountDelta >= 0 ? "+" : "";

  lines.push(bold("toolrift diff"));
  lines.push(dim(`base: ${report.baseSource}`));
  lines.push(dim(`head: ${report.headSource}`));
  lines.push(
    `Tools: ${report.baseToolCount} -> ${report.headToolCount} (${toolSign}${report.toolCountDelta}) | Est. tokens: ${report.baseTokens} -> ${report.headTokens} (${sign}${report.tokenDelta}, ${sign}${report.tokenDeltaPercent}%)`,
  );
  lines.push("");

  if (report.items.length === 0) {
    lines.push(green("No contract changes between base and head."));
  } else {
    lines.push(bold("Contract changes:"));
    for (const item of report.items) {
      const tag =
        item.impact === "breaking"
          ? red("BREAKING")
          : item.impact === "warn"
            ? yellow("WARN    ")
            : cyan("INFO    ");
      lines.push(`  ${tag} ${bold(item.toolName)} ${dim(item.path)}`);
      lines.push(`           ${item.message}`);
    }
  }

  if (report.newFindings.length > 0) {
    lines.push("");
    lines.push(bold("New lint regressions in head:"));
    for (const f of sortFindings(report.newFindings)) {
      lines.push(
        `  ${severityBadge(f.severity)} ${bold(f.toolName)} ${dim(f.path)} ${dim(`[${f.ruleId}]`)}`,
      );
      lines.push(`        ${f.message}`);
    }
  }

  lines.push("");
  const statusText = report.summary.passed ? green("PASSED") : red("FAILED");
  lines.push(
    `${bold("Result:")} ${statusText} (${report.summary.breaking} breaking, ${report.summary.warnings} warnings, ${report.summary.newErrors} new errors, ${report.resolvedFindingsCount} resolved)`,
  );

  return lines.join("\n");
}
