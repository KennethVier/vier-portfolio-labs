package com.vier.pesopilot.ai.provider;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.quota.AiPricingCatalog;

import java.io.File;
import java.net.URI;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

public final class GeminiModelValidator {

    public static final String MODEL_GEMINI_4_HYDROGEN = "gemini-4-hydrogen";
    public static final String MODEL_GEMINI_35_FLASH_LITE = "gemini-3.5-flash-lite";
    public static final String OFFICIAL_GEMINI_HOST = "generativelanguage.googleapis.com";

    private static final Pattern VALID_MODEL_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9._-]{1,63}$");

    /**
     * Model-aware supported REST ThinkingLevel enum values verified against
     * official Gemini docs:
     * - gemini-4-hydrogen: LOW, MEDIUM, HIGH, XHIGH (MINIMAL is not supported on
     * Gemini 4 models)
     * - gemini-3.5-flash-lite: MINIMAL, LOW, MEDIUM, HIGH (XHIGH is not supported
     * on Flash-Lite)
     */
    private static final Map<String, Set<String>> SUPPORTED_MODEL_THINKING_LEVELS = Map.of(
            MODEL_GEMINI_4_HYDROGEN, Set.of("LOW", "MEDIUM", "HIGH", "XHIGH"),
            MODEL_GEMINI_35_FLASH_LITE, Set.of("MINIMAL", "LOW", "MEDIUM", "HIGH"));

    /**
     * Starting with Gemini 3.5 Flash-Lite and Gemini 3.6+ / Gemini 4, sampling
     * parameters
     * (temperature, top_p, top_k) are deprecated and must be omitted from requests.
     */
    private static final Set<String> TEMPERATURE_OMITTED_MODELS = Set.of(
            MODEL_GEMINI_4_HYDROGEN,
            MODEL_GEMINI_35_FLASH_LITE);

    private GeminiModelValidator() {
    }

    public static String validateConfiguration(AiProperties.Gemini gemini) {
        if (gemini == null) {
            return "Gemini configuration is missing";
        }
        if (gemini.getApiKey() == null || gemini.getApiKey().isBlank()) {
            return "Gemini API key is not configured";
        }
        String normalizedModel = normalizeModelId(gemini.getModel());
        if (!isSupportedModelId(normalizedModel)) {
            return "Configured Gemini model identifier is invalid or unsupported";
        }
        if (!isValidBaseUrl(gemini.getBaseUrl(), gemini.isAllowInsecureLoopbackBaseUrl())) {
            return "Configured Gemini base URL must be the official HTTPS Google Gemini API destination";
        }
        if (gemini.getConnectTimeoutMs() < 500 || gemini.getConnectTimeoutMs() > 60000) {
            return "Gemini connect timeout must be between 500ms and 60000ms";
        }
        if (gemini.getReadTimeoutMs() < 1000 || gemini.getReadTimeoutMs() > 120000) {
            return "Gemini read timeout must be between 1000ms and 120000ms";
        }
        if (gemini.getMaxOutputTokens() < 64 || gemini.getMaxOutputTokens() > 8192) {
            return "Gemini maxOutputTokens must be between 64 and 8192";
        }
        if (gemini.getTemperature() != null) {
            double temp = gemini.getTemperature();
            if (!Double.isFinite(temp) || temp < 0.0 || temp > 2.0) {
                return "Gemini temperature must be a finite number between 0.0 and 2.0";
            }
        }
        String thinkingLevel = normalizeThinkingLevel(gemini.getThinkingLevel());
        if (thinkingLevel != null && !isSupportedThinkingLevel(normalizedModel, thinkingLevel)) {
            return "Configured Gemini thinking level is unsupported for the selected model";
        }
        return null;
    }

    public static String normalizeModelId(String model) {
        if (model == null) {
            return "";
        }
        return model.trim().toLowerCase(Locale.ROOT);
    }

    public static String normalizeThinkingLevel(String thinkingLevel) {
        if (thinkingLevel == null || thinkingLevel.isBlank()) {
            return null;
        }
        return thinkingLevel.trim().toUpperCase(Locale.ROOT);
    }

    public static boolean isSupportedModelId(String model) {
        if (model == null || model.isBlank()) {
            return false;
        }
        String normalized = normalizeModelId(model);
        return VALID_MODEL_PATTERN.matcher(normalized).matches()
                && SUPPORTED_MODEL_THINKING_LEVELS.containsKey(normalized);
    }

    public static boolean isSupportedThinkingLevel(String model, String rawThinkingLevel) {
        String normalizedModel = normalizeModelId(model);
        String normalizedLevel = normalizeThinkingLevel(rawThinkingLevel);
        if (normalizedLevel == null) {
            return true;
        }
        Set<String> allowedLevels = SUPPORTED_MODEL_THINKING_LEVELS.get(normalizedModel);
        return allowedLevels != null && allowedLevels.contains(normalizedLevel);
    }

    public static boolean shouldOmitTemperature(String model) {
        return TEMPERATURE_OMITTED_MODELS.contains(normalizeModelId(model));
    }

    public static boolean isLoopbackDestination(String baseUrl) {
        if (baseUrl == null || baseUrl.isBlank()) {
            return false;
        }
        try {
            URI uri = URI.create(baseUrl.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null || host.isBlank()) {
                return false;
            }
            if (uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null) {
                return false;
            }
            return "http".equalsIgnoreCase(scheme)
                    && ("127.0.0.1".equals(host) || "localhost".equalsIgnoreCase(host));
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    /**
     * Determines whether the parsed destination is an external (non-loopback) host.
     * Deliberately inspects the actual parsed URI rather than allowInsecureLoopbackBaseUrl.
     */
    public static boolean isExternalDestination(String baseUrl) {
        return !isLoopbackDestination(baseUrl);
    }

    /**
     * ADR-015 controlled production activation & F-3 isolation policy for HTTP-serving routes.
     *
     * <p>External Gemini destinations are DISABLED by default ({@code AI_ALLOW_PRODUCTION_EXTERNAL_INFERENCE=false}).
     * Even when explicitly authorized, external HTTP inference fails closed unless EVERY mandatory
     * production prerequisite is simultaneously satisfied:
     * - AI explicitly enabled and external inference explicitly authorized
     * - Strict official HTTPS Google Gemini host (allowInsecureLoopbackBaseUrl=false)
     * - Valid Gemini API key, model, thinking level, timeouts, and maxOutputTokens
     * - Supabase JWT auth only (allowDevTokenMode=false), HTTPS issuer & JWKS, audience, asymmetric algorithms (ES256/RS256), non-empty owner subject allowlist
     * - PostgreSQL persistent quota store with verified TLS (sslmode=verify-full + readable sslrootcert)
     * - Verified model pricing configuration (pricingConfigured=true + model tariff present)
     * - Positive bounded rate, concurrency, daily, and monthly microdollar ceilings (daily <= monthly)
     *
     * <p>Never uses client IP, browser origin, or forwarding headers as auth or privacy boundaries.
     * Loopback mocked providers remain supported for automated tests and local mocked UAT.
     */
    public static String validateHttpServingPolicy(AiProperties properties) {
        if (properties == null || !properties.isEnabled()) {
            return "AI execution disabled";
        }
        if (!"gemini".equalsIgnoreCase(properties.getProvider())) {
            return "Unsupported AI provider configured";
        }
        AiProperties.Gemini gemini = properties.getGemini();
        if (gemini == null) {
            return "Gemini configuration is missing";
        }

        boolean external = isExternalDestination(gemini.getBaseUrl());
        if (external) {
            if (!properties.isAllowProductionExternalInference()) {
                return "External Gemini inference via HTTP API routes is disabled (AI_ALLOW_PRODUCTION_EXTERNAL_INFERENCE=false)";
            }
            if (gemini.isAllowInsecureLoopbackBaseUrl()) {
                return "Insecure loopback base URL override must be disabled for production external inference";
            }
            if (!isValidBaseUrl(gemini.getBaseUrl(), false)) {
                return "Production external inference requires official HTTPS Google Gemini destination";
            }
        }

        String configError = validateConfiguration(gemini);
        if (configError != null) {
            return configError;
        }

        AiProperties.Auth auth = properties.getAuth();
        String authMode = auth != null ? auth.getMode() : "";

        if (external) {
            if (!"supabase_jwt".equalsIgnoreCase(authMode) || auth.isAllowDevTokenMode()) {
                return "Production external inference requires supabase_jwt authentication without dev-token fallback";
            }
            if (!isHttpsUri(auth.getIssuer()) || !isHttpsUri(auth.getJwksUri())) {
                return "Production external inference requires HTTPS Supabase JWT issuer and JWKS URI";
            }
            if (auth.getAudience() == null || auth.getAudience().isBlank()) {
                return "Production external inference requires non-empty JWT audience";
            }
            if (!hasOnlyAsymmetricAlgorithms(auth.getAllowedAlgorithms())) {
                return "Production external inference requires asymmetric JWT algorithms (ES256/RS256 only)";
            }
            if (auth.getAllowedSubjects() == null || auth.getAllowedSubjects().isBlank()) {
                return "Production external inference requires non-empty owner subject allowlist";
            }

            AiProperties.Quota quota = properties.getQuota();
            if (quota == null || !"postgres".equalsIgnoreCase(quota.getStore())) {
                return "Production external inference requires PostgreSQL persistent quota store";
            }
            String tlsDbError = validateVerifiedTlsPostgresUrl(quota.getDatasourceUrl());
            if (tlsDbError != null) {
                return tlsDbError;
            }
            if (!quota.isPricingConfigured() || !AiPricingCatalog.hasTariff(gemini.getModel())) {
                return "Production external inference requires verified model pricing configuration";
            }
            if (quota.getRequestsPerMinutePerUser() < 1
                    || quota.getDailyRequestsPerUser() < 1
                    || quota.getMaxConcurrentPerUser() < 1
                    || quota.getDailyBudgetMicrodollars() < 1L
                    || quota.getMonthlyBudgetMicrodollars() < quota.getDailyBudgetMicrodollars()) {
                return "Production external inference requires valid bounded rate, concurrency, and spend ceilings";
            }
            return null;
        }

        // Loopback mocked provider path (automated tests & local mocked UAT)
        if ("dev_token".equalsIgnoreCase(authMode)) {
            if (!auth.isAllowDevTokenMode()) {
                return "Development token authentication mode is prohibited on production routes";
            }
            AiProperties.Access access = properties.getAccess();
            if (access.isRequireToken() && (access.getToken() == null || access.getToken().isBlank())) {
                return "Gateway access token required but not configured";
            }
        } else if ("supabase_jwt".equalsIgnoreCase(authMode)) {
            if (auth.getIssuer() == null || auth.getIssuer().isBlank()
                    || auth.getJwksUri() == null || auth.getJwksUri().isBlank()
                    || auth.getAllowedSubjects() == null || auth.getAllowedSubjects().isBlank()) {
                return "Supabase JWT authentication configuration is incomplete";
            }
        } else {
            return "Unsupported AI authentication mode configured";
        }
        return null;
    }

    private static boolean isHttpsUri(String raw) {
        if (raw == null || raw.isBlank()) {
            return false;
        }
        try {
            URI uri = URI.create(raw.trim());
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && !uri.getHost().isBlank();
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private static boolean hasOnlyAsymmetricAlgorithms(String raw) {
        if (raw == null || raw.isBlank()) {
            return false;
        }
        boolean found = false;
        for (String part : raw.split(",")) {
            String alg = part.trim().toUpperCase(Locale.ROOT);
            if (alg.isEmpty()) {
                continue;
            }
            if (!"ES256".equals(alg) && !"RS256".equals(alg)) {
                return false;
            }
            found = true;
        }
        return found;
    }

    static String validateVerifiedTlsPostgresUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return "Production external inference requires PostgreSQL quota datasource URL";
        }
        String trimmed = rawUrl.trim();
        if (!trimmed.startsWith("jdbc:postgresql://")) {
            return "Production external inference requires jdbc:postgresql:// datasource URL";
        }
        if (!trimmed.contains("sslmode=verify-full")) {
            return "Production external inference requires sslmode=verify-full on quota database URL";
        }
        int certIdx = trimmed.indexOf("sslrootcert=");
        if (certIdx < 0) {
            return "Production external inference requires sslrootcert path on quota database URL";
        }
        int start = certIdx + "sslrootcert=".length();
        int end = trimmed.indexOf('&', start);
        String certPath = (end >= 0 ? trimmed.substring(start, end) : trimmed.substring(start)).trim();
        if (certPath.isEmpty()) {
            return "Production external inference requires non-empty sslrootcert path";
        }
        File certFile = new File(certPath);
        if (!certFile.isFile() || !certFile.canRead()) {
            return "Configured sslrootcert file does not exist or is not readable";
        }
        return null;
    }

    /**
     * Validation policy for the standalone non-web synthetic benchmark CLI.
     */
    public static String validateStandaloneBenchmarkPolicy(AiProperties properties, boolean dryRun) {
        if (properties == null) {
            return "AI benchmark configuration is missing";
        }
        if (!properties.isSyntheticOnly()) {
            return "Standalone benchmark requires mandatory synthetic-only fixture enforcement";
        }
        AiProperties.Gemini gemini = properties.getGemini();
        if (gemini == null) {
            return "Gemini configuration is missing";
        }

        if (dryRun) {
            String normalizedModel = normalizeModelId(gemini.getModel());
            if (!isSupportedModelId(normalizedModel)) {
                return "Configured Gemini model identifier is invalid or unsupported";
            }
            if (gemini.getMaxOutputTokens() < 64 || gemini.getMaxOutputTokens() > 8192) {
                return "Gemini maxOutputTokens must be between 64 and 8192";
            }
            if (gemini.getTemperature() != null) {
                double temp = gemini.getTemperature();
                if (!Double.isFinite(temp) || temp < 0.0 || temp > 2.0) {
                    return "Gemini temperature must be a finite number between 0.0 and 2.0";
                }
            }
            String thinkingLevel = normalizeThinkingLevel(gemini.getThinkingLevel());
            if (thinkingLevel != null && !isSupportedThinkingLevel(normalizedModel, thinkingLevel)) {
                return "Configured Gemini thinking level is unsupported for the selected model";
            }
            return null;
        }

        if (!properties.isEnabled()) {
            return "Standalone live benchmark requires explicit AI_ENABLED=true";
        }
        if (!"gemini".equalsIgnoreCase(properties.getProvider())) {
            return "Standalone live benchmark requires AI_PROVIDER=gemini";
        }
        return validateConfiguration(gemini);
    }

    public static boolean isValidBaseUrl(String baseUrl, boolean allowInsecureLoopback) {
        if (baseUrl == null || baseUrl.isBlank()) {
            return false;
        }
        try {
            URI uri = URI.create(baseUrl.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null || host.isBlank()) {
                return false;
            }
            if (uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null) {
                return false;
            }
            if ("https".equalsIgnoreCase(scheme)) {
                return OFFICIAL_GEMINI_HOST.equalsIgnoreCase(host);
            }
            if (allowInsecureLoopback && "http".equalsIgnoreCase(scheme)) {
                return "127.0.0.1".equals(host) || "localhost".equalsIgnoreCase(host);
            }
            return false;
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }
}
