# Project Roadmap & Open-Source Growth Plan

## Part 1: `toolrift` Technical Roadmap

### v0.1.0 — Core Linter, Diff Engine & GitHub Action (Complete)
- Multi-format ingestion (MCP `tools/list`, OpenAI Chat/Responses, Anthropic, Gemini)
- Live MCP `stdio` and Streamable HTTP inspection
- OpenAI Strict Mode, Gemini Schema, MCP annotation, security, token budget, and routing rules
- Structural PR diff engine + Markdown/SARIF/JSON reporters + `action.yml`

### v0.2.0 — Static Code Extractor & Auto-Fix (`--fix`)
- Extract tool definitions directly from TypeScript source files using Zod / MCP SDK `server.tool(...)` AST patterns (no live server startup required)
- `toolrift check --fix` to automatically insert `additionalProperties: false`, wrap optional fields with `anyOf: [T, null]`, and update `required[]` for OpenAI Strict Mode
- Optional `js-tiktoken` peer dependency for exact `o200k_base` counts alongside zero-dep fallback

### v0.3.0 — MCP Prompts, Resources & Live Fuzz Smoke Checks
- Extend linting & diffing to MCP `resources/list` and `prompts/list`
- Safe deterministic schema validation probe (`toolrift probe --stdio ...`) verifying MCP error-handling compliance on invalid inputs without executing side effects
- Monorepo / multi-catalog config support (`toolrift.config.json` workspaces)

### v1.0.0 — Stable Ecosystem Infrastructure
- Published to npm (`toolrift`) and GitHub Marketplace Action
- Real-world compatibility matrix tested across major open-source MCP servers and AI SDKs
- Versioned rule presets (`recommended`, `strict`, `security`) and programmatic ESLint/Vitest integration

---

## Part 2: Companion Project Plan (Option 2 — Universal Streaming LLM & MCP VCR Proxy)

Once `toolrift` reaches v0.2+ with early adopters, your companion OSS infrastructure project can be **`llm-vcr`** (or similar available name):
- **Problem:** Deterministic CI testing for streaming OpenAI/Gemini/Anthropic SSE responses + MCP `stdio`/HTTP calls across TypeScript (`Vitest`/`Playwright`) and Python (`Pytest`).
- **Architecture:** Local record/replay proxy CLI (`Go` or zero-dep `TypeScript` binary) that intercepts LLM HTTP streams and MCP `stdio`, redacts secrets, saves readable YAML/JSON cassettes, and replays chunk timing deterministically in CI.

---

## Part 3: Maintainer Execution Checklist (For Qualifying Toward Codex for Open Source)

1. **Publish & Dogfood (Weeks 1–3):**
   - Configured repository links and Action references under `StarUPS01/toolrift`.
   - Push to a public GitHub repo (`StarUPS01/toolrift`), build (`npm run build`), tag `v0.1.0`, and publish to npm (`npm publish --access public`).
   - Run `toolrift` against 15–20 real public MCP servers to find edge cases, fix bugs, and document real findings.
2. **Drive Real Usage & Community Contributions (Months 1–4):**
   - Share practical demos ("How we caught 40% tool token bloat & OpenAI strict-mode breakages in PRs") on Hacker News (`Show HN`), Reddit (`r/typescript`, `r/LocalLLaMA`), and MCP/AI Discord communities.
   - Open `good first issue` tickets (e.g., new provider compatibility rules, LangChain/Vercel AI SDK extractors, Python/Pydantic JSON schema adapter) so external contributors submit PRs for you to review and merge.
   - Maintain crisp issue triage, security advisories, and semantic tagged releases (`v0.1.1`, `v0.2.0`, etc.).
3. **Apply When Signals Are Visible:**
   - Verify your GitHub profile and repo are public, your email matches your ChatGPT account, and you have real installs, active issues/PR reviews, and tagged releases before submitting `openai.com/form/codex-for-oss/`.
