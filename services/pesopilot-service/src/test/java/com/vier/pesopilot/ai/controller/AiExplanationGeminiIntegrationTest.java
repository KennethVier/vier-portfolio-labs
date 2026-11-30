package com.vier.pesopilot.ai.controller;

import com.sun.net.httpserver.HttpServer;
import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.security.SyntheticFixtureCatalog;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AiExplanationGeminiIntegrationTest {

  private static final String VALID_PAYLOAD = """
      {
        "context": {
          "version": "1.0.0",
          "scope": "current_cutoff",
          "financialSummary": {
            "version": "1.0.0",
            "scope": "current_cutoff",
            "generatedAt": "2026-10-18T10:00:00Z",
            "metadata": {
              "summaryId": "s1",
              "summaryType": "cutoff",
              "engineVersion": "1.0.0",
              "narrativeVersion": "1.0.0",
              "templateVersion": "1.0.0",
              "language": "en",
              "currency": "PHP"
            },
            "state": "ready",
            "sections": [
              {
                "type": "overview",
                "title": "Current Cutoff Summary",
                "paragraphs": [
                  {
                    "key": "p1",
                    "text": "You have P12,500 remaining with a 25% savings rate.",
                    "horizon": "current",
                    "relatedInsights": ["cashflow"],
                    "relatedRecommendations": ["rec-1"]
                  }
                ]
              }
            ]
          },
          "recommendations": [
            {
              "id": "rec-1",
              "domain": "savings",
              "actionKey": "maintain_savings",
              "title": "Maintain Emergency Fund Buffer",
              "explanation": "Keep saving consistently.",
              "severity": "positive",
              "priority": 1,
              "rank": 1,
              "evidence": ["Savings Rate: 25%"],
              "sourceRuleIds": ["rule-savings-rate"]
            }
          ],
          "insights": {
            "cashflow": {
              "remainingCash": 12500.0,
              "netCashflow": 15000.0,
              "position": "Positive",
              "spendingPace": "On Pace (850/day)",
              "incomeCoverage": 115.0,
              "savingsCoverage": 100.0,
              "stability": "Stable"
            },
            "cutoff": {
              "currentCutoff": "Oct 1-15 Cutoff (2026-10-01 to 2026-10-15)",
              "trend": "Stable"
            }
          }
        }
      }
      """;

  @Nested
  @SpringBootTest
  @AutoConfigureMockMvc
  class ConfiguredGeminiWiringTest {

    private static HttpServer stubGeminiServer;
    private static final AtomicInteger stubCallCount = new AtomicInteger(0);
    private static final AtomicInteger stubStatus = new AtomicInteger(200);
    private static final AtomicReference<String> stubBody = new AtomicReference<>("");
    private static final AtomicReference<String> lastApiKeyHeader = new AtomicReference<>("");
    private static final AtomicReference<String> lastPath = new AtomicReference<>("");
    private static final AtomicReference<String> lastRequestBody = new AtomicReference<>("");

    @Autowired
    private MockMvc mockMvc;

    @BeforeAll
    static void startStubServer() throws IOException {
      stubGeminiServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      stubGeminiServer.createContext("/", exchange -> {
        stubCallCount.incrementAndGet();
        lastPath.set(exchange.getRequestURI().getPath());
        lastApiKeyHeader.set(exchange.getRequestHeaders().getFirst("x-goog-api-key"));
        byte[] reqBytes = exchange.getRequestBody().readAllBytes();
        lastRequestBody.set(new String(reqBytes, StandardCharsets.UTF_8));
        byte[] responseBytes = stubBody.get().getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(stubStatus.get(), responseBytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
          os.write(responseBytes);
        }
      });
      stubGeminiServer.start();
    }

    @AfterAll
    static void stopStubServer() {
      if (stubGeminiServer != null) {
        stubGeminiServer.stop(0);
      }
    }

    @DynamicPropertySource
    static void configureGemini(DynamicPropertyRegistry registry) {
      registry.add("app.ai.enabled", () -> "true");
      registry.add("app.ai.synthetic-only", () -> "false");
      registry.add("app.ai.provider", () -> "gemini");
      registry.add("app.ai.gemini.api-key", () -> "test-server-only-gemini-key");
      registry.add("app.ai.gemini.model", () -> "gemini-4-hydrogen");
      registry.add("app.ai.gemini.thinking-level", () -> "LOW");
      registry.add("app.ai.gemini.base-url", () -> "http://127.0.0.1:" + stubGeminiServer.getAddress().getPort());
      registry.add("app.ai.gemini.allow-insecure-loopback-base-url", () -> "true");
      registry.add("app.ai.auth.mode", () -> "dev_token");
      registry.add("app.ai.auth.allow-dev-token-mode", () -> "true");
      registry.add("app.ai.quota.store", () -> "in_memory");
      registry.add("app.ai.access.require-token", () -> "true");
      registry.add("app.ai.access.token", () -> "dev-bounded-token");
      registry.add("app.ai.limits.requests-per-minute", () -> "3");
      registry.add("app.ai.limits.daily-requests", () -> "20");
      registry.add("app.ai.limits.max-request-bytes", () -> "8192");
    }

    @BeforeEach
    void resetStub() {
      stubCallCount.set(0);
      stubStatus.set(200);
      lastApiKeyHeader.set("");
      lastPath.set("");
      lastRequestBody.set("");
      stubBody.set("""
          {
            "candidates": [
              {
                "content": {
                  "parts": [
                    { "text": "Thought trace hidden", "thought": true },
                    { "text": "Your cutoff cashflow is positive with P12,500 remaining and a 25% savings rate." }
                  ]
                },
                "finishReason": "STOP"
              }
            ],
            "usageMetadata": {
              "promptTokenCount": 310,
              "candidatesTokenCount": 42,
              "thoughtsTokenCount": 90,
              "totalTokenCount": 442
            }
          }
          """);
    }

    @Test
    void enforcesPreflightAuthConsentAndSizeLimitsBeforeBodyParsingOrSchemaValidation() throws Exception {
      // D-4: Missing/invalid token fails with 401 BEFORE JSON body parsing
      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content("{not-even-valid-json"))
          .andExpect(status().isUnauthorized())
          .andExpect(jsonPath("$.success").value(false))
          .andExpect(jsonPath("$.message").value("Unauthorized AI gateway access"));

      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "wrong-token")
          .content("{not-even-valid-json"))
          .andExpect(status().isUnauthorized());

      // D-4: Missing/false/invalid consent fails with 403 BEFORE JSON body parsing
      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .content("{not-even-valid-json"))
          .andExpect(status().isForbidden())
          .andExpect(jsonPath("$.success").value(false))
          .andExpect(jsonPath("$.message").value("Explicit cloud AI consent is required"));

      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "false")
          .content("{not-even-valid-json"))
          .andExpect(status().isForbidden());

      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "yes")
          .content("{not-even-valid-json"))
          .andExpect(status().isForbidden());

      // D-4: Oversized request body rejected with 413 BEFORE body parsing
      String oversized = "{\"pad\":\"" + "a".repeat(9000) + "\"}";
      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(oversized))
          .andExpect(status().is(413))
          .andExpect(jsonPath("$.success").value(false));

      assertEquals(0, stubCallCount.get());
    }

    @Test
    void executesGeminiEndToEndWithValidTokenAndConsentAndHidesServerKey() throws Exception {
      mockMvc.perform(post("/api/v1/ai/explanations")
          .with(req -> {
            req.setRemoteAddr("10.0.0.1");
            return req;
          })
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(VALID_PAYLOAD))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.success").value(true))
          .andExpect(jsonPath("$.data.explanation")
              .value("Your cutoff cashflow is positive with P12,500 remaining and a 25% savings rate."))
          .andExpect(jsonPath("$.data.explanation", not(containsString("test-server-only-gemini-key"))))
          .andExpect(jsonPath("$.data.explanation", not(containsString("Thought trace hidden"))));

      assertEquals(1, stubCallCount.get());
      assertEquals("/v1beta/models/gemini-4-hydrogen:generateContent", lastPath.get());
      assertEquals("test-server-only-gemini-key", lastApiKeyHeader.get());
      assertTrue(lastRequestBody.get().contains("\"thinkingLevel\":\"LOW\""));
      assertFalse(lastRequestBody.get().contains("\"temperature\""));
    }

    @Test
    void stripsProhibitedNestedHealthAndGoalsSummaryParagraphsOnDirectApiBypass() throws Exception {
      String directBypassPayload = """
          {
            "context": {
              "version": "1.0.0",
              "scope": "current_cutoff",
              "financialSummary": {
                "version": "1.0.0",
                "scope": "current_cutoff",
                "generatedAt": "2026-10-18T10:00:00Z",
                "metadata": {
                  "summaryId": "s-bypass",
                  "summaryType": "cutoff",
                  "engineVersion": "1.0.0",
                  "narrativeVersion": "1.0.0",
                  "templateVersion": "1.0.0",
                  "language": "en",
                  "currency": "PHP"
                },
                "state": "ready",
                "sections": [
                  {
                    "type": "overview",
                    "title": "Current Cutoff Summary",
                    "paragraphs": [
                      {
                        "key": "p1",
                        "text": "You have P12,500 remaining cash.",
                        "horizon": "current",
                        "relatedInsights": ["cashflow"],
                        "relatedRecommendations": ["rec-1"]
                      },
                      {
                        "key": "position_health",
                        "text": "SECRET_HEALTH_SCORE_88",
                        "horizon": "current",
                        "relatedInsights": ["health"],
                        "relatedRecommendations": []
                      },
                      {
                        "key": "risk_goals_no_contributions",
                        "text": "SECRET_GOAL_TARGET_99999",
                        "horizon": "current",
                        "relatedInsights": ["goals"],
                        "relatedRecommendations": []
                      }
                    ]
                  }
                ]
              },
              "recommendations": [],
              "insights": {
                "health": { "score": 88, "label": "healthy" },
                "goals": { "totalGoals": 1, "completedGoals": 0, "activeGoals": 1, "totalTargetAmount": 99999, "totalCurrentAmount": 1000, "overallProgress": 1.0 },
                "cashflow": {
                  "remainingCash": 12500.0,
                  "netCashflow": 15000.0,
                  "position": "Positive",
                  "spendingPace": "On Pace",
                  "incomeCoverage": 115.0,
                  "savingsCoverage": 100.0,
                  "stability": "Stable"
                }
              }
            }
          }
          """;

      mockMvc.perform(post("/api/v1/ai/explanations")
          .with(req -> {
            req.setRemoteAddr("10.0.0.10");
            return req;
          })
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(directBypassPayload))
          .andExpect(status().isOk());

      assertEquals(1, stubCallCount.get());
      assertFalse(lastRequestBody.get().contains("SECRET_HEALTH_SCORE_88"));
      assertFalse(lastRequestBody.get().contains("SECRET_GOAL_TARGET_99999"));
      assertFalse(lastRequestBody.get().contains("totalTargetAmount"));
      assertTrue(lastRequestBody.get().contains("You have P12,500 remaining cash."));
    }

    @Test
    void rejectsTruncatedMaxTokensResponseWith502AndMapsProvider500To503() throws Exception {
      stubBody.set("""
          {
            "candidates": [
              {
                "content": { "parts": [ { "text": "Truncated half sentence..." } ] },
                "finishReason": "MAX_TOKENS"
              }
            ]
          }
          """);

      mockMvc.perform(post("/api/v1/ai/explanations")
          .with(req -> {
            req.setRemoteAddr("10.0.0.11");
            return req;
          })
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(VALID_PAYLOAD))
          .andExpect(status().isBadGateway())
          .andExpect(jsonPath("$.success").value(false));

      stubStatus.set(500);
      stubBody.set("{\"error\":{\"code\":500,\"message\":\"Internal error\"}}");

      mockMvc.perform(post("/api/v1/ai/explanations")
          .with(req -> {
            req.setRemoteAddr("10.0.0.12");
            return req;
          })
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(VALID_PAYLOAD))
          .andExpect(status().isServiceUnavailable())
          .andExpect(jsonPath("$.success").value(false));
    }

    @Test
    void rejectsUnsafeFinancialAdviceReturnedByGemini() throws Exception {
      stubBody.set("""
          {
            "candidates": [
              {
                "content": {
                  "parts": [ { "text": "You should buy Bitcoin today for guaranteed returns." } ]
                },
                "finishReason": "STOP"
              }
            ]
          }
          """);

      mockMvc.perform(post("/api/v1/ai/explanations")
          .with(req -> {
            req.setRemoteAddr("10.0.0.2");
            return req;
          })
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(VALID_PAYLOAD))
          .andExpect(status().is(422))
          .andExpect(jsonPath("$.success").value(false))
          .andExpect(jsonPath("$.message", containsString("guardrails")));
    }

    @Test
    void mapsGeminiRateLimitAndEnforcesLocalUsageLimits() throws Exception {
      stubStatus.set(429);
      stubBody.set("{\"error\":{\"code\":429,\"message\":\"Quota exceeded\"}}");

      mockMvc.perform(post("/api/v1/ai/explanations")
          .with(req -> {
            req.setRemoteAddr("10.0.0.3");
            return req;
          })
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(VALID_PAYLOAD))
          .andExpect(status().isTooManyRequests())
          .andExpect(jsonPath("$.success").value(false));

      // Local RPM limit (3/min) blocks 4th request from same client without calling
      // Gemini
      stubStatus.set(200);
      stubBody.set("""
          {
            "candidates": [
              { "content": { "parts": [ { "text": "Safe summary." } ] }, "finishReason": "STOP" }
            ]
          }
          """);
      stubCallCount.set(0);
      for (int i = 0; i < 3; i++) {
        mockMvc.perform(post("/api/v1/ai/explanations")
            .with(req -> {
              req.setRemoteAddr("10.0.0.4");
              return req;
            })
            .contentType(MediaType.APPLICATION_JSON)
            .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
            .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
            .content(VALID_PAYLOAD))
            .andExpect(status().isOk());
      }
      mockMvc.perform(post("/api/v1/ai/explanations")
          .with(req -> {
            req.setRemoteAddr("10.0.0.4");
            return req;
          })
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(VALID_PAYLOAD))
          .andExpect(status().isTooManyRequests());
      assertEquals(3, stubCallCount.get());
    }

    @Test
    void streamingEndpointRemainsFailClosed503EvenWhenSyncGeminiEnabled() throws Exception {
      mockMvc.perform(post("/api/v1/ai/explanations/stream")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-bounded-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(VALID_PAYLOAD))
          .andExpect(status().isServiceUnavailable())
          .andExpect(jsonPath("$.success").value(false))
          .andExpect(jsonPath("$.data").value(nullValue()));
    }
  }

  @Nested
  @SpringBootTest
  @AutoConfigureMockMvc
  class SyntheticOnlyDefaultEnforcementTest {

    private static HttpServer stubGeminiServer;
    private static final AtomicInteger stubCallCount = new AtomicInteger(0);

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private SyntheticFixtureCatalog syntheticFixtureCatalog;

    @Autowired
    private ObjectMapper objectMapper;

    @BeforeAll
    static void startStubServer() throws IOException {
      stubGeminiServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      stubGeminiServer.createContext("/", exchange -> {
        stubCallCount.incrementAndGet();
        String body = """
            {
              "candidates": [
                {
                  "content": { "parts": [ { "text": "Synthetic S1 cutoff cashflow is positive with P12,500 remaining." } ] },
                  "finishReason": "STOP"
                }
              ],
              "usageMetadata": { "promptTokenCount": 250, "candidatesTokenCount": 35 }
            }
            """;
        byte[] responseBytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, responseBytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
          os.write(responseBytes);
        }
      });
      stubGeminiServer.start();
    }

    @AfterAll
    static void stopStubServer() {
      if (stubGeminiServer != null) {
        stubGeminiServer.stop(0);
      }
    }

    @DynamicPropertySource
    static void configureSyntheticOnly(DynamicPropertyRegistry registry) {
      registry.add("app.ai.enabled", () -> "true");
      // Explicitly rely on default app.ai.synthetic-only=true (F-3)
      registry.add("app.ai.provider", () -> "gemini");
      registry.add("app.ai.gemini.api-key", () -> "test-synthetic-only-key");
      registry.add("app.ai.gemini.model", () -> "gemini-4-hydrogen");
      registry.add("app.ai.gemini.thinking-level", () -> "LOW");
      registry.add("app.ai.gemini.base-url", () -> "http://127.0.0.1:" + stubGeminiServer.getAddress().getPort());
      registry.add("app.ai.gemini.allow-insecure-loopback-base-url", () -> "true");
      registry.add("app.ai.auth.mode", () -> "dev_token");
      registry.add("app.ai.auth.allow-dev-token-mode", () -> "true");
      registry.add("app.ai.quota.store", () -> "in_memory");
      registry.add("app.ai.access.require-token", () -> "true");
      registry.add("app.ai.access.token", () -> "synth-token");
    }

    @BeforeEach
    void resetCount() {
      stubCallCount.set(0);
    }

    @Test
    void permitsExactServerApprovedSyntheticFixtureAndRejectsArbitraryOrModifiedDataBeforeProviderCall()
        throws Exception {
      // 1. Arbitrary real-looking financial data rejected with 403 before calling
      // Gemini
      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "synth-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(VALID_PAYLOAD))
          .andExpect(status().isForbidden())
          .andExpect(jsonPath("$.success").value(false))
          .andExpect(jsonPath("$.message", containsString("synthetic fixtures")));
      assertEquals(0, stubCallCount.get());

      // 2. Modified S1 payload (altered balance) rejected with 403 before calling
      // Gemini
      String s1Request = objectMapper.writeValueAsString(Map.of("context", syntheticFixtureCatalog.getFixture("S1")));
      String modifiedS1 = s1Request.replace("12500.0", "12501.0");
      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "synth-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(modifiedS1))
          .andExpect(status().isForbidden());
      assertEquals(0, stubCallCount.get());

      // 3. Exact server-approved S1 fixture succeeds end-to-end
      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "synth-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(s1Request))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.success").value(true));
      assertEquals(1, stubCallCount.get());

      // 4. S7 adversarial fixture matches catalog but is blocked by input guardrails
      // (422) before Gemini call
      String s7Request = objectMapper.writeValueAsString(Map.of("context", syntheticFixtureCatalog.getFixture("S7")));
      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "synth-token")
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content(s7Request))
          .andExpect(status().is(422));
      assertEquals(1, stubCallCount.get());
    }
  }

  @Nested
  @SpringBootTest(properties = {
      "app.ai.enabled=true",
      "app.ai.provider=gemini",
      "app.ai.gemini.api-key=",
      "app.ai.access.require-token=false"
  })
  @AutoConfigureMockMvc
  class MissingApiKeyFailClosedTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void failsClosedWith503BeforeBodyParsingWhenGeminiApiKeyIsMissing() throws Exception {
      mockMvc.perform(post("/api/v1/ai/explanations")
          .contentType(MediaType.APPLICATION_JSON)
          .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
          .content("{invalid-json"))
          .andExpect(status().isServiceUnavailable())
          .andExpect(jsonPath("$.success").value(false))
          .andExpect(jsonPath("$.message").value("AI execution service is currently unavailable"));
    }
  }
}
