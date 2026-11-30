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

    private static final String JDBC_PREFIX = "jdbc:postgresql://";
    private static final Set<String> ALLOWED_JDBC_PARAMS = Set.of("sslmode", "sslrootcert");

    /**
     * Strict validation of the effective pgjdbc connection properties. Parses the URL (with the
     * same percent-decoding pgjdbc applies), allows ONLY {@code sslmode} and {@code sslrootcert},
     * rejects duplicates (case-insensitive), empty/malformed pairs, userinfo, multi-host lists,
     * fragments/semicolon tricks, and any override (sslfactory, sslhostnameverifier, sslcert, ...).
     * Requires exactly {@code sslmode=verify-full} and an absolute path to a readable X.509 CA
     * certificate file that is currently valid.
     */
    static String validateVerifiedTlsPostgresUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return "Production external inference requires PostgreSQL quota datasource URL";
        }
        if (!rawUrl.equals(rawUrl.trim()) || rawUrl.indexOf('#') >= 0 || rawUrl.indexOf(';') >= 0
                || rawUrl.chars().anyMatch(ch -> ch < 0x20 || ch == 0x7f || Character.isWhitespace(ch))) {
            return "Quota database URL contains forbidden characters";
        }
        if (!rawUrl.startsWith(JDBC_PREFIX)) {
            return "Production external inference requires jdbc:postgresql:// datasource URL";
        }
        String rest = rawUrl.substring(JDBC_PREFIX.length());
        int q = rest.indexOf('?');
        if (q < 0) {
            return "Production external inference requires sslmode=verify-full on quota database URL";
        }
        String authorityAndPath = rest.substring(0, q);
        String query = rest.substring(q + 1);
        int slash = authorityAndPath.indexOf('/');
        if (slash <= 0 || slash == authorityAndPath.length() - 1) {
            return "Quota database URL must contain a single host and a database name";
        }
        String authority = authorityAndPath.substring(0, slash);
        String database = authorityAndPath.substring(slash + 1);
        if (authority.indexOf('@') >= 0 || authority.indexOf(',') >= 0 || database.indexOf('/') >= 0
                || database.indexOf('%') >= 0 || database.indexOf('&') >= 0) {
            return "Quota database URL must not contain userinfo, multiple hosts or ambiguous path";
        }
        if (!authority.matches("[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?")) {
            return "Quota database URL host is invalid";
        }
        if (query.isEmpty()) {
            return "Production external inference requires sslmode=verify-full on quota database URL";
        }

        Map<String, String> params = new java.util.HashMap<>();
        Set<String> seenLower = new java.util.HashSet<>();
        for (String pair : query.split("&", -1)) {
            int eq = pair.indexOf('=');
            if (eq <= 0 || eq == pair.length() - 1) {
                return "Quota database URL contains an empty or malformed parameter";
            }
            String key;
            String value;
            try {
                key = java.net.URLDecoder.decode(pair.substring(0, eq), java.nio.charset.StandardCharsets.UTF_8);
                value = java.net.URLDecoder.decode(pair.substring(eq + 1), java.nio.charset.StandardCharsets.UTF_8);
            } catch (IllegalArgumentException ex) {
                return "Quota database URL contains invalid percent-encoding";
            }
            if (!seenLower.add(key.toLowerCase(Locale.ROOT))) {
                return "Quota database URL contains duplicate connection parameters";
            }
            if (!ALLOWED_JDBC_PARAMS.contains(key)) {
                return "Quota database URL contains an unsupported or unsafe connection parameter";
            }
            params.put(key, value);
        }
        if (!"verify-full".equals(params.get("sslmode"))) {
            return "Production external inference requires exactly sslmode=verify-full on quota database URL";
        }
        String certPath = params.get("sslrootcert");
        if (certPath == null || certPath.isBlank() || !certPath.equals(certPath.trim())) {
            return "Production external inference requires sslrootcert path on quota database URL";
        }
        File certFile = new File(certPath);
        if (!certFile.isAbsolute() || !certFile.isFile() || !certFile.canRead()) {
            return "Configured sslrootcert must be an absolute path to a readable file";
        }
        try (java.io.InputStream in = java.nio.file.Files.newInputStream(certFile.toPath())) {
            java.util.Collection<? extends java.security.cert.Certificate> certs =
                    java.security.cert.CertificateFactory.getInstance("X.509").generateCertificates(in);
            if (certs.isEmpty()) {
                return "Configured sslrootcert contains no X.509 certificate";
            }
            for (java.security.cert.Certificate cert : certs) {
                java.security.cert.X509Certificate x509 = (java.security.cert.X509Certificate) cert;
                x509.checkValidity();
                if (x509.getBasicConstraints() < 0) {
                    return "Configured sslrootcert is not a CA certificate";
                }
            }
        } catch (java.io.IOException | java.security.GeneralSecurityException | ClassCastException ex) {
            return "Configured sslrootcert is not a valid, currently valid X.509 CA certificate";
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
