package com.vier.pesopilot.ai.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.ai")
public class AiProperties {

    private boolean enabled = false;
    private boolean allowProductionExternalInference = false;
    private boolean syntheticOnly = true;
    private String provider = "unavailable";
    private Gemini gemini = new Gemini();
    private Access access = new Access();
    private Auth auth = new Auth();
    private Quota quota = new Quota();
    private Limits limits = new Limits();

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public boolean isAllowProductionExternalInference() {
        return allowProductionExternalInference;
    }

    public void setAllowProductionExternalInference(boolean allowProductionExternalInference) {
        this.allowProductionExternalInference = allowProductionExternalInference;
    }

    public boolean isSyntheticOnly() {
        return syntheticOnly;
    }

    public void setSyntheticOnly(boolean syntheticOnly) {
        this.syntheticOnly = syntheticOnly;
    }

    public String getProvider() {
        return provider;
    }

    public void setProvider(String provider) {
        this.provider = provider != null ? provider.trim() : "";
    }

    public Gemini getGemini() {
        return gemini;
    }

    public void setGemini(Gemini gemini) {
        this.gemini = gemini != null ? gemini : new Gemini();
    }

    public Access getAccess() {
        return access;
    }

    public void setAccess(Access access) {
        this.access = access != null ? access : new Access();
    }

    public Auth getAuth() {
        return auth;
    }

    public void setAuth(Auth auth) {
        this.auth = auth != null ? auth : new Auth();
    }

    public Quota getQuota() {
        return quota;
    }

    public void setQuota(Quota quota) {
        this.quota = quota != null ? quota : new Quota();
    }

    public Limits getLimits() {
        return limits;
    }

    public void setLimits(Limits limits) {
        this.limits = limits != null ? limits : new Limits();
    }

    public static class Gemini {
        private String apiKey = "";
        private String model = "gemini-3.5-flash-lite";
        private String baseUrl = "https://generativelanguage.googleapis.com";
        private boolean allowInsecureLoopbackBaseUrl = false;
        private int connectTimeoutMs = 5000;
        private int readTimeoutMs = 20000;
        private int maxOutputTokens = 2048;
        private Double temperature = null;
        private String thinkingLevel = "MINIMAL";

        public String getApiKey() {
            return apiKey;
        }

        public void setApiKey(String apiKey) {
            this.apiKey = apiKey != null ? apiKey.trim() : "";
        }

        public String getModel() {
            return model;
        }

        public void setModel(String model) {
            this.model = model != null ? model.trim() : "";
        }

        public String getBaseUrl() {
            return baseUrl;
        }

        public void setBaseUrl(String baseUrl) {
            this.baseUrl = baseUrl != null ? baseUrl.trim() : "";
        }

        public boolean isAllowInsecureLoopbackBaseUrl() {
            return allowInsecureLoopbackBaseUrl;
        }

        public void setAllowInsecureLoopbackBaseUrl(boolean allowInsecureLoopbackBaseUrl) {
            this.allowInsecureLoopbackBaseUrl = allowInsecureLoopbackBaseUrl;
        }

        public int getConnectTimeoutMs() {
            return connectTimeoutMs;
        }

        public void setConnectTimeoutMs(int connectTimeoutMs) {
            this.connectTimeoutMs = connectTimeoutMs;
        }

        public int getReadTimeoutMs() {
            return readTimeoutMs;
        }

        public void setReadTimeoutMs(int readTimeoutMs) {
            this.readTimeoutMs = readTimeoutMs;
        }

        public int getMaxOutputTokens() {
            return maxOutputTokens;
        }

        public void setMaxOutputTokens(int maxOutputTokens) {
            this.maxOutputTokens = maxOutputTokens;
        }

        public Double getTemperature() {
            return temperature;
        }

        public void setTemperature(Double temperature) {
            this.temperature = temperature;
        }

        public String getThinkingLevel() {
            return thinkingLevel;
        }

        public void setThinkingLevel(String thinkingLevel) {
            this.thinkingLevel = thinkingLevel != null ? thinkingLevel.trim() : "";
        }

        @Override
        public String toString() {
            return "Gemini{model='" + model + "', baseUrl='" + baseUrl + "', apiKeyConfigured="
                    + !apiKey.isBlank() + ", connectTimeoutMs=" + connectTimeoutMs
                    + ", readTimeoutMs=" + readTimeoutMs + ", maxOutputTokens=" + maxOutputTokens
                    + ", thinkingLevel='" + thinkingLevel + "'}";
        }
    }

    public static class Access {
        private boolean requireToken = true;
        private String token = "";

        public boolean isRequireToken() {
            return requireToken;
        }

        public void setRequireToken(boolean requireToken) {
            this.requireToken = requireToken;
        }

        public String getToken() {
            return token;
        }

        public void setToken(String token) {
            this.token = token != null ? token.trim() : "";
        }

        @Override
        public String toString() {
            return "Access{requireToken=" + requireToken + ", tokenConfigured=" + !token.isBlank() + "}";
        }
    }

    public static class Limits {
        private int requestsPerMinute = 10;
        private int dailyRequests = 100;
        private int maxConcurrentRequests = 4;
        private int maxTrackedClients = 256;
        private int maxRequestBytes = 65536;
        private int maxContextChars = 24000;
        private int maxResponseChars = 5000;

        public int getRequestsPerMinute() {
            return requestsPerMinute;
        }

        public void setRequestsPerMinute(int requestsPerMinute) {
            this.requestsPerMinute = requestsPerMinute;
        }

        public int getDailyRequests() {
            return dailyRequests;
        }

        public void setDailyRequests(int dailyRequests) {
            this.dailyRequests = dailyRequests;
        }

        public int getMaxConcurrentRequests() {
            return maxConcurrentRequests;
        }

        public void setMaxConcurrentRequests(int maxConcurrentRequests) {
            this.maxConcurrentRequests = maxConcurrentRequests;
        }

        public int getMaxTrackedClients() {
            return maxTrackedClients;
        }

        public void setMaxTrackedClients(int maxTrackedClients) {
            this.maxTrackedClients = maxTrackedClients;
        }

        public int getMaxRequestBytes() {
            return maxRequestBytes;
        }

        public void setMaxRequestBytes(int maxRequestBytes) {
            this.maxRequestBytes = maxRequestBytes;
        }

        public int getMaxContextChars() {
            return maxContextChars;
        }

        public void setMaxContextChars(int maxContextChars) {
            this.maxContextChars = maxContextChars;
        }

        public int getMaxResponseChars() {
            return maxResponseChars;
        }

        public void setMaxResponseChars(int maxResponseChars) {
            this.maxResponseChars = maxResponseChars;
        }
    }

    public static class Auth {
        private String mode = "supabase_jwt";
        private boolean allowDevTokenMode = false;
        private String issuer = "";
        private String jwksUri = "";
        private String audience = "authenticated";
        private String allowedAlgorithms = "ES256,RS256";
        private String allowedSubjects = "";
        private long clockSkewSeconds = 30L;

        public String getMode() {
            return mode;
        }

        public void setMode(String mode) {
            this.mode = mode != null ? mode.trim() : "";
        }

        public boolean isAllowDevTokenMode() {
            return allowDevTokenMode;
        }

        public void setAllowDevTokenMode(boolean allowDevTokenMode) {
            this.allowDevTokenMode = allowDevTokenMode;
        }

        public String getIssuer() {
            return issuer;
        }

        public void setIssuer(String issuer) {
            this.issuer = issuer != null ? issuer.trim() : "";
        }

        public String getJwksUri() {
            return jwksUri;
        }

        public void setJwksUri(String jwksUri) {
            this.jwksUri = jwksUri != null ? jwksUri.trim() : "";
        }

        public String getAudience() {
            return audience;
        }

        public void setAudience(String audience) {
            this.audience = audience != null ? audience.trim() : "";
        }

        public String getAllowedAlgorithms() {
            return allowedAlgorithms;
        }

        public void setAllowedAlgorithms(String allowedAlgorithms) {
            this.allowedAlgorithms = allowedAlgorithms != null ? allowedAlgorithms.trim() : "";
        }

        public String getAllowedSubjects() {
            return allowedSubjects;
        }

        public void setAllowedSubjects(String allowedSubjects) {
            this.allowedSubjects = allowedSubjects != null ? allowedSubjects.trim() : "";
        }

        public long getClockSkewSeconds() {
            return clockSkewSeconds;
        }

        public void setClockSkewSeconds(long clockSkewSeconds) {
            this.clockSkewSeconds = clockSkewSeconds;
        }

        @Override
        public String toString() {
            return "Auth{mode='" + mode + "', allowDevTokenMode=" + allowDevTokenMode
                    + ", issuerConfigured=" + !issuer.isBlank()
                    + ", jwksUriConfigured=" + !jwksUri.isBlank()
                    + ", audience='" + audience + "'"
                    + ", allowedAlgorithms='" + allowedAlgorithms + "'"
                    + ", allowlistConfigured=" + !allowedSubjects.isBlank() + "}";
        }
    }

    public static class Quota {
        private String store = "postgres";
        private String datasourceUrl = "";
        private String datasourceUsername = "";
        private String datasourcePassword = "";
        private int requestsPerMinutePerUser = 3;
        private int dailyRequestsPerUser = 10;
        private int maxConcurrentPerUser = 1;
        private long dailyBudgetMicrodollars = 100_000L; // $0.10
        private long monthlyBudgetMicrodollars = 1_000_000L; // $1.00
        private long reservationLeaseSeconds = 90L;
        private long idempotencyWindowSeconds = 300L;
        private boolean pricingConfigured = false;

        public String getStore() {
            return store;
        }

        public void setStore(String store) {
            this.store = store != null ? store.trim() : "";
        }

        public String getDatasourceUrl() {
            return datasourceUrl;
        }

        public void setDatasourceUrl(String datasourceUrl) {
            this.datasourceUrl = datasourceUrl != null ? datasourceUrl.trim() : "";
        }

        public String getDatasourceUsername() {
            return datasourceUsername;
        }

        public void setDatasourceUsername(String datasourceUsername) {
            this.datasourceUsername = datasourceUsername != null ? datasourceUsername.trim() : "";
        }

        public String getDatasourcePassword() {
            return datasourcePassword;
        }

        public void setDatasourcePassword(String datasourcePassword) {
            this.datasourcePassword = datasourcePassword != null ? datasourcePassword : "";
        }

        public int getRequestsPerMinutePerUser() {
            return requestsPerMinutePerUser;
        }

        public void setRequestsPerMinutePerUser(int requestsPerMinutePerUser) {
            this.requestsPerMinutePerUser = requestsPerMinutePerUser;
        }

        public int getDailyRequestsPerUser() {
            return dailyRequestsPerUser;
        }

        public void setDailyRequestsPerUser(int dailyRequestsPerUser) {
            this.dailyRequestsPerUser = dailyRequestsPerUser;
        }

        public int getMaxConcurrentPerUser() {
            return maxConcurrentPerUser;
        }

        public void setMaxConcurrentPerUser(int maxConcurrentPerUser) {
            this.maxConcurrentPerUser = maxConcurrentPerUser;
        }

        public long getDailyBudgetMicrodollars() {
            return dailyBudgetMicrodollars;
        }

        public void setDailyBudgetMicrodollars(long dailyBudgetMicrodollars) {
            this.dailyBudgetMicrodollars = dailyBudgetMicrodollars;
        }

        public long getMonthlyBudgetMicrodollars() {
            return monthlyBudgetMicrodollars;
        }

        public void setMonthlyBudgetMicrodollars(long monthlyBudgetMicrodollars) {
            this.monthlyBudgetMicrodollars = monthlyBudgetMicrodollars;
        }

        public long getReservationLeaseSeconds() {
            return reservationLeaseSeconds;
        }

        public void setReservationLeaseSeconds(long reservationLeaseSeconds) {
            this.reservationLeaseSeconds = reservationLeaseSeconds;
        }

        public long getIdempotencyWindowSeconds() {
            return idempotencyWindowSeconds;
        }

        public void setIdempotencyWindowSeconds(long idempotencyWindowSeconds) {
            this.idempotencyWindowSeconds = idempotencyWindowSeconds;
        }

        public boolean isPricingConfigured() {
            return pricingConfigured;
        }

        public void setPricingConfigured(boolean pricingConfigured) {
            this.pricingConfigured = pricingConfigured;
        }

        @Override
        public String toString() {
            return "Quota{store='" + store + "', datasourceConfigured=" + !datasourceUrl.isBlank()
                    + ", rpmPerUser=" + requestsPerMinutePerUser
                    + ", dailyPerUser=" + dailyRequestsPerUser
                    + ", maxConcurrentPerUser=" + maxConcurrentPerUser
                    + ", dailyBudgetMicrodollars=" + dailyBudgetMicrodollars
                    + ", monthlyBudgetMicrodollars=" + monthlyBudgetMicrodollars + "}";
        }
    }
}
