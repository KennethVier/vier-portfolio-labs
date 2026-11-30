package com.vier.pesopilot.ai.security;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.exception.AiUnauthorizedException;
import com.vier.pesopilot.ai.execution.AiExecutionMetadata;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Local development static gateway token authenticator.
 * Strictly isolated to dev_token mode when app.ai.auth.allow-dev-token-mode=true.
 * Never wired on production routes.
 */
public class DevTokenAuthenticator implements AiRequestAuthenticator {

    private static final Logger LOGGER = LoggerFactory.getLogger(DevTokenAuthenticator.class);

    private final AiProperties.Access access;

    public DevTokenAuthenticator(AiProperties.Access access) {
        this.access = access;
    }

    @Override
    public VerifiedAiPrincipal authenticate(AiExecutionMetadata metadata) {
        String subject = metadata != null && metadata.clientKey() != null && !metadata.clientKey().isBlank()
                ? "dev:" + metadata.clientKey().trim()
                : "dev:unknown";

        if (access == null || !access.isRequireToken()) {
            return new VerifiedAiPrincipal(subject, AiApiConstants.AUTH_MODE_DEV_TOKEN);
        }

        String configuredToken = access.getToken();
        if (configuredToken == null || configuredToken.isBlank()) {
            LOGGER.warn("AI gateway dev token enforcement is enabled but no server token is configured");
            throw new AiExecutionUnavailableException("AI execution service is currently unavailable");
        }

        String providedToken = metadata != null ? metadata.gatewayAccessToken() : null;
        if (providedToken == null || providedToken.isBlank()) {
            throw new AiUnauthorizedException("Unauthorized AI gateway access");
        }

        boolean matches = MessageDigest.isEqual(
                configuredToken.getBytes(StandardCharsets.UTF_8),
                providedToken.trim().getBytes(StandardCharsets.UTF_8));
        if (!matches) {
            throw new AiUnauthorizedException("Unauthorized AI gateway access");
        }

        return new VerifiedAiPrincipal(subject, AiApiConstants.AUTH_MODE_DEV_TOKEN);
    }
}
