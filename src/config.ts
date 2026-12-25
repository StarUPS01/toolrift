import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_CONFIG, isConfigRecord, mergeConfig, parseProvidersFlag } from "./config-core.ts";
import type { CheckConfig } from "./types.ts";

export { DEFAULT_CONFIG, mergeConfig, parseProvidersFlag };

const CONFIG_FILENAMES = [".toolriftrc.json", "toolrift.config.json"];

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
    if (!isConfigRecord(parsed)) {
      throw new Error(`Config file must contain a JSON object: ${absPath}`);
    }
    raw = parsed;
  } else {
    for (const candidate of CONFIG_FILENAMES) {
      const candidatePath = resolve(cwd, candidate);
      if (existsSync(candidatePath)) {
        const parsed: unknown = JSON.parse(readFileSync(candidatePath, "utf8"));
        if (isConfigRecord(parsed)) {
          raw = parsed;
          break;
        }
      }
    }

    if (Object.keys(raw).length === 0) {
      const pkgPath = resolve(cwd, "package.json");
      if (existsSync(pkgPath)) {
        const pkg: unknown = JSON.parse(readFileSync(pkgPath, "utf8"));
        if (isConfigRecord(pkg) && isConfigRecord(pkg.toolrift)) {
          raw = pkg.toolrift;
        }
      }
    }
  }

  return mergeConfig(DEFAULT_CONFIG, raw, overrides);
}
