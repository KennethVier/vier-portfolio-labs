package com.vier.pesopilot.ai.execution;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.dto.context.AiPromptContextDto;
import com.vier.pesopilot.ai.exception.AiConsentRequiredException;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.guardrail.AiGuardrailValidator;
import com.vier.pesopilot.ai.prompt.FinancialSummaryPromptBuilder;
import com.vier.pesopilot.ai.provider.AiProviderAdapter;
import com.vier.pesopilot.ai.provider.AiProviderDiagnostics;
import com.vier.pesopilot.ai.provider.AiProviderResponse;
import com.vier.pesopilot.ai.provider.GeminiModelValidator;
import com.vier.pesopilot.ai.quota.AiPricingCatalog;
import com.vier.pesopilot.ai.quota.AiQuotaGuard;
import com.vier.pesopilot.ai.quota.AiQuotaRequest;
import com.vier.pesopilot.ai.quota.AiQuotaReservation;
import com.vier.pesopilot.ai.quota.InMemoryAiQuotaGuard;
import com.vier.pesopilot.ai.security.AiRequestAuthenticator;
import com.vier.pesopilot.ai.security.AiUsageGuard;
import com.vier.pesopilot.ai.security.DevTokenAuthenticator;
import com.vier.pesopilot.ai.security.SyntheticFixtureCatalog;
import com.vier.pesopilot.ai.security.VerifiedAiPrincipal;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;

public class ProviderBackedAiExecutionPort implements AiExecutionPort {

    private static final Logger LOGGER = LoggerFactory.getLogger(ProviderBackedAiExecutionPort.class);

    private final AiProviderAdapter providerAdapter;
    private final FinancialSummaryPromptBuilder promptBuilder;
    private final AiGuardrailValidator guardrailValidator;
    private final AiQuotaGuard quotaGuard;
    private final AiRequestAuthenticator authenticator;
    private final SyntheticFixtureCatalog syntheticFixtureCatalog;
    private final AiProperties properties;
    private final Clock clock;

    public ProviderBackedAiExecutionPort(
            AiProviderAdapter providerAdapter,
            FinancialSummaryPromptBuilder promptBuilder,
            AiGuardrailValidator guardrailValidator,
            AiUsageGuard usageGuard,
            SyntheticFixtureCatalog syntheticFixtureCatalog,
            AiProperties properties,
            Clock clock) {
        this(
                providerAdapter,
                promptBuilder,
                guardrailValidator,
                new InMemoryAiQuotaGuard(usageGuard),
                new DevTokenAuthenticator(properties != null ? properties.getAccess() : null),
                syntheticFixtureCatalog,
                properties,
                clock);
    }

    public ProviderBackedAiExecutionPort(
            AiProviderAdapter providerAdapter,
            FinancialSummaryPromptBuilder promptBuilder,
            AiGuardrailValidator guardrailValidator,
            AiQuotaGuard quotaGuard,
            AiRequestAuthenticator authenticator,
            SyntheticFixtureCatalog syntheticFixtureCatalog,
            AiProperties properties,
            Clock clock) {
        this.providerAdapter = providerAdapter;
        this.promptBuilder = promptBuilder;
        this.guardrailValidator = guardrailValidator;
        this.quotaGuard = quotaGuard;
        this.authenticator = authenticator;
        this.syntheticFixtureCatalog = syntheticFixtureCatalog;
        this.properties = properties;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    @Override
    public void preflight(AiExecutionMetadata metadata) {
        preflightAndAuthenticate(metadata);
    }

    private VerifiedAiPrincipal preflightAndAuthenticate(AiExecutionMetadata metadata) {
        String policyError = GeminiModelValidator.validateHttpServingPolicy(properties);
        if (policyError != null) {
            LOGGER.warn("AI HTTP-serving policy blocked execution reason={}", policyError);
            throw new AiExecutionUnavailableException("AI execution service is currently unavailable");
        }

        AiProviderDiagnostics diagnostics = providerAdapter.diagnostics();
        if (!diagnostics.enabled() || !diagnostics.configured()) {
            LOGGER.warn("AI provider unavailable provider={} reason={}",
                    diagnostics.providerId(), diagnostics.statusReason());
            throw new AiExecutionUnavailableException("AI execution service is currently unavailable");
        }

        VerifiedAiPrincipal principal = authenticator.authenticate(metadata);
        enforceCloudAiConsent(metadata);
        return principal;
    }

    @Override
    public AiExecutionResult execute(AiExecutionCommand command) {
        long startNanos = System.nanoTime();

        VerifiedAiPrincipal principal = preflightAndAuthenticate(command.metadata());

        // Mandatory synthetic-only guard when syntheticOnly is enabled on loopback mocked UAT/tests:
        AiPromptContextDto effectiveContext = command.context();
        String syntheticScenarioId = null;
        if (properties.isSyntheticOnly()) {
            SyntheticFixtureCatalog.MatchedFixture matched = syntheticFixtureCatalog
                    .verifyAndReconstruct(command.context());
            effectiveContext = matched.canonicalContext();
            syntheticScenarioId = matched.scenarioId();
        }

        FinancialSummaryPromptBuilder.BuiltPrompt built = promptBuilder.build(command.requestId(),
                effectiveContext);
        guardrailValidator.validateInput(built.serializedContext());

        AiQuotaRequest quotaRequest = new AiQuotaRequest(
                principal.subjectId(),
                providerAdapter.model(),
                properties.getGemini().getThinkingLevel(),
                AiPricingCatalog.boundInputTokens(
                        built.providerPrompt().systemInstruction(),
                        built.providerPrompt().userPrompt()),
                properties.getGemini().getMaxOutputTokens(),
                command.metadata() != null ? command.metadata().normalizedIdempotencyKey() : null);

        try (AiQuotaReservation reservation = quotaGuard.reserve(quotaRequest)) {
            AiProviderResponse providerResponse = providerAdapter.generate(built.providerPrompt());

            // Settle billable provider usage immediately upon provider response so guardrail
            // rejections still accurately account for consumed provider tokens.
            reservation.settleSuccess(
                    providerResponse.promptTokens(),
                    providerResponse.outputTokens(),
                    resolveThoughtsTokens(providerResponse));

            guardrailValidator.validateResponse(
                    providerResponse.text(),
                    properties.getLimits().getMaxResponseChars(),
                    properties.getGemini().getApiKey());

            long latencyMs = (System.nanoTime() - startNanos) / 1_000_000L;
            LOGGER.info(
                    "AI explanation succeeded requestId={} authMode={} provider={} model={} syntheticScenario={} latencyMs={} promptTokens={} outputTokens={} thoughtsTokens={} totalTokens={} cachedTokens={} toolTokens={} serviceTier={} finishReason={}",
                    command.requestId(),
                    principal.authMode(),
                    providerResponse.providerId(),
                    providerResponse.model(),
                    syntheticScenarioId != null ? syntheticScenarioId : "unrestricted",
                    latencyMs,
                    formatTokenMetric(providerResponse.promptTokens()),
                    formatTokenMetric(providerResponse.outputTokens()),
                    formatTokenMetric(providerResponse.thoughtsTokens()),
                    formatTokenMetric(providerResponse.totalTokens()),
                    formatTokenMetric(providerResponse.cachedContentTokens()),
                    formatTokenMetric(providerResponse.toolUsePromptTokens()),
                    providerResponse.serviceTier() != null ? providerResponse.serviceTier() : "unavailable",
                    providerResponse.finishReason());

            return new AiExecutionResult(
                    command.requestId(),
                    providerResponse.text(),
                    Instant.now(clock));
        }
    }

    /**
     * Thinking tokens are billable even when thoughtsTokenCount is omitted. If absent, derive them
     * from totalTokenCount; if that is unavailable or inconsistent return null so settlement keeps
     * the full conservative reservation.
     */
    public static Integer resolveThoughtsTokens(AiProviderResponse r) {
        if (r.thoughtsTokens() != null) {
            return r.thoughtsTokens();
        }
        if (r.totalTokens() == null || r.promptTokens() == null || r.outputTokens() == null) {
            return null;
        }
        long derived = (long) r.totalTokens() - r.promptTokens() - r.outputTokens();
        return derived >= 0 && derived <= Integer.MAX_VALUE ? (int) derived : null;
    }

    private String formatTokenMetric(Integer value) {
        return value != null ? value.toString() : "unavailable";
    }

    private void enforceCloudAiConsent(AiExecutionMetadata metadata) {
        if (metadata == null || !metadata.hasExplicitCloudAiConsent()) {
            throw new AiConsentRequiredException("Explicit cloud AI consent is required");
        }
    }
}
