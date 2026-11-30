package com.vier.pesopilot.ai.config;

import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.execution.AiExecutionPort;
import com.vier.pesopilot.ai.execution.ProviderBackedAiExecutionPort;
import com.vier.pesopilot.ai.execution.UnavailableAiExecutionPort;
import com.vier.pesopilot.ai.gateway.RequestIdGenerator;
import com.vier.pesopilot.ai.guardrail.AiGuardrailValidator;
import com.vier.pesopilot.ai.prompt.FinancialSummaryPromptBuilder;
import com.vier.pesopilot.ai.provider.AiProviderDiagnostics;
import com.vier.pesopilot.ai.provider.GeminiModelValidator;
import com.vier.pesopilot.ai.provider.GeminiProviderAdapter;
import com.vier.pesopilot.ai.quota.AiPricingCatalog;
import com.vier.pesopilot.ai.quota.AiQuotaGuard;
import com.vier.pesopilot.ai.quota.FailClosedAiQuotaGuard;
import com.vier.pesopilot.ai.quota.InMemoryAiQuotaGuard;
import com.vier.pesopilot.ai.quota.PersistentAiQuotaGuard;
import com.vier.pesopilot.ai.security.AiRequestAuthenticator;
import com.vier.pesopilot.ai.security.AiUsageGuard;
import com.vier.pesopilot.ai.security.DevTokenAuthenticator;
import com.vier.pesopilot.ai.security.SupabaseJwtAuthenticator;
import com.vier.pesopilot.ai.security.SyntheticFixtureCatalog;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpClient;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;

@Configuration
@EnableConfigurationProperties(AiProperties.class)
public class AiConfig {

        private static final Logger LOGGER = LoggerFactory.getLogger(AiConfig.class);

        @Bean
        public RequestIdGenerator requestIdGenerator() {
                return () -> UUID.randomUUID().toString();
        }

        @Bean
        public Clock aiClock() {
                return Clock.systemUTC();
        }

        @Bean
        public AiGuardrailValidator aiGuardrailValidator() {
                return new AiGuardrailValidator();
        }

        @Bean
        public SyntheticFixtureCatalog syntheticFixtureCatalog(ObjectMapper objectMapper) {
                return new SyntheticFixtureCatalog(objectMapper);
        }

        @Bean
        public FinancialSummaryPromptBuilder financialSummaryPromptBuilder(
                        ObjectMapper objectMapper,
                        AiProperties properties) {
                return new FinancialSummaryPromptBuilder(
                                objectMapper,
                                properties.getLimits().getMaxContextChars());
        }

        @Bean
        public AiUsageGuard aiUsageGuard(AiProperties properties, Clock aiClock) {
                AiProperties.Limits limits = properties.getLimits();
                return new AiUsageGuard(
                                limits.getRequestsPerMinute(),
                                limits.getDailyRequests(),
                                limits.getMaxConcurrentRequests(),
                                limits.getMaxTrackedClients(),
                                aiClock);
        }

        @Bean
        public AiPricingCatalog aiPricingCatalog(AiProperties properties) {
                return new AiPricingCatalog(properties.getQuota().isPricingConfigured());
        }

        @Bean
        public AiRequestAuthenticator aiRequestAuthenticator(
                        AiProperties properties,
                        ObjectProvider<JwtDecoder> customJwtDecoderProvider,
                        Clock aiClock) {
                AiProperties.Auth auth = properties.getAuth();
                if (AiApiConstants.AUTH_MODE_DEV_TOKEN.equalsIgnoreCase(auth.getMode())
                                && auth.isAllowDevTokenMode()) {
                        return new DevTokenAuthenticator(properties.getAccess());
                }
                return new SupabaseJwtAuthenticator(auth, customJwtDecoderProvider.getIfAvailable(), aiClock);
        }

        @Bean(destroyMethod = "")
        public AiQuotaGuard aiQuotaGuard(
                        AiProperties properties,
                        AiUsageGuard inMemoryUsageGuard,
                        AiPricingCatalog pricingCatalog,
                        Clock aiClock) {
                AiProperties.Quota quota = properties.getQuota();
                if (AiApiConstants.QUOTA_STORE_IN_MEMORY.equalsIgnoreCase(quota.getStore())) {
                        return new InMemoryAiQuotaGuard(inMemoryUsageGuard);
                }
                if (!AiApiConstants.QUOTA_STORE_POSTGRES.equalsIgnoreCase(quota.getStore())) {
                        return new FailClosedAiQuotaGuard("Unsupported AI quota store configured");
                }
                if (quota.getDatasourceUrl() == null || quota.getDatasourceUrl().isBlank()) {
                        return new FailClosedAiQuotaGuard("AI quota database URL is not configured");
                }
                try {
                        HikariConfig hikari = new HikariConfig();
                        hikari.setJdbcUrl(quota.getDatasourceUrl());
                        if (quota.getDatasourceUsername() != null && !quota.getDatasourceUsername().isBlank()) {
                                hikari.setUsername(quota.getDatasourceUsername());
                        }
                        if (quota.getDatasourcePassword() != null) {
                                hikari.setPassword(quota.getDatasourcePassword());
                        }
                        hikari.setMaximumPoolSize(4);
                        hikari.setMinimumIdle(0);
                        hikari.setConnectionTimeout(5000L);
                        hikari.setInitializationFailTimeout(-1L);
                        hikari.setPoolName("pesopilot-ai-quota-pool");

                        HikariDataSource dataSource = new HikariDataSource(hikari);
                        JdbcTemplate jdbcTemplate = new JdbcTemplate(dataSource);
                        DataSourceTransactionManager txManager = new DataSourceTransactionManager(dataSource);
                        return new PersistentAiQuotaGuard(jdbcTemplate, txManager, pricingCatalog, quota, aiClock);
                } catch (Exception ex) {
                        LOGGER.warn("Failed to initialize persistent AI quota store; failing closed");
                        return new FailClosedAiQuotaGuard("AI quota database initialization failed");
                }
        }

        @Bean
        public AiProviderDiagnostics aiProviderDiagnostics(AiProperties properties) {
                if (!properties.isEnabled()) {
                        return new AiProviderDiagnostics(
                                        AiApiConstants.PROVIDER_UNAVAILABLE,
                                        null,
                                        false,
                                        false,
                                        "AI execution disabled");
                }

                if (!AiApiConstants.PROVIDER_GEMINI.equalsIgnoreCase(properties.getProvider())) {
                        return new AiProviderDiagnostics(
                                        properties.getProvider(),
                                        null,
                                        true,
                                        false,
                                        "Unsupported AI provider configured");
                }

                String policyError = GeminiModelValidator.validateHttpServingPolicy(properties);
                if (policyError != null) {
                        return new AiProviderDiagnostics(
                                        AiApiConstants.PROVIDER_GEMINI,
                                        GeminiModelValidator.normalizeModelId(properties.getGemini().getModel()),
                                        true,
                                        false,
                                        policyError);
                }

                return new AiProviderDiagnostics(
                                AiApiConstants.PROVIDER_GEMINI,
                                GeminiModelValidator.normalizeModelId(properties.getGemini().getModel()),
                                true,
                                true,
                                "READY");
        }

        @Bean
        public AiExecutionPort aiExecutionPort(
                        AiProperties properties,
                        AiProviderDiagnostics diagnostics,
                        FinancialSummaryPromptBuilder promptBuilder,
                        AiGuardrailValidator guardrailValidator,
                        AiQuotaGuard quotaGuard,
                        AiRequestAuthenticator authenticator,
                        SyntheticFixtureCatalog syntheticFixtureCatalog,
                        ObjectMapper objectMapper,
                        Clock aiClock) {
                String policyError = GeminiModelValidator.validateHttpServingPolicy(properties);
                if (!diagnostics.enabled()
                                || !diagnostics.configured()
                                || !AiApiConstants.PROVIDER_GEMINI.equalsIgnoreCase(diagnostics.providerId())
                                || policyError != null
                                || quotaGuard instanceof FailClosedAiQuotaGuard) {
                        LOGGER.info("AI execution port wired fail-closed provider={} reason={}",
                                        diagnostics.providerId(),
                                        policyError != null ? policyError
                                                        : (quotaGuard instanceof FailClosedAiQuotaGuard
                                                                        ? "Quota store unavailable"
                                                                        : diagnostics.statusReason()));
                        return new UnavailableAiExecutionPort();
                }

                AiProperties.Gemini gemini = properties.getGemini();
                // D-3: Disable HTTP redirects so x-goog-api-key can never be forwarded to
                // another host
                HttpClient httpClient = HttpClient.newBuilder()
                                .connectTimeout(Duration.ofMillis(gemini.getConnectTimeoutMs()))
                                .followRedirects(HttpClient.Redirect.NEVER)
                                .build();
                JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
                requestFactory.setReadTimeout(Duration.ofMillis(gemini.getReadTimeoutMs()));

                RestClient geminiRestClient = RestClient.builder()
                                .baseUrl(gemini.getBaseUrl())
                                .requestFactory(requestFactory)
                                .build();

                GeminiProviderAdapter geminiAdapter = new GeminiProviderAdapter(
                                geminiRestClient,
                                objectMapper,
                                gemini,
                                properties.getLimits().getMaxResponseChars());

                LOGGER.info("AI execution port wired to provider=gemini model={} syntheticOnly={} authMode={} quotaStore={}",
                                geminiAdapter.model(),
                                properties.isSyntheticOnly(),
                                properties.getAuth().getMode(),
                                properties.getQuota().getStore());

                return new ProviderBackedAiExecutionPort(
                                geminiAdapter,
                                promptBuilder,
                                guardrailValidator,
                                quotaGuard,
                                authenticator,
                                syntheticFixtureCatalog,
                                properties,
                                aiClock);
        }
}
