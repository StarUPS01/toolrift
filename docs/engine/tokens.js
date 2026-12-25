const TOKEN_CHUNK_REGEX = /'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu;
/**
 * Estimates BPE token count for arbitrary text using pre-tokenization boundaries
 * calibrated for modern GPT/Claude tokenizers (o200k_base / cl100k_base).
 * Zero external dependencies so CLI and GitHub Actions stay fast and portable.
 */
export function estimateTokens(text) {
    if (!text)
        return 0;
    const chunks = text.match(TOKEN_CHUNK_REGEX);
    if (!chunks)
        return Math.ceil(text.length / 4);
    let tokens = 0;
    for (const chunk of chunks) {
        const trimmed = chunk.trim();
        if (!trimmed) {
            tokens += Math.max(1, Math.ceil(chunk.length / 4));
            continue;
        }
        // Long snake_case/camelCase/URL identifiers split into subword pieces.
        if (/^[\p{L}\p{N}_-]+$/u.test(trimmed)) {
            if (trimmed.length <= 5) {
                tokens += 1;
            }
            else {
                const parts = trimmed
                    .replace(/([a-z])([A-Z])/g, "$1 $2")
                    .split(/[\s_-]+/)
                    .filter(Boolean);
                for (const part of parts) {
                    tokens += Math.max(1, Math.ceil(part.length / 5));
                }
            }
        }
        else {
            // Punctuation runs and JSON syntax characters typically pack ~2-3 chars/token.
            tokens += Math.max(1, Math.ceil(trimmed.length / 3));
        }
    }
    return tokens;
}
/**
 * Estimates total context tokens added by a single tool definition
 * when serialized into a model prompt (name, description, schema, annotations, and framing).
 */
export function estimateToolTokens(tool) {
    const payload = JSON.stringify({
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
        ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
        ...(tool.annotations ? { annotations: tool.annotations } : {}),
    });
    // Add ~12 tokens for provider wrapper framing per tool entry.
    return estimateTokens(payload) + 12;
}
//# sourceMappingURL=tokens.js.map