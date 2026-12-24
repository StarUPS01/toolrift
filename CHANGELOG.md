# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-24

### Added
- Multi-format tool catalog normalizer supporting MCP `tools/list`, OpenAI Chat Completions, OpenAI Responses API, Anthropic `input_schema`, and Gemini `functionDeclarations`.
- Live MCP client inspection over `--stdio` (JSON-RPC 2.0 + pagination) and `--url` (Streamable HTTP + SSE).
- Deterministic lint rule engine (`provider-compat`, `mcp-safety`, `security`, `budget`, `routing`).
- Structural contract & token-delta diff engine (`toolrift diff`), including `git:<ref>:<path>` support.
- Output formatters for terminal (`pretty`), `json`, `sarif` (v2.1.0), and PR `markdown` comments.
- Composite GitHub Action (`action.yml` + `src/action.ts`) with idempotent PR comment upsert and step summaries.
