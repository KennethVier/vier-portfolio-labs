package com.vier.pesopilot.ai.quota;

public record AiQuotaRequest(
        String userSubject,
        String modelId,
        String thinkingLevel,
        long inputTokenBound,
        int maxOutputTokens,
        String idempotencyKey
) {
}
