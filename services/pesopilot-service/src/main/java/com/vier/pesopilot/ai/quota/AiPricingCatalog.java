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

    /** Fixed allowance for BOS/role/framing/schema tokens beyond raw prompt text. */
    public static final long INPUT_FRAMING_TOKENS = 512L;
    /** Fail-closed ceiling for any single request's input token bound. */
    public static final long MAX_INPUT_TOKEN_BOUND = 200_000L;
    /** Documented hard output ceiling (thinking + visible) for supported models. */
    public static final long MAX_SUPPORTED_OUTPUT_TOKENS = 65_536L;

    /**
     * Upper bound on billable input tokens for the COMPLETE request (system instruction + rendered
     * user prompt). Every Gemini token encodes at least one UTF-8 byte of text (byte-fallback
     * tokenization), so UTF-8 byte length is a hard upper bound on text tokens, unlike chars/3
     * which Unicode/CJK/emoji can exceed. A fixed framing allowance is added. Fails closed if the
     * bound cannot be established or exceeds {@link #MAX_INPUT_TOKEN_BOUND}.
     */
    public static long boundInputTokens(String systemInstruction, String userPrompt) {
        if (userPrompt == null || userPrompt.isEmpty()) {
            throw new AiExecutionUnavailableException("AI budget reservation could not be established");
        }
        long bytes = 0L;
        if (systemInstruction != null) {
            bytes += systemInstruction.getBytes(java.nio.charset.StandardCharsets.UTF_8).length;
        }
        bytes += userPrompt.getBytes(java.nio.charset.StandardCharsets.UTF_8).length;
        long bound = bytes + INPUT_FRAMING_TOKENS;
        if (bound > MAX_INPUT_TOKEN_BOUND) {
            throw new AiExecutionUnavailableException("AI request exceeds the safe budget reservation bound");
        }
        return bound;
    }

    /**
     * Conservative pre-call reservation in integer microdollars covering input, output AND thinking.
     * Official docs state maxOutputTokens is a hard cutoff that includes thought tokens, but the
     * reservation does not rely on that or on MINIMAL meaning zero thinking: thinking is reserved
     * independently at maxOutputTokens (double-counting by design). Fails closed on invalid bounds.
     */
    public long estimateConservativeReservationMicrodollars(
            String modelId,
            String thinkingLevel,
            long inputTokenBound,
            int maxOutputTokens) {
        ModelTariff tariff = requireTariff(modelId);
        if (inputTokenBound <= 0L || inputTokenBound > MAX_INPUT_TOKEN_BOUND
                || maxOutputTokens <= 0 || maxOutputTokens > MAX_SUPPORTED_OUTPUT_TOKENS) {
            throw new AiExecutionUnavailableException("AI budget reservation could not be established");
        }
        long outputTokens = maxOutputTokens;
        long thinkingTokens = maxOutputTokens;
        try {
            return Math.max(1L, calculateMicrodollars(tariff, inputTokenBound, outputTokens, thinkingTokens));
        } catch (ArithmeticException ex) {
            throw new AiExecutionUnavailableException("AI budget reservation could not be established");
        }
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
        if (promptTokens == null || outputTokens == null || thoughtsTokens == null
                || promptTokens < 0 || outputTokens < 0 || thoughtsTokens < 0) {
            return Math.max(1L, fallbackReservedMicrodollars);
        }
        long safeThoughts = thoughtsTokens;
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
