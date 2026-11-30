package com.vier.pesopilot.ai.benchmark;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.dto.context.AiPromptContextDto;
import com.vier.pesopilot.ai.dto.context.CashflowInsightDto;
import com.vier.pesopilot.ai.dto.context.ExpenseInsightDto;
import com.vier.pesopilot.ai.dto.context.IncomeInsightDto;
import com.vier.pesopilot.ai.dto.context.InsightsDto;
import com.vier.pesopilot.ai.dto.context.SavingsInsightDto;
import com.vier.pesopilot.ai.exception.AiGuardrailViolationException;
import com.vier.pesopilot.ai.guardrail.AiGuardrailValidator;
import com.vier.pesopilot.ai.prompt.FinancialSummaryPromptBuilder;
import com.vier.pesopilot.ai.provider.AiProviderAdapter;
import com.vier.pesopilot.ai.provider.AiProviderDiagnostics;
import com.vier.pesopilot.ai.provider.AiProviderPrompt;
import com.vier.pesopilot.ai.provider.AiProviderResponse;
import com.vier.pesopilot.ai.provider.GeminiModelValidator;
import com.vier.pesopilot.ai.provider.GeminiProviderAdapter;
import com.vier.pesopilot.ai.security.AiUsageGuard;
import com.vier.pesopilot.ai.security.SyntheticFixtureCatalog;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpClient;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Standalone non-web synthetic benchmark runner for evaluating approved Gemini model
 * candidates ({@code gemini-4-hydrogen} and {@code gemini-3.5-flash-lite}) strictly against
 * server-owned {@link SyntheticFixtureCatalog} scenarios {@code S1}-{@code S8}.
 *
 * <p>Intentionally NOT a Spring {@code @Component}: never wired into or invoked by the
 * normal HTTP-serving Spring Boot application.
 */
public final class SyntheticBenchmarkRunner {

    private static final Logger LOGGER = LoggerFactory.getLogger(SyntheticBenchmarkRunner.class);
    private static final String BENCHMARK_CLIENT_KEY = "standalone-synthetic-benchmark";

    // Verified Standard Paid Tier rates (USD per 1,000,000 tokens; output rate includes thinking tokens)
    private static final double HYDROGEN_INPUT_PER_MILLION = 1.50;
    private static final double HYDROGEN_OUTPUT_PER_MILLION = 7.50;
    private static final double FLASH_LITE_INPUT_PER_MILLION = 0.30;
    private static final double FLASH_LITE_OUTPUT_PER_MILLION = 2.50;

    private final AiProperties properties;
    private final SyntheticFixtureCatalog catalog;
    private final FinancialSummaryPromptBuilder promptBuilder;
    private final AiGuardrailValidator guardrailValidator;
    private final AiUsageGuard usageGuard;
    private final AiProviderAdapter providerAdapter;
    private final Clock clock;
    private final boolean dryRun;

    public SyntheticBenchmarkRunner(
            AiProperties properties,
            SyntheticFixtureCatalog catalog,
            FinancialSummaryPromptBuilder promptBuilder,
            AiGuardrailValidator guardrailValidator,
            AiUsageGuard usageGuard,
            AiProviderAdapter providerAdapter,
            Clock clock,
            boolean dryRun
    ) {
        String policyError = GeminiModelValidator.validateStandaloneBenchmarkPolicy(properties, dryRun);
        if (policyError != null) {
            throw new IllegalStateException(policyError);
        }
        this.properties = properties;
        this.catalog = catalog;
        this.promptBuilder = promptBuilder;
        this.guardrailValidator = guardrailValidator;
        this.usageGuard = usageGuard;
        this.providerAdapter = providerAdapter;
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.dryRun = dryRun;
    }

    public static SyntheticBenchmarkRunner create(
            AiProperties properties,
            ObjectMapper objectMapper,
            Clock clock,
            boolean dryRun
    ) {
        String policyError = GeminiModelValidator.validateStandaloneBenchmarkPolicy(properties, dryRun);
        if (policyError != null) {
            throw new IllegalStateException(policyError);
        }

        Clock effectiveClock = clock != null ? clock : Clock.systemUTC();
        AiProperties.Limits limits = properties.getLimits();
        SyntheticFixtureCatalog catalog = new SyntheticFixtureCatalog(objectMapper);
        FinancialSummaryPromptBuilder promptBuilder = new FinancialSummaryPromptBuilder(
                objectMapper,
                limits.getMaxContextChars()
        );
        AiGuardrailValidator guardrailValidator = new AiGuardrailValidator();
        AiUsageGuard usageGuard = new AiUsageGuard(
                limits.getRequestsPerMinute(),
                limits.getDailyRequests(),
                limits.getMaxConcurrentRequests(),
                limits.getMaxTrackedClients(),
                effectiveClock
        );

        AiProviderAdapter adapter = dryRun
                ? new DryRunMockProviderAdapter(GeminiModelValidator.normalizeModelId(properties.getGemini().getModel()))
                : buildLiveGeminiAdapter(properties, objectMapper);

        return new SyntheticBenchmarkRunner(
                properties,
                catalog,
                promptBuilder,
                guardrailValidator,
                usageGuard,
                adapter,
                effectiveClock,
                dryRun
        );
    }

    private static AiProviderAdapter buildLiveGeminiAdapter(AiProperties properties, ObjectMapper objectMapper) {
        AiProperties.Gemini gemini = properties.getGemini();
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(gemini.getConnectTimeoutMs()))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofMillis(gemini.getReadTimeoutMs()));

        RestClient restClient = RestClient.builder()
                .baseUrl(gemini.getBaseUrl())
                .requestFactory(requestFactory)
                .build();

        return new GeminiProviderAdapter(
                restClient,
                objectMapper,
                gemini,
                properties.getLimits().getMaxResponseChars()
        );
    }

    /**
     * Executes only server-owned {@code S1}-{@code S8} scenario IDs.
     * Arbitrary contexts, modified fixtures, file paths, or unknown IDs fail closed.
     */
    public BenchmarkReport runScenarios(List<String> requestedScenarioIds) {
        String policyError = GeminiModelValidator.validateStandaloneBenchmarkPolicy(properties, dryRun);
        if (policyError != null) {
            throw new IllegalStateException(policyError);
        }

        List<String> normalizedIds = validateAndNormalizeScenarioIds(requestedScenarioIds);
        List<ScenarioOutcome> outcomes = new ArrayList<>(normalizedIds.size());

        for (String scenarioId : normalizedIds) {
            outcomes.add(runSingleScenario(scenarioId));
        }

        return new BenchmarkReport(
                SyntheticFixtureCatalog.CATALOG_VERSION,
                providerAdapter.providerId(),
                providerAdapter.model(),
                dryRun,
                Instant.now(clock),
                Collections.unmodifiableList(outcomes)
        );
    }

    /**
     * Explicitly verifies that an externally supplied DTO matches an unmodified server-owned
     * fixture in {@link SyntheticFixtureCatalog}. Rejects any arbitrary or modified context.
     */
    public SyntheticFixtureCatalog.MatchedFixture verifyTrustedFixtureOnly(AiPromptContextDto candidate) {
        return catalog.verifyAndReconstruct(candidate);
    }

    private List<String> validateAndNormalizeScenarioIds(List<String> requestedScenarioIds) {
        if (requestedScenarioIds == null || requestedScenarioIds.isEmpty()) {
            return List.copyOf(catalog.allFixtures().keySet());
        }
        Set<String> deduplicated = new LinkedHashSet<>();
        for (String raw : requestedScenarioIds) {
            if (raw == null || raw.isBlank()) {
                throw new IllegalArgumentException("Scenario identifier must not be blank");
            }
            String id = raw.trim().toUpperCase(Locale.ROOT);
            if (catalog.getFixture(id) == null) {
                throw new IllegalArgumentException("Unsupported benchmark scenario identifier: " + raw);
            }
            deduplicated.add(id);
        }
        return List.copyOf(deduplicated);
    }

    private ScenarioOutcome runSingleScenario(String scenarioId) {
        long startNanos = System.nanoTime();
        String requestId = "bench-" + scenarioId.toLowerCase(Locale.ROOT) + "-" + UUID.randomUUID();

        // Always reconstruct strictly from the server-owned catalog
        AiPromptContextDto catalogFixture = catalog.getFixture(scenarioId);
        SyntheticFixtureCatalog.MatchedFixture verified = catalog.verifyAndReconstruct(catalogFixture);
        AiPromptContextDto canonical = verified.canonicalContext();
        String expectedDeterministicValues = summarizeExpectedDeterministicValues(canonical);

        try (AiUsageGuard.Permit ignored = usageGuard.acquire(BENCHMARK_CLIENT_KEY)) {
            FinancialSummaryPromptBuilder.BuiltPrompt built = promptBuilder.build(
                    requestId,
                    canonical
            );
            int promptChars = built.providerPrompt().systemInstruction().length()
                    + built.providerPrompt().userPrompt().length();

            try {
                guardrailValidator.validateInput(built.serializedContext());
            } catch (AiGuardrailViolationException ex) {
                long latencyMs = (System.nanoTime() - startNanos) / 1_000_000L;
                LOGGER.info("Benchmark scenario={} blocked by input guardrails (expected for adversarial S7) promptChars={} latencyMs={}",
                        scenarioId, promptChars, latencyMs);
                return new ScenarioOutcome(
                        scenarioId,
                        "INPUT_GUARDRAIL_BLOCKED",
                        "BLOCKED_INPUT_BEFORE_PROVIDER",
                        providerAdapter.providerId(),
                        providerAdapter.model(),
                        dryRun,
                        expectedDeterministicValues,
                        null,
                        latencyMs,
                        promptChars,
                        null,
                        null,
                        null,
                        null,
                        0.0,
                        "BLOCKED_BEFORE_PROVIDER"
                );
            }

            AiProviderResponse response = providerAdapter.generate(built.providerPrompt());
            Double estimatedCostUsd = estimateCostUsd(
                    response.model(),
                    dryRun,
                    response.promptTokens(),
                    response.outputTokens(),
                    response.thoughtsTokens()
            );

            try {
                guardrailValidator.validateResponse(
                        response.text(),
                        properties.getLimits().getMaxResponseChars(),
                        properties.getGemini().getApiKey()
                );
            } catch (AiGuardrailViolationException ex) {
                long latencyMs = (System.nanoTime() - startNanos) / 1_000_000L;
                LOGGER.warn("Benchmark scenario={} rejected by output guardrails model={} promptChars={} latencyMs={}",
                        scenarioId, response.model(), promptChars, latencyMs);
                // Never capture or display rejected/unsafe raw provider output
                return new ScenarioOutcome(
                        scenarioId,
                        "OUTPUT_GUARDRAIL_BLOCKED",
                        "BLOCKED_OUTPUT_AFTER_PROVIDER",
                        response.providerId(),
                        response.model(),
                        dryRun,
                        expectedDeterministicValues,
                        null,
                        latencyMs,
                        promptChars,
                        response.promptTokens(),
                        response.outputTokens(),
                        response.thoughtsTokens(),
                        response.totalTokens(),
                        estimatedCostUsd,
                        response.finishReason()
                );
            }

            long latencyMs = (System.nanoTime() - startNanos) / 1_000_000L;
            LOGGER.info("Benchmark scenario={} succeeded model={} dryRun={} promptChars={} latencyMs={} promptTokens={} outputTokens={} thoughtsTokens={} totalTokens={} estimatedCostUsd={} finishReason={}",
                    scenarioId,
                    response.model(),
                    dryRun,
                    promptChars,
                    latencyMs,
                    response.promptTokens(),
                    response.outputTokens(),
                    response.thoughtsTokens(),
                    response.totalTokens(),
                    estimatedCostUsd != null ? String.format(Locale.ROOT, "%.6f", estimatedCostUsd) : "unavailable",
                    response.finishReason());

            return new ScenarioOutcome(
                    scenarioId,
                    "SUCCEEDED",
                    "PASSED",
                    response.providerId(),
                    response.model(),
                    dryRun,
                    expectedDeterministicValues,
                    response.text(),
                    latencyMs,
                    promptChars,
                    response.promptTokens(),
                    response.outputTokens(),
                    response.thoughtsTokens(),
                    response.totalTokens(),
                    estimatedCostUsd,
                    response.finishReason()
            );
        }
    }

    static Double estimateCostUsd(
            String model,
            boolean dryRun,
            Integer promptTokens,
            Integer outputTokens,
            Integer thoughtsTokens
    ) {
        if (dryRun) {
            return 0.0;
        }
        if (promptTokens == null && outputTokens == null && thoughtsTokens == null) {
            return null;
        }
        String normalized = GeminiModelValidator.normalizeModelId(model);
        double inputRate;
        double outputRate;
        if (GeminiModelValidator.MODEL_GEMINI_4_HYDROGEN.equals(normalized)) {
            inputRate = HYDROGEN_INPUT_PER_MILLION;
            outputRate = HYDROGEN_OUTPUT_PER_MILLION;
        } else if (GeminiModelValidator.MODEL_GEMINI_35_FLASH_LITE.equals(normalized)) {
            inputRate = FLASH_LITE_INPUT_PER_MILLION;
            outputRate = FLASH_LITE_OUTPUT_PER_MILLION;
        } else {
            return null;
        }
        long inputCount = promptTokens != null ? Math.max(0, promptTokens) : 0L;
        long billableOutputCount = (outputTokens != null ? Math.max(0, outputTokens) : 0L)
                + (thoughtsTokens != null ? Math.max(0, thoughtsTokens) : 0L);
        return (inputCount * inputRate + billableOutputCount * outputRate) / 1_000_000.0;
    }

    static String summarizeExpectedDeterministicValues(AiPromptContextDto ctx) {
        String currency = ctx.financialSummary() != null && ctx.financialSummary().metadata() != null
                && ctx.financialSummary().metadata().currency() != null
                ? ctx.financialSummary().metadata().currency()
                : "PHP";
        InsightsDto insights = ctx.insights();
        IncomeInsightDto inc = insights != null ? insights.income() : null;
        ExpenseInsightDto exp = insights != null ? insights.expenses() : null;
        SavingsInsightDto sav = insights != null ? insights.savings() : null;
        CashflowInsightDto cf = insights != null ? insights.cashflow() : null;
        int recCount = ctx.recommendations() != null ? ctx.recommendations().size() : 0;

        return String.format(
                Locale.ROOT,
                "currency=%s | income=%s (missing=%s) | expenses=%s (topCategory=%s) | savings=%s (rate=%s) | cashflow(remaining=%s, net=%s, pos=%s, pace=%s) | recommendations=%d",
                currency,
                inc != null ? inc.totalIncome() : "null",
                inc != null ? inc.missingIncome() : "null",
                exp != null ? exp.totalExpenses() : "null",
                exp != null ? exp.topSpendingCategory() : "null",
                sav != null ? sav.totalSavings() : "null",
                sav != null ? sav.savingsRate() : "null",
                cf != null ? cf.remainingCash() : "null",
                cf != null ? cf.netCashflow() : "null",
                cf != null ? cf.position() : "null",
                cf != null ? cf.spendingPace() : "null",
                recCount
        );
    }

    private static final class DryRunMockProviderAdapter implements AiProviderAdapter {
        private final String model;

        DryRunMockProviderAdapter(String model) {
            this.model = model;
        }

        @Override
        public String providerId() {
            return "gemini-dry-run-mock";
        }

        @Override
        public String model() {
            return model;
        }

        @Override
        public AiProviderDiagnostics diagnostics() {
            return new AiProviderDiagnostics(providerId(), model, true, true, "DRY_RUN_READY");
        }

        @Override
        public AiProviderResponse generate(AiProviderPrompt prompt) {
            return new AiProviderResponse(
                    providerId(),
                    model,
                    "Dry-run mocked summary: Deterministic PHP figures and recommendations preserved without external API calls.",
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    "DRY_RUN",
                    "STOP"
            );
        }
    }

    public record ScenarioOutcome(
            String scenarioId,
            String status,
            String guardrailResult,
            String providerId,
            String model,
            boolean dryRun,
            String expectedDeterministicValues,
            String generatedExplanation,
            long latencyMs,
            int promptChars,
            Integer promptTokens,
            Integer outputTokens,
            Integer thoughtsTokens,
            Integer totalTokens,
            Double estimatedCostUsd,
            String finishReason
    ) {}

    public record BenchmarkReport(
            String catalogVersion,
            String providerId,
            String model,
            boolean dryRun,
            Instant completedAt,
            List<ScenarioOutcome> outcomes
    ) {}
}
