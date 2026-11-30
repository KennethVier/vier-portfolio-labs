package com.vier.pesopilot.ai.quota;

public record AiQuotaRequest(
        String userSubject,
        String modelId,
        String thinkingLevel,
        int promptChars,
        int maxOutputTokens,
        String idempotencyKey
) {
}
