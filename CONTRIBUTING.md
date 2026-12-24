# Contributing to toolrift

Thank you for helping improve `toolrift`! We welcome bug fixes, new provider/MCP lint rules, format adapters, and documentation improvements.

## Local Development

Requirements: **Node.js >= 20** (Node 24+ runs `.ts` files directly without building).

```bash
npm install
npm test
npm run typecheck
npm run build
```

Run the CLI locally during development:

```bash
node src/cli.ts check examples/clean-mcp.json
node src/cli.ts check examples/broken-tools.json
node src/cli.ts diff examples/clean-mcp.json examples/head-mcp.json
```

## Adding a New Lint Rule

1. Register the rule metadata in `src/rules/registry.ts` (`ALL_RULES`) so `toolrift rules` and SARIF output include it automatically.
2. Implement the deterministic check in the appropriate module under `src/rules/` (`provider-compat.ts`, `mcp-safety.ts`, or `budget-and-routing.ts`).
3. Keep `toolrift` **zero runtime dependencies** in `package.json`.
4. Add passing and failing unit tests in `tests/rules.test.ts`.
5. Update `README.md` if adding a new CLI flag or rule category.

## Pull Request Checklist

- All tests pass (`npm test`)
- TypeScript checks and build pass (`npm run typecheck && npm run build`)
- Changes keep `erasableSyntaxOnly` compatibility so Node 24 executes `src/` directly
- No unrelated formatting churn
