import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = resolve(ROOT, "dist");
const DOCS_ENGINE = resolve(ROOT, "docs/engine");

const ENGINE_FILES = [
  "browser.js",
  "config-core.js",
  "tokens.js",
  "types.js",
  "diff/diff-catalogs.js",
  "parsers/normalize.js",
  "reporters/json.js",
  "reporters/markdown.js",
  "reporters/sarif.js",
  "rules/autofix.js",
  "rules/budget-and-routing.js",
  "rules/engine.js",
  "rules/mcp-safety.js",
  "rules/provider-compat.js",
  "rules/registry.js",
  "rules/schema-walk.js",
];

if (!existsSync(DIST)) {
  throw new Error("dist/ does not exist. Run tsc before scripts/build-playground.mjs.");
}

rmSync(DOCS_ENGINE, { recursive: true, force: true });
mkdirSync(DOCS_ENGINE, { recursive: true });

for (const rel of ENGINE_FILES) {
  const srcFile = join(DIST, rel);
  const destFile = join(DOCS_ENGINE, rel);
  if (!existsSync(srcFile)) {
    throw new Error(`Missing compiled engine module: ${srcFile}`);
  }
  const contents = readFileSync(srcFile, "utf8");
  if (/["']node:[^"']+["']/.test(contents)) {
    throw new Error(`Browser engine module must not import node:* modules: ${rel}`);
  }
  cpSync(srcFile, destFile);
}

const topFiles = readdirSync(DOCS_ENGINE);
if (!topFiles.includes("browser.js")) {
  throw new Error("Failed to populate docs/engine/browser.js");
}
