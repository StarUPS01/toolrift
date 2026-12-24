import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CheckConfig, FailOnThreshold, ProviderTarget, RuleSetting } from "./types.ts";

export const DEFAULT_CONFIG: CheckConfig = {
  providers: ["openai-strict", "mcp"],
  maxToolTokens: 500,
  maxTotalTokens: 4000,
  minDescriptionLength: 12,
  similarityThreshold: 0.68,
  failOn: "error",
  requireAnnotations: true,
  rules: {},
};

const VALID_PROVIDERS = new Set<ProviderTarget>([
  "openai-strict",
  "openai",
  "anthropic",
  "gemini",
  "mcp",
  "all",
]);

const VALID_FAIL_ON = new Set<FailOnThreshold>(["error", "warn", "none"]);
const VALID_RULE_SETTINGS = new Set<RuleSetting>(["error", "warn", "info", "off"]);

const CONFIG_FILENAMES = [
  ".toolriftrc.json",
  "toolrift.config.json",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Loads configuration from an explicit path, default config files in cwd,
 * or package.json#toolrift, merged with optional CLI overrides.
 */
export function loadConfig(
  explicitPath?: string,
  overrides?: Partial<CheckConfig>,
  cwd: string = process.cwd(),
): CheckConfig {
  let raw: Record<string, unknown> = {};

  if (explicitPath) {
    const absPath = resolve(cwd, explicitPath);
    if (!existsSync(absPath)) {
      throw new Error(`Config file not found: ${absPath}`);
    }
    const parsed: unknown = JSON.parse(readFileSync(absPath, "utf8"));
    if (!isRecord(parsed)) {
      throw new Error(`Config file must contain a JSON object: ${absPath}`);
    }
    raw = parsed;
  } else {
    for (const candidate of CONFIG_FILENAMES) {
      const candidatePath = resolve(cwd, candidate);
      if (existsSync(candidatePath)) {
        const parsed: unknown = JSON.parse(readFileSync(candidatePath, "utf8"));
        if (isRecord(parsed)) {
          raw = parsed;
          break;
        }
      }
    }

    if (Object.keys(raw).length === 0) {
      const pkgPath = resolve(cwd, "package.json");
      if (existsSync(pkgPath)) {
        const pkg: unknown = JSON.parse(readFileSync(pkgPath, "utf8"));
        if (isRecord(pkg) && isRecord(pkg.toolrift)) {
          raw = pkg.toolrift;
        }
      }
    }
  }

  return mergeConfig(DEFAULT_CONFIG, raw, overrides);
}

function mergeConfig(
  base: CheckConfig,
  fileRaw: Record<string, unknown>,
  overrides?: Partial<CheckConfig>,
): CheckConfig {
  const merged: CheckConfig = {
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
    const providers = fileRaw.providers.filter(
      (p): p is ProviderTarget => typeof p === "string" && VALID_PROVIDERS.has(p as ProviderTarget),
    );
    if (providers.length > 0) merged.providers = providers;
  }
  if (typeof fileRaw.maxToolTokens === "number" && Number.isFinite(fileRaw.maxToolTokens)) {
    merged.maxToolTokens = fileRaw.maxToolTokens;
  }
  if (typeof fileRaw.maxTotalTokens === "number" && Number.isFinite(fileRaw.maxTotalTokens)) {
    merged.maxTotalTokens = fileRaw.maxTotalTokens;
  }
  if (
    typeof fileRaw.minDescriptionLength === "number" &&
    Number.isFinite(fileRaw.minDescriptionLength)
  ) {
    merged.minDescriptionLength = fileRaw.minDescriptionLength;
  }
  if (
    typeof fileRaw.similarityThreshold === "number" &&
    Number.isFinite(fileRaw.similarityThreshold)
  ) {
    merged.similarityThreshold = fileRaw.similarityThreshold;
  }
  if (typeof fileRaw.failOn === "string" && VALID_FAIL_ON.has(fileRaw.failOn as FailOnThreshold)) {
    merged.failOn = fileRaw.failOn as FailOnThreshold;
  }
  if (typeof fileRaw.requireAnnotations === "boolean") {
    merged.requireAnnotations = fileRaw.requireAnnotations;
  }
  if (isRecord(fileRaw.rules)) {
    for (const [ruleId, setting] of Object.entries(fileRaw.rules)) {
      if (typeof setting === "string" && VALID_RULE_SETTINGS.has(setting as RuleSetting)) {
        merged.rules[ruleId] = setting as RuleSetting;
      }
    }
  }

  if (overrides) {
    if (overrides.providers && overrides.providers.length > 0) {
      merged.providers = overrides.providers;
    }
    if (overrides.maxToolTokens !== undefined) merged.maxToolTokens = overrides.maxToolTokens;
    if (overrides.maxTotalTokens !== undefined) merged.maxTotalTokens = overrides.maxTotalTokens;
    if (overrides.minDescriptionLength !== undefined) {
      merged.minDescriptionLength = overrides.minDescriptionLength;
    }
    if (overrides.similarityThreshold !== undefined) {
      merged.similarityThreshold = overrides.similarityThreshold;
    }
    if (overrides.failOn !== undefined) merged.failOn = overrides.failOn;
    if (overrides.requireAnnotations !== undefined) {
      merged.requireAnnotations = overrides.requireAnnotations;
    }
    if (overrides.rules) {
      merged.rules = { ...merged.rules, ...overrides.rules };
    }
  }

  return merged;
}

export function parseProvidersFlag(raw: string): ProviderTarget[] {
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const invalid = parts.filter((p) => !VALID_PROVIDERS.has(p as ProviderTarget));
  if (invalid.length > 0) {
    throw new Error(
      `Invalid provider target(s): ${invalid.join(", ")}. Expected one of: ${[...VALID_PROVIDERS].join(", ")}`,
    );
  }
  return parts as ProviderTarget[];
}
