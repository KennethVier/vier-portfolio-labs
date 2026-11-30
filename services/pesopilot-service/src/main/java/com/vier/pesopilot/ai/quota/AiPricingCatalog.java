package com.vier.pesopilot.ai.quota;

import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.provider.GeminiModelValidator;

import java.util.Map;

/**
 * Integer microdollar pricing catalog for supported Gemini models.
 *
 * <p>All monetary arithmetic uses exact integer microdollars ({@code 1 USD = 1_000_000 microdollars})
 * with ceiling rounding so floating-point precision drift cannot undercount spend.
 * Fails closed ({@link AiExecutionUnavailableException}) if pricing is disabled or a model has no
 * configured tariff.
 */
public final class AiPricingCatalog {

    public static final long MICRODOLLARS_PER_USD = 1_000_000L;
    private static final long TOKENS_PER_MILLION = 1_000_000L;

    public record ModelTariff(
            long inputMicrodollarsPerMillion,
            long outputMicrodollarsPerMillion,
            long thinkingMicrodollarsPerMillion) {
    }

    /**
     * Official Gemini Standard paid-tier token pricing tariffs (verified Nov 30, 2026,
     * https://ai.google.dev/gemini-api/docs/pricing) in integer microdollars per 1M tokens:
     * - gemini-3.5-flash-lite: $0.30 / 1M input, $2.50 / 1M output (including thinking)
     * - gemini-4-hydrogen:     $2.00 / 1M input, $12.00 / 1M output (including thinking)
     */
    private static final Map<String, ModelTariff> TARIFFS = Map.of(
            GeminiModelValidator.MODEL_GEMINI_35_FLASH_LITE,
            new ModelTariff(300_000L, 2_500_000L, 2_500_000L),
            GeminiModelValidator.MODEL_GEMINI_4_HYDROGEN,
            new ModelTariff(2_000_000L, 12_000_000L, 12_000_000L));

    private final boolean pricingConfigured;

    public AiPricingCatalog(boolean pricingConfigured) {
        this.pricingConfigured = pricingConfigured;
    }

    public static boolean hasTariff(String modelId) {
        return TARIFFS.containsKey(GeminiModelValidator.normalizeModelId(modelId));
    }

    public ModelTariff requireTariff(String modelId) {
        if (!pricingConfigured) {
            throw new AiExecutionUnavailableException("AI pricing configuration is unavailable");
        }
        String normalized = GeminiModelValidator.normalizeModelId(modelId);
        ModelTariff tariff = TARIFFS.get(normalized);
        if (tariff == null) {
            throw new AiExecutionUnavailableException("AI pricing tariff is unavailable for configured model");
        }
        return tariff;
    }

    /**
     * Computes a conservative upper-bound pre-call budget reservation in integer microdollars.
     * Uses ceiling division (1 token per 3 characters + 256 framing buffer) plus configured
     * maxOutputTokens and conservative thinking token bound when thinkingLevel != MINIMAL.
     */
    public long estimateConservativeReservationMicrodollars(
            String modelId,
            String thinkingLevel,
            int promptChars,
            int maxOutputTokens) {
        ModelTariff tariff = requireTariff(modelId);

        long conservativeInputTokens = Math.max(1L, ((long) Math.max(0, promptChars) + 2L) / 3L) + 256L;
        long conservativeOutputTokens = Math.max(64L, maxOutputTokens);
        String normalizedThinking = GeminiModelValidator.normalizeThinkingLevel(thinkingLevel);
        long conservativeThinkingTokens = (normalizedThinking == null || "MINIMAL".equals(normalizedThinking))
                ? 0L
                : conservativeOutputTokens;

        long total = calculateMicrodollars(
                tariff,
                conservativeInputTokens,
                conservativeOutputTokens,
                conservativeThinkingTokens);
        return Math.max(1L, total);
    }

    /**
     * Computes actual post-call spend in integer microdollars from provider usageMetadata.
     * If token metadata is missing, returns the conservative reserved amount so potentially
     * billable usage is never under-accounted or silently zeroed.
     */
    public long calculateSettledMicrodollars(
            String modelId,
            Integer promptTokens,
            Integer outputTokens,
            Integer thoughtsTokens,
            long fallbackReservedMicrodollars) {
        ModelTariff tariff = requireTariff(modelId);
        if (promptTokens == null || outputTokens == null || promptTokens < 0 || outputTokens < 0) {
            return Math.max(1L, fallbackReservedMicrodollars);
        }
        long safeThoughts = (thoughtsTokens != null && thoughtsTokens > 0) ? thoughtsTokens : 0L;
        long actual = calculateMicrodollars(tariff, promptTokens, outputTokens, safeThoughts);
        return Math.max(1L, actual);
    }

    private static long calculateMicrodollars(
            ModelTariff tariff,
            long inputTokens,
            long outputTokens,
            long thoughtsTokens) {
        long inputCost = ceilMulDiv(inputTokens, tariff.inputMicrodollarsPerMillion(), TOKENS_PER_MILLION);
        long outputCost = ceilMulDiv(outputTokens, tariff.outputMicrodollarsPerMillion(), TOKENS_PER_MILLION);
        long thoughtsCost = ceilMulDiv(thoughtsTokens, tariff.thinkingMicrodollarsPerMillion(), TOKENS_PER_MILLION);
        return Math.addExact(Math.addExact(inputCost, outputCost), thoughtsCost);
    }

    private static long ceilMulDiv(long tokens, long ratePerMillion, long divisor) {
        if (tokens <= 0 || ratePerMillion <= 0) {
            return 0L;
        }
        long numerator = Math.multiplyExact(tokens, ratePerMillion);
        return (numerator + divisor - 1L) / divisor;
    }
}
