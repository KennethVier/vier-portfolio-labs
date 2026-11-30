package com.vier.pesopilot.ai.provider;

public record AiProviderResponse(
        String providerId,
        String model,
        String text,
        Integer promptTokens,
        Integer outputTokens,
        Integer thoughtsTokens,
        Integer totalTokens,
        Integer cachedContentTokens,
        Integer toolUsePromptTokens,
        String serviceTier,
        String finishReason) {
    public AiProviderResponse(
            String providerId,
            String model,
            String text,
            Integer promptTokens,
            Integer outputTokens,
            String finishReason) {
        this(providerId, model, text, promptTokens, outputTokens, null, null, null, null, null, finishReason);
    }
}
