# toolrift

**Deterministic MCP & AI tool contract linter, token budget guard, and PR diff GitHub Action.**

`toolrift` catches silent tool-calling regressions before they reach production—zero API keys, zero runtime dependencies, and sub-second execution in CI.

## What It Catches

- **OpenAI Strict Mode & Cross-Provider Incompatibilities:** Missing `additionalProperties: false`, optional fields absent from `required`, unsupported keywords (`default`, `pattern`, `format`, `minLength`, `minimum`, `oneOf`, `allOf`), nesting depth > 5, enum/property limits, and Gemini `Schema` incompatibilities.
- **MCP Safety & Spec Hygiene:** Unannotated tools (which strict MCP clients assume are destructive/open-world), `readOnlyHint: true` paired with destructive/write tool names (`delete_*`, `exec_*`), and ignored `destructiveHint`/`idempotentHint` combinations.
- **Tool-Poisoning & Security Signals:** Hidden zero-width/bidi Unicode characters, instruction-hijacking phrases in descriptions, and unconstrained risk-sensitive parameters (`command`, `sql`, `url`, `file_path`).
- **Context Token Bloat & Routing Collisions:** Estimates context tokens consumed by every tool definition, enforces per-tool and catalog-wide token budgets, and warns on pairs of tools with overlapping descriptions that confuse LLM tool routing.
- **Breaking PR Contract Diffs:** Compares snapshots, JSON files, git refs (`git:origin/main:tools.json`), or live MCP servers (`--stdio` / `--url`), flagging removed tools, new required params, narrowed enums, weakened safety annotations, and token deltas—and posts an idempotent Markdown summary directly on Pull Requests.

---

## 30-Second Quickstart

Requires **Node.js >= 20** (source runs directly on Node 24+ or built to `dist/` via `npm run build`).

```bash
# Lint an MCP tools/list, OpenAI, Anthropic, or Gemini tool JSON file
npx toolrift check examples/clean-mcp.json

# Inspect a live stdio MCP server directly
npx toolrift check --stdio "node examples/mock-mcp-server.mjs"

# Inspect a live Streamable HTTP MCP endpoint
npx toolrift check --url https://example.com/mcp -H "Authorization: Bearer $TOKEN"

# Diff current branch against origin/main
npx toolrift diff --git-base origin/main --file tools.json --format markdown

# Capture a normalized snapshot for CI contract comparisons
npx toolrift snapshot --stdio "node server.js" -o toolrift.snapshot.json

# Emit SARIF 2.1.0 for GitHub Code Scanning
npx toolrift check tools.json --format sarif -o toolrift.sarif
```

---

## Supported Input Formats

`toolrift` auto-detects or accepts `--input-format`:

- **MCP (`mcp`)**: `{ "tools": [...] }`, JSON-RPC `tools/list` output, or live `--stdio` / `--url` servers
- **OpenAI Chat Completions (`openai-chat`)**: `[{ "type": "function", "function": { ... } }]`
- **OpenAI Responses API (`openai-responses`)**: `[{ "type": "function", "name": "...", "parameters": { ... } }]`
- **Anthropic (`anthropic`)**: `[{ "name": "...", "input_schema": { ... } }]`
- **Gemini (`gemini`)**: `{ "functionDeclarations": [...] }` (including uppercase `"OBJECT"` / `"STRING"` schema types)

---

## GitHub Action Usage

Add `.github/workflows/toolrift.yml` to automatically diff tool contracts, enforce token budgets, and post a single updatable summary table on every Pull Request:

```yaml
name: Tool Contract Gate

on:
  pull_request:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  toolrift:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: StarUPS01/toolrift@v0.1.0
        with:
          target: tools.json
          providers: openai-strict,mcp
          max-tokens: "4000"
          comment-on-pr: "true"
```

You can also inspect a live MCP server on PRs by passing `stdio: "node dist/mcp-server.js"` and `base-target: "toolrift.snapshot.json"`.

---

## Configuration (`.toolriftrc.json`)

Run `toolrift init --ci` or create `.toolriftrc.json`:

```json
{
  "providers": ["openai-strict", "mcp"],
  "maxToolTokens": 500,
  "maxTotalTokens": 4000,
  "minDescriptionLength": 12,
  "similarityThreshold": 0.68,
  "failOn": "error",
  "requireAnnotations": true,
  "rules": {
    "schema/missing-property-description": "warn",
    "mcp/missing-annotations": "off"
  }
}
```

---

## Built-in Rules

Run `toolrift rules` for the full list. Key categories:

| Category | Examples |
| :--- | :--- |
| `provider` | `openai/missing-additional-properties-false`, `openai/missing-required-property`, `openai/unsupported-keyword`, `openai/nesting-depth-exceeded`, `gemini/unsupported-keyword` |
| `schema` | `schema/invalid-root-type`, `schema/non-portable-combinator`, `schema/unresolved-ref`, `schema/untyped-property`, `schema/empty-description` |
| `mcp-safety` | `mcp/missing-annotations`, `mcp/readonly-with-mutation-hint`, `mcp/destructive-name-mismatch` |
| `security` | `security/hidden-unicode`, `security/prompt-injection-pattern`, `security/unconstrained-risky-param` |
| `budget` | `budget/tool-token-limit`, `budget/total-token-limit` |
| `routing` | `routing/ambiguous-tools`, `naming/invalid-tool-name`, `naming/duplicate-tool-name` |

---

## Programmatic API

```ts
import { checkCatalog, diffCatalogs, loadCatalog, loadConfig } from "toolrift";

const config = loadConfig();
const catalog = await loadCatalog({ target: "tools.json" });
const report = checkCatalog(catalog, config);

if (!report.summary.passed) {
  console.error(report.findings);
}
```

---

## Contributing & Security

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) to set up locally and add new rules.
- Report security issues privately via [SECURITY.md](./SECURITY.md).
- Licensed under the [MIT License](./LICENSE).
