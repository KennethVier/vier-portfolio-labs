package com.vier.pesopilot.ai.security;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.exception.AiForbiddenException;
import com.vier.pesopilot.ai.exception.AiUnauthorizedException;
import com.vier.pesopilot.ai.execution.AiExecutionMetadata;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtIssuerValidator;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;

import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Cryptographic Supabase JWT verifier using Spring Security OAuth2 Resource Server
 * (NimbusJwtDecoder + JWKS). Enforces:
 * - Explicitly permitted asymmetric JWS algorithms only (ES256, RS256 by default)
 * - Trusted project issuer (iss)
 * - Expected audience (aud)
 * - Expiration (exp) and not-before (nbf) with bounded clock skew
 * - Non-empty immutable subject (sub)
 * - Backend-managed owner subject allowlist
 *
 * Static development gateway tokens are NEVER accepted by this authenticator.
 */
public class SupabaseJwtAuthenticator implements AiRequestAuthenticator {

    private static final Logger LOGGER = LoggerFactory.getLogger(SupabaseJwtAuthenticator.class);
    private static final Set<SignatureAlgorithm> SUPPORTED_ASYMMETRIC_ALGORITHMS = Set.of(
            SignatureAlgorithm.ES256,
            SignatureAlgorithm.RS256);

    private final JwtDecoder jwtDecoder;
    private final Set<String> allowedSubjects;
    private final String configurationError;

    public SupabaseJwtAuthenticator(AiProperties.Auth authConfig, Clock clock) {
        this(authConfig, null, clock);
    }

    /**
     * Package-private constructor permitting injection of a pre-built JwtDecoder in tests
     * while preserving full claim, algorithm, and allowlist validation.
     */
    public SupabaseJwtAuthenticator(AiProperties.Auth authConfig, JwtDecoder customDecoder, Clock clock) {
        Clock effectiveClock = clock != null ? clock : Clock.systemUTC();
        if (authConfig == null) {
            this.jwtDecoder = null;
            this.allowedSubjects = Set.of();
            this.configurationError = "Supabase JWT authentication configuration is missing";
            return;
        }

        String issuer = authConfig.getIssuer();
        String jwksUri = authConfig.getJwksUri();
        String audience = authConfig.getAudience();
        Set<SignatureAlgorithm> allowedAlgorithms = parseAllowedAlgorithms(authConfig.getAllowedAlgorithms());
        Set<String> subjects = parseAllowedSubjects(authConfig.getAllowedSubjects());

        if (issuer == null || issuer.isBlank() || !isValidIssuerOrJwksUri(issuer)) {
            this.jwtDecoder = null;
            this.allowedSubjects = Set.of();
            this.configurationError = "Trusted Supabase JWT issuer URI is not configured";
            return;
        }
        if (customDecoder == null && (jwksUri == null || jwksUri.isBlank() || !isValidIssuerOrJwksUri(jwksUri))) {
            this.jwtDecoder = null;
            this.allowedSubjects = Set.of();
            this.configurationError = "Supabase JWKS URI is not configured";
            return;
        }
        if (audience == null || audience.isBlank()) {
            this.jwtDecoder = null;
            this.allowedSubjects = Set.of();
            this.configurationError = "Supabase JWT audience is not configured";
            return;
        }
        if (allowedAlgorithms.isEmpty()) {
            this.jwtDecoder = null;
            this.allowedSubjects = Set.of();
            this.configurationError = "No permitted asymmetric JWT algorithms configured";
            return;
        }
        if (subjects.isEmpty()) {
            this.jwtDecoder = null;
            this.allowedSubjects = Set.of();
            this.configurationError = "AI owner subject allowlist is not configured";
            return;
        }

        long skewSeconds = Math.max(0L, Math.min(300L, authConfig.getClockSkewSeconds()));
        OAuth2TokenValidator<Jwt> validator = buildValidator(issuer, audience, allowedAlgorithms, skewSeconds,
                effectiveClock);

        if (customDecoder != null) {
            if (customDecoder instanceof NimbusJwtDecoder nimbus) {
                nimbus.setJwtValidator(validator);
            }
            this.jwtDecoder = customDecoder;
        } else {
            NimbusJwtDecoder.JwkSetUriJwtDecoderBuilder builder = NimbusJwtDecoder.withJwkSetUri(jwksUri);
            for (SignatureAlgorithm alg : allowedAlgorithms) {
                builder.jwsAlgorithm(alg);
            }
            NimbusJwtDecoder decoder = builder.build();
            decoder.setJwtValidator(validator);
            this.jwtDecoder = decoder;
        }

        this.allowedSubjects = Set.copyOf(subjects);
        this.configurationError = null;
    }

    public boolean isConfigured() {
        return configurationError == null && jwtDecoder != null;
    }

    public String configurationError() {
        return configurationError;
    }

    @Override
    public VerifiedAiPrincipal authenticate(AiExecutionMetadata metadata) {
        if (!isConfigured()) {
            LOGGER.warn("Supabase JWT authentication unavailable reason={}", configurationError);
            throw new AiExecutionUnavailableException("AI execution service is currently unavailable");
        }

        String token = metadata != null ? metadata.bearerToken() : null;
        if (token == null || token.isBlank()) {
            throw new AiUnauthorizedException("Valid Bearer authentication token is required");
        }

        Jwt jwt;
        try {
            jwt = jwtDecoder.decode(token);
        } catch (JwtException ex) {
            LOGGER.warn("Supabase JWT cryptographic or claim validation failed");
            throw new AiUnauthorizedException("Authentication token is invalid or expired");
        }

        String subject = jwt.getSubject();
        if (subject == null || subject.isBlank()) {
            throw new AiUnauthorizedException("Authentication token is missing required subject");
        }

        String normalizedSubject = subject.trim();
        if (!allowedSubjects.contains(normalizedSubject)) {
            LOGGER.warn("Authenticated user subject is not in AI owner allowlist");
            throw new AiForbiddenException("Account is not authorized for Cloud AI access");
        }

        return new VerifiedAiPrincipal(normalizedSubject, AiApiConstants.AUTH_MODE_SUPABASE_JWT);
    }

    static OAuth2TokenValidator<Jwt> buildValidator(
            String issuer,
            String audience,
            Set<SignatureAlgorithm> allowedAlgorithms,
            long clockSkewSeconds,
            Clock clock) {
        JwtTimestampValidator timestampValidator = new JwtTimestampValidator(Duration.ofSeconds(clockSkewSeconds));
        timestampValidator.setClock(clock);

        JwtIssuerValidator issuerValidator = new JwtIssuerValidator(issuer);

        OAuth2TokenValidator<Jwt> audienceValidator = jwt -> {
            List<String> aud = jwt.getAudience();
            if (aud != null && aud.contains(audience)) {
                return OAuth2TokenValidatorResult.success();
            }
            return OAuth2TokenValidatorResult.failure(
                    new OAuth2Error("invalid_token", "Required audience is missing", null));
        };

        OAuth2TokenValidator<Jwt> subjectValidator = jwt -> {
            String sub = jwt.getSubject();
            if (sub != null && !sub.isBlank()) {
                return OAuth2TokenValidatorResult.success();
            }
            return OAuth2TokenValidatorResult.failure(
                    new OAuth2Error("invalid_token", "Required subject claim is missing", null));
        };

        Set<String> allowedAlgNames = allowedAlgorithms.stream()
                .map(SignatureAlgorithm::getName)
                .collect(Collectors.toSet());
        OAuth2TokenValidator<Jwt> algorithmValidator = jwt -> {
            Object algHeader = jwt.getHeaders().get("alg");
            if (algHeader instanceof String alg && allowedAlgNames.contains(alg)) {
                return OAuth2TokenValidatorResult.success();
            }
            return OAuth2TokenValidatorResult.failure(
                    new OAuth2Error("invalid_token", "JWT signing algorithm is not permitted", null));
        };

        OAuth2TokenValidator<Jwt> requiredExpirationValidator = jwt -> {
            if (jwt.getExpiresAt() != null) {
                return OAuth2TokenValidatorResult.success();
            }
            return OAuth2TokenValidatorResult.failure(
                    new OAuth2Error("invalid_token", "Required expiration claim (exp) is missing", null));
        };

        OAuth2TokenValidator<Jwt> requiredIssuedAtValidator = jwt -> {
            java.time.Instant iat = jwt.getIssuedAt();
            if (iat == null) {
                return OAuth2TokenValidatorResult.failure(
                        new OAuth2Error("invalid_token", "Required issued-at claim (iat) is missing", null));
            }
            if (iat.isAfter(clock.instant().plusSeconds(clockSkewSeconds))) {
                return OAuth2TokenValidatorResult.failure(
                        new OAuth2Error("invalid_token", "Token issued-at claim (iat) is in the future", null));
            }
            return OAuth2TokenValidatorResult.success();
        };

        // Note: JwtTimestampValidator validates exp and optional nbf (when present) without requiring nbf.
        return new DelegatingOAuth2TokenValidator<>(
                requiredExpirationValidator,
                requiredIssuedAtValidator,
                timestampValidator,
                issuerValidator,
                audienceValidator,
                subjectValidator,
                algorithmValidator);
    }

    static Set<SignatureAlgorithm> parseAllowedAlgorithms(String raw) {
        if (raw == null || raw.isBlank()) {
            return Set.of();
        }
        Set<SignatureAlgorithm> result = new LinkedHashSet<>();
        for (String token : raw.split(",")) {
            String normalized = token.trim().toUpperCase(Locale.ROOT);
            if (normalized.isEmpty()) {
                continue;
            }
            SignatureAlgorithm alg = SignatureAlgorithm.from(normalized);
            if (alg == null || !SUPPORTED_ASYMMETRIC_ALGORITHMS.contains(alg)) {
                // Fail closed if any unsupported/symmetric algorithm like HS256 or none is listed
                return Set.of();
            }
            result.add(alg);
        }
        return result;
    }

    static Set<String> parseAllowedSubjects(String raw) {
        if (raw == null || raw.isBlank()) {
            return Set.of();
        }
        return Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
    }

    private static boolean isValidIssuerOrJwksUri(String rawUri) {
        try {
            URI uri = URI.create(rawUri.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null || host.isBlank()) {
                return false;
            }
            if ("https".equalsIgnoreCase(scheme)) {
                return true;
            }
            return "http".equalsIgnoreCase(scheme)
                    && ("127.0.0.1".equals(host) || "localhost".equalsIgnoreCase(host));
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }
}
