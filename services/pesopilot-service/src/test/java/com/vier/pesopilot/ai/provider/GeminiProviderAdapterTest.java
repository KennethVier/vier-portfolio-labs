package com.vier.pesopilot.ai.provider;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.exception.AiGuardrailViolationException;
import com.vier.pesopilot.ai.exception.AiProviderException;
import com.vier.pesopilot.ai.exception.AiProviderTimeoutException;
import com.vier.pesopilot.ai.exception.AiRateLimitException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.net.SocketTimeoutException;
import java.util.Locale;
import java.util.Map;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class GeminiProviderAdapterTest {

        private ObjectMapper objectMapper;
        private AiProperties.Gemini config;
        private MockRestServiceServer mockServer;
        private GeminiProviderAdapter adapter;

        @BeforeEach
        void setUp() {
                objectMapper = new ObjectMapper();
                config = new AiProperties.Gemini();
                config.setApiKey("test-gemini-secret-key-12345");
                config.setModel("gemini-4-hydrogen");
                config.setBaseUrl("https://generativelanguage.googleapis.com");
                config.setAllowInsecureLoopbackBaseUrl(false);
                config.setConnectTimeoutMs(5000);
                config.setReadTimeoutMs(20000);
                config.setMaxOutputTokens(2048);
                config.setThinkingLevel("LOW");
                config.setTemperature(null);

                RestClient.Builder builder = RestClient.builder().baseUrl(config.getBaseUrl());
                mockServer = MockRestServiceServer.bindTo(builder).build();
                adapter = new GeminiProviderAdapter(builder.build(), objectMapper, config, 5000);
        }

        @Test
        void validatorEnforcesModelAwareThinkingLevelsAndStrictHostValidation() {
                // Hydrogen supports LOW, MEDIUM, HIGH, XHIGH and rejects MINIMAL (D-1)
                config.setModel("gemini-4-hydrogen");
                for (String level : new String[] { "LOW", "MEDIUM", "HIGH", "XHIGH", "low", "" }) {
                        config.setThinkingLevel(level);
                        assertNull(GeminiModelValidator.validateConfiguration(config),
                                        "Expected valid for Hydrogen level=" + level);
                }
                config.setThinkingLevel("MINIMAL");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setThinkingLevel("minimal");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));

                // Flash-Lite supports MINIMAL, LOW, MEDIUM, HIGH and rejects XHIGH (D-1)
                config.setModel("gemini-3.5-flash-lite");
                for (String level : new String[] { "MINIMAL", "LOW", "MEDIUM", "HIGH", "minimal", "" }) {
                        config.setThinkingLevel(level);
                        assertNull(GeminiModelValidator.validateConfiguration(config),
                                        "Expected valid for Flash-Lite level=" + level);
                }
                config.setThinkingLevel("XHIGH");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));

                // Unknown / malformed model IDs rejected
                config.setThinkingLevel("LOW");
                config.setModel("../etc/passwd");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setModel("gpt-4o");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setModel("gemini-2.5-flash");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));

                // Missing API key rejected
                config.setModel("gemini-4-hydrogen");
                config.setApiKey("");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setApiKey("valid-key");

                // Non-finite or out-of-range temperature rejected (D-3)
                config.setTemperature(Double.NaN);
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setTemperature(Double.POSITIVE_INFINITY);
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setTemperature(-0.1);
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setTemperature(2.5);
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setTemperature(null);

                // Strict official Google host validation (D-3)
                config.setBaseUrl("https://evil.example.com");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setBaseUrl("http://evil.example.com");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setBaseUrl("https://user:pass@generativelanguage.googleapis.com");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
                config.setBaseUrl("https://generativelanguage.googleapis.com?foo=bar");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));

                // Loopback HTTP is rejected by default unless explicit test flag is enabled
                // (D-3)
                config.setBaseUrl("http://127.0.0.1:18080");
                config.setAllowInsecureLoopbackBaseUrl(false);
                assertNotNull(GeminiModelValidator.validateConfiguration(config));

                config.setAllowInsecureLoopbackBaseUrl(true);
                assertNull(GeminiModelValidator.validateConfiguration(config));

                // Even with loopback flag enabled, non-loopback HTTP remains rejected
                config.setBaseUrl("http://192.168.1.10:18080");
                assertNotNull(GeminiModelValidator.validateConfiguration(config));
        }

        @Test
        void normalizesThinkingLevelAndModelUsingLocaleRoot() {
                Locale previous = Locale.getDefault();
                try {
                        Locale.setDefault(Locale.forLanguageTag("tr-TR"));
                        assertEquals("MINIMAL", GeminiModelValidator.normalizeThinkingLevel("minimal"));
                        assertEquals("HIGH", GeminiModelValidator.normalizeThinkingLevel("high"));
                        assertEquals("XHIGH", GeminiModelValidator.normalizeThinkingLevel("xhigh"));
                        assertEquals("gemini-3.5-flash-lite",
                                        GeminiModelValidator.normalizeModelId("GEMINI-3.5-FLASH-LITE"));
                        assertTrue(GeminiModelValidator.isSupportedThinkingLevel("GEMINI-3.5-FLASH-LITE", "minimal"));
                } finally {
                        Locale.setDefault(previous);
                }
        }

        @Test
        void generateSendsUppercaseThinkingLevelOmitsTemperatureAndParsesFullUsageMetadata() {
                config.setTemperature(0.2); // Should be omitted for Gemini 3.5+/4 models (D-3)
                config.setThinkingLevel("low");

                String geminiResponse = """
                                {
                                  "candidates": [
                                    {
                                      "content": {
                                        "role": "model",
                                        "parts": [
                                          { "text": "Internal reasoning steps...", "thought": true },
                                          { "text": "Your remaining cash is P12,500 with a 25% savings rate." }
                                        ]
                                      },
                                      "finishReason": "STOP"
                                    }
                                  ],
                                  "usageMetadata": {
                                    "promptTokenCount": 420,
                                    "candidatesTokenCount": 65,
                                    "thoughtsTokenCount": 180,
                                    "totalTokenCount": 665,
                                    "cachedContentTokenCount": 50,
                                    "toolUsePromptTokenCount": 0,
                                    "serviceTier": "STANDARD"
                                  }
                                }
                                """;

                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andExpect(method(HttpMethod.POST))
                                .andExpect(header("x-goog-api-key", "test-gemini-secret-key-12345"))
                                .andExpect(content().string(containsString("systemInstruction")))
                                .andExpect(content().string(containsString("\"maxOutputTokens\":2048")))
                                .andExpect(content().string(containsString("\"thinkingLevel\":\"LOW\"")))
                                .andExpect(content().string(not(containsString("\"temperature\""))))
                                .andExpect(content().string(not(containsString("googleSearch"))))
                                .andRespond(withSuccess(geminiResponse, MediaType.APPLICATION_JSON));

                AiProviderResponse result = adapter.generate(new AiProviderPrompt(
                                "req-1",
                                "System safety rules",
                                "Explain financial context"));

                mockServer.verify();
                assertEquals("gemini", result.providerId());
                assertEquals("gemini-4-hydrogen", result.model());
                assertEquals("Your remaining cash is P12,500 with a 25% savings rate.", result.text());
                assertEquals(420, result.promptTokens());
                assertEquals(65, result.outputTokens());
                assertEquals(180, result.thoughtsTokens());
                assertEquals(665, result.totalTokens());
                assertEquals(50, result.cachedContentTokens());
                assertEquals(0, result.toolUsePromptTokens());
                assertEquals("STANDARD", result.serviceTier());
                assertEquals("STOP", result.finishReason());
        }

        @Test
        void preservesNullUsageMetadataWhenAbsentInsteadOfCoercingToZero() {
                String geminiResponse = """
                                {
                                  "candidates": [
                                    {
                                      "content": {
                                        "role": "model",
                                        "parts": [
                                          { "text": "Your remaining cash is P12,500." }
                                        ]
                                      },
                                      "finishReason": "STOP"
                                    }
                                  ]
                                }
                                """;

                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withSuccess(geminiResponse, MediaType.APPLICATION_JSON));

                AiProviderResponse result = adapter.generate(new AiProviderPrompt("req-null-usage", "sys", "usr"));
                assertNull(result.promptTokens());
                assertNull(result.outputTokens());
                assertNull(result.thoughtsTokens());
                assertNull(result.totalTokens());
                assertNull(result.cachedContentTokens());
                assertNull(result.toolUsePromptTokens());
                assertNull(result.serviceTier());
        }

        @Test
        void buildRequestBodyOmitsThinkingConfigWhenBlankAndOmitsDeprecatedTemperature() {
                config.setThinkingLevel("");
                config.setTemperature(0.3);
                Map<String, Object> noThinkingBody = adapter.buildRequestBody(
                                new AiProviderPrompt("req-1", "sys", "usr"));
                @SuppressWarnings("unchecked")
                Map<String, Object> noThinkingGenCfg = (Map<String, Object>) noThinkingBody.get("generationConfig");
                assertFalse(noThinkingGenCfg.containsKey("thinkingConfig"));
                assertFalse(noThinkingGenCfg.containsKey("temperature"));

                config.setThinkingLevel("medium");
                Map<String, Object> thinkingBody = adapter.buildRequestBody(
                                new AiProviderPrompt("req-2", "sys", "usr"));
                @SuppressWarnings("unchecked")
                Map<String, Object> thinkingGenCfg = (Map<String, Object>) thinkingBody.get("generationConfig");
                assertTrue(thinkingGenCfg.containsKey("thinkingConfig"));
                @SuppressWarnings("unchecked")
                Map<String, Object> thinkingConfig = (Map<String, Object>) thinkingGenCfg.get("thinkingConfig");
                assertEquals("MEDIUM", thinkingConfig.get("thinkingLevel"));
        }

        @Test
        void rejectsMaxTokensTruncationAndUnsupportedFinishReasonsEvenWithPartialText() {
                String truncatedResponse = """
                                {
                                  "candidates": [
                                    {
                                      "content": {
                                        "parts": [
                                          { "text": "Your savings rate is 25% and your expenses are..." }
                                        ]
                                      },
                                      "finishReason": "MAX_TOKENS"
                                    }
                                  ],
                                  "usageMetadata": { "promptTokenCount": 300, "candidatesTokenCount": 512, "thoughtsTokenCount": 1536 }
                                }
                                """;
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withSuccess(truncatedResponse, MediaType.APPLICATION_JSON));

                AiProviderException truncatedEx = assertThrows(AiProviderException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-trunc", "sys", "usr")));
                assertTrue(truncatedEx.getMessage().toLowerCase(Locale.ROOT).contains("truncated"));

                mockServer.reset();
                String missingFinishReason = """
                                {
                                  "candidates": [
                                    {
                                      "content": {
                                        "parts": [ { "text": "Partial text without finish reason." } ]
                                      }
                                    }
                                  ]
                                }
                                """;
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withSuccess(missingFinishReason, MediaType.APPLICATION_JSON));

                assertThrows(AiProviderException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-no-finish", "sys", "usr")));

                mockServer.reset();
                String otherFinishReason = """
                                {
                                  "candidates": [
                                    {
                                      "content": {
                                        "parts": [ { "text": "Partial text." } ]
                                      },
                                      "finishReason": "OTHER"
                                    }
                                  ]
                                }
                                """;
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withSuccess(otherFinishReason, MediaType.APPLICATION_JSON));

                assertThrows(AiProviderException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-other-finish", "sys", "usr")));
        }

        @Test
        void mapsSafetyBlockedPromptAndCandidateToGuardrailViolation() {
                String blockedPrompt = """
                                {
                                  "promptFeedback": { "blockReason": "SAFETY" }
                                }
                                """;
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withSuccess(blockedPrompt, MediaType.APPLICATION_JSON));

                assertThrows(AiGuardrailViolationException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-2", "sys", "usr")));

                mockServer.reset();
                String blockedCandidate = """
                                {
                                  "candidates": [
                                    { "finishReason": "PROHIBITED_CONTENT" }
                                  ]
                                }
                                """;
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withSuccess(blockedCandidate, MediaType.APPLICATION_JSON));

                assertThrows(AiGuardrailViolationException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-3", "sys", "usr")));
        }

        @Test
        void mapsMalformedAndThoughtOnlyResponsesToProviderException() {
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withSuccess("{malformed-json", MediaType.APPLICATION_JSON));

                assertThrows(AiProviderException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-4", "sys", "usr")));

                mockServer.reset();
                String thoughtOnly = """
                                {
                                  "candidates": [
                                    {
                                      "content": { "parts": [ { "text": "Only internal thought", "thought": true } ] },
                                      "finishReason": "STOP"
                                    }
                                  ]
                                }
                                """;
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withSuccess(thoughtOnly, MediaType.APPLICATION_JSON));

                assertThrows(AiProviderException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-5", "sys", "usr")));
        }

        @Test
        void mapsHttp401_404_429_500WithoutLeakingSecrets() {
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withStatus(HttpStatus.UNAUTHORIZED)
                                                .body("Invalid key test-gemini-secret-key-12345")
                                                .contentType(MediaType.APPLICATION_JSON));

                AiExecutionUnavailableException authEx = assertThrows(AiExecutionUnavailableException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-6", "sys", "usr")));
                assertFalse(authEx.getMessage().contains("test-gemini-secret-key-12345"));

                mockServer.reset();
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withStatus(HttpStatus.NOT_FOUND).contentType(MediaType.APPLICATION_JSON));
                AiExecutionUnavailableException notFoundEx = assertThrows(AiExecutionUnavailableException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-7", "sys", "usr")));
                assertTrue(notFoundEx.getMessage().contains("model"));

                mockServer.reset();
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS).headers(new HttpHeaders()));
                assertThrows(AiRateLimitException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-8", "sys", "usr")));

                mockServer.reset();
                mockServer.expect(requestTo(
                                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"))
                                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR));
                assertThrows(AiExecutionUnavailableException.class,
                                () -> adapter.generate(new AiProviderPrompt("req-9", "sys", "usr")));
        }

        @Test
        void mapsTimeoutToProviderTimeoutException() {
                RestClient timeoutClient = RestClient.builder()
                                .baseUrl(config.getBaseUrl())
                                .requestInterceptor((request, body, execution) -> {
                                        throw new ResourceAccessException("I/O timeout",
                                                        new SocketTimeoutException("Read timed out"));
                                })
                                .build();

                GeminiProviderAdapter timeoutAdapter = new GeminiProviderAdapter(timeoutClient, objectMapper, config,
                                5000);
                assertThrows(AiProviderTimeoutException.class,
                                () -> timeoutAdapter.generate(new AiProviderPrompt("req-10", "sys", "usr")));
        }
}
