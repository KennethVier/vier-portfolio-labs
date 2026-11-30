package com.vier.pesopilot.ai.provider;

public interface AiProviderAdapter {

    String providerId();

    String model();

    AiProviderDiagnostics diagnostics();

    AiProviderResponse generate(AiProviderPrompt prompt);
}
