package com.vier.pesopilot.ai.provider;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.exception.AiGuardrailViolationException;
import com.vier.pesopilot.ai.exception.AiProviderException;
import com.vier.pesopilot.ai.exception.AiProviderTimeoutException;
import com.vier.pesopilot.ai.exception.AiRateLimitException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class GeminiProviderAdapter implements AiProviderAdapter {

    private static final Logger LOGGER = LoggerFactory.getLogger(GeminiProviderAdapter.class);
    private static final String API_KEY_HEADER = "x-goog-api-key";
    private static final String SUCCESS_FINISH_REASON = "STOP";
    private static final Set<String> SAFETY_BLOCK_FINISH_REASONS = Set.of(
            "SAFETY",
            "RECITATION",
            "BLOCKLIST",
            "PROHIBITED_CONTENT",
            "SPII",
            "IMAGE_SAFETY");

    private final RestClient restClient;
    private final ObjectMapper objectMapper;
    private final AiProperties.Gemini config;
    private final int maxResponseChars;

    public GeminiProviderAdapter(
            RestClient restClient,
            ObjectMapper objectMapper,
            AiProperties.Gemini config,
            int maxResponseChars) {
        this.restClient = restClient;
        this.objectMapper = objectMapper;
        this.config = config;
        this.maxResponseChars = maxResponseChars;
    }

    @Override
    public String providerId() {
        return AiApiConstants.PROVIDER_GEMINI;
    }

    @Override
    public String model() {
        return GeminiModelValidator.normalizeModelId(config.getModel());
    }

    @Override
    public AiProviderDiagnostics diagnostics() {
        String configError = GeminiModelValidator.validateConfiguration(config);
        boolean configured = configError == null;
        return new AiProviderDiagnostics(
                providerId(),
                model(),
                true,
                configured,
                configured ? "READY" : configError);
    }

    @Override
    public AiProviderResponse generate(AiProviderPrompt prompt) {
        String configError = GeminiModelValidator.validateConfiguration(config);
        if (configError != null) {
            LOGGER.warn("Gemini adapter configuration invalid: {}", configError);
            throw new AiExecutionUnavailableException("AI execution service is currently unavailable");
        }

        if (prompt == null || prompt.userPrompt() == null || prompt.userPrompt().isBlank()) {
            throw new AiProviderException("Prompt payload is empty");
        }

        String normalizedModel = model();
        Map<String, Object> requestBody = buildRequestBody(prompt);
        String endpointPath = "/v1beta/models/" + normalizedModel + ":generateContent";

        String rawResponse;
        try {
            rawResponse = restClient.post()
                    .uri(endpointPath)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .header(API_KEY_HEADER, config.getApiKey())
                    .body(requestBody)
                    .retrieve()
                    .body(String.class);
        } catch (RestClientResponseException ex) {
            throw mapHttpError(ex, prompt.requestId());
        } catch (ResourceAccessException ex) {
            throw mapNetworkError(ex, prompt.requestId());
        } catch (RuntimeException ex) {
            LOGGER.warn("Unexpected Gemini transport error for requestId={}", prompt.requestId());
            throw new AiExecutionUnavailableException("AI execution service is currently unavailable");
        }

        return parseResponse(rawResponse, prompt.requestId());
    }

    Map<String, Object> buildRequestBody(AiProviderPrompt prompt) {
        String normalizedModel = model();
        Map<String, Object> body = new LinkedHashMap<>();

        if (prompt.systemInstruction() != null && !prompt.systemInstruction().isBlank()) {
            body.put("systemInstruction", Map.of(
                    "parts", List.of(Map.of("text", prompt.systemInstruction()))));
        }

        body.put("contents", List.of(Map.of(
                "role", "user",
                "parts", List.of(Map.of("text", prompt.userPrompt())))));

        Map<String, Object> generationConfig = new LinkedHashMap<>();
        generationConfig.put("maxOutputTokens", config.getMaxOutputTokens());

        // Omit deprecated sampling parameters (temperature) on Gemini 3.5+/4 models per
        // official API docs
        if (config.getTemperature() != null
                && !GeminiModelValidator.shouldOmitTemperature(normalizedModel)) {
            generationConfig.put("temperature", config.getTemperature());
        }

        String normalizedThinkingLevel = GeminiModelValidator.normalizeThinkingLevel(config.getThinkingLevel());
        if (normalizedThinkingLevel != null) {
            generationConfig.put("thinkingConfig", Map.of(
                    "thinkingLevel", normalizedThinkingLevel));
        }
        body.put("generationConfig", generationConfig);

        return body;
    }

    private RuntimeException mapHttpError(RestClientResponseException ex, String requestId) {
        int statusCode = ex.getStatusCode().value();
        LOGGER.warn("Gemini HTTP error status={} model={} requestId={}", statusCode, model(), requestId);

        if (statusCode == 401 || statusCode == 403) {
            return new AiExecutionUnavailableException("AI execution service is currently unavailable");
        }
        if (statusCode == 404) {
            return new AiExecutionUnavailableException("Configured AI model is currently unavailable");
        }
        if (statusCode == 429) {
            return new AiRateLimitException("AI service rate limit or quota reached. Please try again later.");
        }
        if (statusCode == 400) {
            return new AiProviderException("AI provider rejected the request payload");
        }
        if (statusCode == 504) {
            return new AiProviderTimeoutException("AI explanation request timed out");
        }
        return new AiExecutionUnavailableException("AI execution service is currently unavailable");
    }

    private RuntimeException mapNetworkError(ResourceAccessException ex, String requestId) {
        if (isTimeoutCause(ex)) {
            LOGGER.warn("Gemini timeout model={} requestId={}", model(), requestId);
            return new AiProviderTimeoutException("AI explanation request timed out");
        }
        LOGGER.warn("Gemini network failure model={} requestId={}", model(), requestId);
        return new AiExecutionUnavailableException("AI execution service is currently unavailable");
    }

    private boolean isTimeoutCause(Throwable throwable) {
        Throwable cursor = throwable;
        while (cursor != null) {
            if (cursor instanceof HttpTimeoutException || cursor instanceof SocketTimeoutException) {
                return true;
            }
            String message = cursor.getMessage();
            if (message != null && message.toLowerCase(Locale.ROOT).contains("timed out")) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }

    private AiProviderResponse parseResponse(String rawResponse, String requestId) {
        if (rawResponse == null || rawResponse.isBlank()) {
            LOGGER.warn("Gemini returned empty response body requestId={}", requestId);
            throw new AiProviderException("AI provider returned an empty response");
        }

        int maxRawBytes = Math.max(maxResponseChars * 16, 65536);
        if (rawResponse.length() > maxRawBytes) {
            LOGGER.warn("Gemini raw response exceeded safe payload bound requestId={}", requestId);
            throw new AiProviderException("AI provider response exceeded maximum allowed size");
        }

        JsonNode root;
        try {
            root = objectMapper.readTree(rawResponse);
        } catch (JacksonException ex) {
            LOGGER.warn("Gemini returned malformed JSON requestId={}", requestId);
            throw new AiProviderException("AI provider returned a malformed response");
        }

        JsonNode promptFeedback = root.path("promptFeedback");
        String blockReason = promptFeedback.path("blockReason").asString("").trim();
        if (!blockReason.isEmpty() && !"BLOCK_REASON_UNSPECIFIED".equalsIgnoreCase(blockReason)) {
            LOGGER.warn("Gemini blocked prompt blockReason={} requestId={}", blockReason, requestId);
            throw new AiGuardrailViolationException("AI response was blocked by provider safety filters");
        }

        JsonNode candidates = root.path("candidates");
        if (!candidates.isArray() || candidates.isEmpty()) {
            LOGGER.warn("Gemini returned no candidates requestId={}", requestId);
            throw new AiProviderException("AI provider returned no explanation candidates");
        }

        JsonNode firstCandidate = candidates.get(0);
        String finishReason = firstCandidate.path("finishReason").asString("").trim().toUpperCase(Locale.ROOT);
        if (SAFETY_BLOCK_FINISH_REASONS.contains(finishReason)) {
            LOGGER.warn("Gemini candidate blocked finishReason={} requestId={}", finishReason, requestId);
            throw new AiGuardrailViolationException("AI response was blocked by provider safety filters");
        }
        if ("MAX_TOKENS".equals(finishReason)) {
            LOGGER.warn("Gemini response truncated at MAX_TOKENS requestId={}", requestId);
            throw new AiProviderException("AI explanation was truncated before completion");
        }
        if (!SUCCESS_FINISH_REASON.equals(finishReason)) {
            LOGGER.warn("Gemini candidate returned unsupported finishReason={} requestId={}",
                    finishReason.isEmpty() ? "MISSING" : finishReason, requestId);
            throw new AiProviderException("AI provider returned an incomplete response");
        }

        JsonNode parts = firstCandidate.path("content").path("parts");
        if (!parts.isArray() || parts.isEmpty()) {
            LOGGER.warn("Gemini candidate contained no parts finishReason={} requestId={}", finishReason, requestId);
            throw new AiProviderException("AI provider returned an incomplete response");
        }

        StringBuilder extracted = new StringBuilder();
        for (JsonNode part : parts) {
            if (part.path("thought").asBoolean(false)) {
                continue;
            }
            String text = part.path("text").asString("");
            if (!text.isBlank()) {
                if (!extracted.isEmpty()) {
                    extracted.append("\n\n");
                }
                extracted.append(text.trim());
            }
        }

        String finalText = extracted.toString().trim();
        if (finalText.isEmpty()) {
            LOGGER.warn("Gemini candidate produced empty non-thought text finishReason={} requestId={}",
                    finishReason, requestId);
            throw new AiProviderException("AI provider returned an incomplete response");
        }

        JsonNode usage = root.path("usageMetadata");
        Integer promptTokens = extractOptionalInteger(usage, "promptTokenCount");
        Integer outputTokens = extractOptionalInteger(usage, "candidatesTokenCount");
        Integer thoughtsTokens = extractOptionalInteger(usage, "thoughtsTokenCount");
        Integer totalTokens = extractOptionalInteger(usage, "totalTokenCount");
        Integer cachedContentTokens = extractOptionalInteger(usage, "cachedContentTokenCount");
        Integer toolUsePromptTokens = extractOptionalInteger(usage, "toolUsePromptTokenCount");
        String serviceTier = extractOptionalString(usage, "serviceTier");

        return new AiProviderResponse(
                providerId(),
                model(),
                finalText,
                promptTokens,
                outputTokens,
                thoughtsTokens,
                totalTokens,
                cachedContentTokens,
                toolUsePromptTokens,
                serviceTier,
                finishReason);
    }

    private Integer extractOptionalInteger(JsonNode node, String field) {
        if (node == null || !node.has(field) || node.get(field).isNull() || !node.get(field).isNumber()) {
            return null;
        }
        return node.get(field).asInt();
    }

    private String extractOptionalString(JsonNode node, String field) {
        if (node == null || !node.has(field) || node.get(field).isNull()) {
            return null;
        }
        String value = node.get(field).asString("").trim();
        return value.isEmpty() ? null : value;
    }
}
