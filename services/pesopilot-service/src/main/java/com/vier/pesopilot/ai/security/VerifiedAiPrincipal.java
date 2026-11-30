package com.vier.pesopilot.ai.security;

public record VerifiedAiPrincipal(
        String subjectId,
        String authMode
) {
}
