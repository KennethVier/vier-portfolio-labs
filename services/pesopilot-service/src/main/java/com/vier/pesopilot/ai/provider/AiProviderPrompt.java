package com.vier.pesopilot.ai.provider;

public record AiProviderPrompt(
        String requestId,
        String systemInstruction,
        String userPrompt
) {}
