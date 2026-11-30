package com.vier.pesopilot.ai.execution;

public record AiExecutionMetadata(
        String cloudAiConsentHeader,
        String gatewayAccessToken,
        String clientKey,
        String authorizationHeader,
        String idempotencyKey
) {
    public AiExecutionMetadata(
            String cloudAiConsentHeader,
            String gatewayAccessToken,
            String clientKey) {
        this(cloudAiConsentHeader, gatewayAccessToken, clientKey, null, null);
    }

    public static AiExecutionMetadata empty() {
        return new AiExecutionMetadata(null, null, "unknown", null, null);
    }

    public boolean hasExplicitCloudAiConsent() {
        return cloudAiConsentHeader != null && "true".equalsIgnoreCase(cloudAiConsentHeader.trim());
    }

    public String bearerToken() {
        if (authorizationHeader == null) {
            return null;
        }
        String trimmed = authorizationHeader.trim();
        if (trimmed.length() <= 7 || !trimmed.regionMatches(true, 0, "Bearer ", 0, 7)) {
            return null;
        }
        String token = trimmed.substring(7).trim();
        return token.isEmpty() ? null : token;
    }

    public String normalizedIdempotencyKey() {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            return null;
        }
        String trimmed = idempotencyKey.trim();
        return trimmed.length() <= 128 ? trimmed : trimmed.substring(0, 128);
    }

    @Override
    public String toString() {
        return "AiExecutionMetadata{consentGranted=" + hasExplicitCloudAiConsent()
                + ", devTokenPresent=" + (gatewayAccessToken != null && !gatewayAccessToken.isBlank())
                + ", bearerPresent=" + (bearerToken() != null)
                + ", idempotencyKeyPresent=" + (normalizedIdempotencyKey() != null) + "}";
    }
}
