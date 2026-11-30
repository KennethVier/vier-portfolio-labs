package com.vier.pesopilot.ai.provider;

public record AiProviderDiagnostics(
        String providerId,
        String model,
        boolean enabled,
        boolean configured,
        String statusReason
) {}
