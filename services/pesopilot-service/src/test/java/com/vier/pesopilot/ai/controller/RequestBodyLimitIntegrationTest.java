package com.vier.pesopilot.ai.controller;

import com.sun.net.httpserver.HttpServer;
import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.execution.AiExecutionPort;
import com.vier.pesopilot.ai.security.AiGatewayPreflightFilter;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Embedded HTTP server integration test for D-4: Hard HTTP request body byte limit,
 * including real Transfer-Encoding: chunked and unknown Content-Length (-1) payloads.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RequestBodyLimitIntegrationTest {

    private static final int TEST_MAX_REQUEST_BYTES = 4096;

    private static HttpServer stubGeminiServer;
    private static final AtomicInteger stubCallCount = new AtomicInteger(0);

    @LocalServerPort
    private int serverPort;

    private static final String BASE_VALID_JSON = """
            {"context":{"version":"1.0.0","scope":"current_cutoff","financialSummary":{"version":"1.0.0","scope":"current_cutoff","generatedAt":"2026-10-18T10:00:00Z","metadata":{"summaryId":"s1","summaryType":"cutoff","engineVersion":"1.0.0","narrativeVersion":"1.0.0","templateVersion":"1.0.0","language":"en","currency":"PHP"},"state":"ready","sections":[{"type":"overview","title":"Current Cutoff Summary","paragraphs":[{"key":"p1","text":"You have P12,500 remaining.","horizon":"current","relatedInsights":["cashflow"],"relatedRecommendations":[]}]}]},"recommendations":[],"insights":{"cashflow":{"remainingCash":12500.0,"netCashflow":15000.0,"position":"Positive","spendingPace":"On Pace","incomeCoverage":115.0,"savingsCoverage":100.0,"stability":"Stable"}}}}""";

    @BeforeAll
    static void startStubServer() throws IOException {
        stubGeminiServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stubGeminiServer.createContext("/", exchange -> {
            stubCallCount.incrementAndGet();
            String body = """
                    {
                      "candidates": [
                        {
                          "content": { "parts": [ { "text": "Your remaining cash is P12,500 in PHP." } ] },
                          "finishReason": "STOP"
                        }
                      ],
                      "usageMetadata": { "promptTokenCount": 200, "candidatesTokenCount": 20 }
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
    static void configureProperties(DynamicPropertyRegistry registry) {
        registry.add("app.ai.enabled", () -> "true");
        registry.add("app.ai.synthetic-only", () -> "false");
        registry.add("app.ai.provider", () -> "gemini");
        registry.add("app.ai.gemini.api-key", () -> "fake-d4-test-key");
        registry.add("app.ai.gemini.model", () -> "gemini-4-hydrogen");
        registry.add("app.ai.gemini.thinking-level", () -> "LOW");
        registry.add("app.ai.gemini.base-url", () -> "http://127.0.0.1:" + stubGeminiServer.getAddress().getPort());
        registry.add("app.ai.gemini.allow-insecure-loopback-base-url", () -> "true");
        registry.add("app.ai.auth.mode", () -> "dev_token");
        registry.add("app.ai.auth.allow-dev-token-mode", () -> "true");
        registry.add("app.ai.quota.store", () -> "in_memory");
        registry.add("app.ai.access.require-token", () -> "true");
        registry.add("app.ai.access.token", () -> "d4-gateway-token");
        registry.add("app.ai.limits.requests-per-minute", () -> "50");
        registry.add("app.ai.limits.daily-requests", () -> "100");
        registry.add("app.ai.limits.max-request-bytes", () -> String.valueOf(TEST_MAX_REQUEST_BYTES));
    }

    @BeforeEach
    void resetCount() {
        stubCallCount.set(0);
    }

    private record HttpResult(int status, String body) {}

    private HttpResult sendRequest(
            byte[] payload,
            boolean chunked,
            String gatewayToken,
            String consentHeader
    ) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) URI
                .create("http://127.0.0.1:" + serverPort + "/api/v1/ai/explanations")
                .toURL()
                .openConnection();
        conn.setRequestMethod("POST");
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        conn.setRequestProperty("Accept", "application/json");
        if (gatewayToken != null) {
            conn.setRequestProperty(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, gatewayToken);
        }
        if (consentHeader != null) {
            conn.setRequestProperty(AiApiConstants.CLOUD_AI_CONSENT_HEADER, consentHeader);
        }
        if (chunked) {
            conn.setChunkedStreamingMode(512);
        } else {
            conn.setFixedLengthStreamingMode(payload.length);
        }

        try (OutputStream os = conn.getOutputStream()) {
            os.write(payload);
            os.flush();
        } catch (IOException ignored) {
            // Server may close connection immediately after writing 413/401/403
        }

        int status = conn.getResponseCode();
        InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
        String responseBody = stream != null
                ? new String(stream.readAllBytes(), StandardCharsets.UTF_8)
                : "";
        conn.disconnect();
        return new HttpResult(status, responseBody);
    }

    private byte[] padJsonToExactBytes(int targetBytes) {
        byte[] base = BASE_VALID_JSON.getBytes(StandardCharsets.UTF_8);
        int padding = targetBytes - base.length;
        if (padding < 0) {
            throw new IllegalArgumentException("Base JSON exceeds target bytes");
        }
        return (BASE_VALID_JSON + " ".repeat(padding)).getBytes(StandardCharsets.UTF_8);
    }

    @Test
    void acceptsValidBodyBelowLimitAndExactBoundarySizedBody() throws Exception {
        HttpResult belowLimit = sendRequest(
                BASE_VALID_JSON.getBytes(StandardCharsets.UTF_8),
                false,
                "d4-gateway-token",
                "true"
        );
        assertEquals(200, belowLimit.status());
        assertEquals(1, stubCallCount.get());

        byte[] exactBoundary = padJsonToExactBytes(TEST_MAX_REQUEST_BYTES);
        assertEquals(TEST_MAX_REQUEST_BYTES, exactBoundary.length);

        HttpResult boundaryResult = sendRequest(exactBoundary, true, "d4-gateway-token", "true");
        assertEquals(200, boundaryResult.status());
        assertEquals(2, stubCallCount.get());
    }

    @Test
    void rejectsFixedLengthAndRealChunkedRequestsExceedingLimitWith413AndZeroProviderCalls() throws Exception {
        byte[] overByOne = padJsonToExactBytes(TEST_MAX_REQUEST_BYTES + 1);
        HttpResult fixedOver = sendRequest(overByOne, false, "d4-gateway-token", "true");
        assertEquals(413, fixedOver.status());
        assertTrue(fixedOver.body().contains("maximum allowed size"));
        assertEquals(0, stubCallCount.get());

        // Real HTTP Transfer-Encoding: chunked request where getContentLengthLong() == -1
        byte[] chunkedOver = padJsonToExactBytes(TEST_MAX_REQUEST_BYTES + 2048);
        HttpResult chunkedResult = sendRequest(chunkedOver, true, "d4-gateway-token", "true");
        assertEquals(413, chunkedResult.status());
        assertTrue(chunkedResult.body().contains("maximum allowed size"));
        assertEquals(0, stubCallCount.get());
    }

    @Test
    void rejectsUnauthorizedAndUnconsentedChunkedOversizedOrMalformedRequestsBeforeBodyDeserialization() throws Exception {
        byte[] malformedOversized = ("{not-json-" + "x".repeat(TEST_MAX_REQUEST_BYTES + 1024))
                .getBytes(StandardCharsets.UTF_8);

        // Unauthorized chunked request must fail with 401 before body reading
        HttpResult unauthChunked = sendRequest(malformedOversized, true, "wrong-token", "true");
        assertEquals(401, unauthChunked.status());
        assertEquals(0, stubCallCount.get());

        // Unconsented chunked request must fail with 403 before body reading
        HttpResult unconsentedChunked = sendRequest(malformedOversized, true, "d4-gateway-token", "false");
        assertEquals(403, unconsentedChunked.status());
        assertEquals(0, stubCallCount.get());
    }

    @Test
    void rejectsUnknownContentLengthMinusOneExceedingLimitWithoutContinuingFilterChain() throws Exception {
        AiProperties props = new AiProperties();
        props.getLimits().setMaxRequestBytes(TEST_MAX_REQUEST_BYTES);
        AiExecutionPort noopPort = command -> {
            throw new AssertionError("execute should not be called");
        };
        AiGatewayPreflightFilter filter = new AiGatewayPreflightFilter(noopPort, props, new ObjectMapper());

        byte[] oversizedBytes = padJsonToExactBytes(TEST_MAX_REQUEST_BYTES + 1);
        MockHttpServletRequest request = new MockHttpServletRequest("POST", AiApiConstants.EXPLANATIONS_PATH) {
            @Override
            public long getContentLengthLong() {
                return -1L;
            }

            @Override
            public int getContentLength() {
                return -1;
            }

            @Override
            public jakarta.servlet.ServletInputStream getInputStream() {
                ByteArrayInputStream bais = new ByteArrayInputStream(oversizedBytes);
                return new jakarta.servlet.ServletInputStream() {
                    @Override public boolean isFinished() { return bais.available() == 0; }
                    @Override public boolean isReady() { return true; }
                    @Override public void setReadListener(jakarta.servlet.ReadListener l) {}
                    @Override public int read() { return bais.read(); }
                    @Override public int read(byte[] b, int off, int len) { return bais.read(b, off, len); }
                };
            }
        };
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean chainCalled = new AtomicBoolean(false);
        FilterChain chain = (req, res) -> chainCalled.set(true);

        filter.doFilter(request, response, chain);

        assertEquals(413, response.getStatus());
        assertTrue(response.getContentAsString().contains("maximum allowed size"));
        assertFalse(chainCalled.get());
    }
}
