import type { CheckReport, DiffReport } from "../types.ts";

export function formatCheckJson(report: CheckReport): string {
  return JSON.stringify(report, null, 2);
}

export function formatDiffJson(report: DiffReport): string {
  return JSON.stringify(report, null, 2);
}
