package com.vier.pesopilot.ai.security;

import com.vier.pesopilot.ai.benchmark.SyntheticBenchmarkCli;
import com.vier.pesopilot.ai.benchmark.SyntheticBenchmarkRunner;
import com.vier.pesopilot.ai.config.AiConfig;
import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.execution.AiExecutionCommand;
import com.vier.pesopilot.ai.execution.AiExecutionMetadata;
import com.vier.pesopilot.ai.execution.AiExecutionPort;
import com.vier.pesopilot.ai.execution.ProviderBackedAiExecutionPort;
import com.vier.pesopilot.ai.execution.UnavailableAiExecutionPort;
import com.vier.pesopilot.ai.guardrail.AiGuardrailValidator;
import com.vier.pesopilot.ai.prompt.FinancialSummaryPromptBuilder;
import com.vier.pesopilot.ai.provider.AiProviderAdapter;
import com.vier.pesopilot.ai.provider.AiProviderDiagnostics;
import com.vier.pesopilot.ai.provider.AiProviderPrompt;
import com.vier.pesopilot.ai.provider.AiProviderResponse;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Regression suite for F-3: Complete isolation of external Gemini inference from the
 * normal HTTP-serving Spring Boot application, regardless of environment variables,
 * loopback origins, client IPs, reverse proxies, or forwarding headers.
 */
class LiveInferenceHardLockTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final SyntheticFixtureCatalog catalog = new SyntheticFixtureCatalog(objectMapper);
    private final Clock fixedClock = Clock.fixed(Instant.parse("2026-10-18T10:00:00Z"), ZoneOffset.UTC);

    private AiProperties baseExternalProperties() {
        AiProperties props = new AiProperties();
        props.setEnabled(true);
        props.setProvider("gemini");
        props.setSyntheticOnly(true);
        props.getGemini().setApiKey("fake-test-gemini-key");
        props.getGemini().setModel("gemini-4-hydrogen");
        props.getGemini().setBaseUrl("https://generativelanguage.googleapis.com");
        props.getGemini().setAllowInsecureLoopbackBaseUrl(false);
        props.getGemini().setThinkingLevel("LOW");
        props.getAccess().setRequireToken(true);
        props.getAccess().setToken("fake-gateway-token");
        props.getAuth().setMode("dev_token");
        props.getAuth().setAllowDevTokenMode(true);
        return props;
    }

    private AiExecutionPort wirePort(AiProperties props) {
        AiConfig config = new AiConfig();
        AiProviderDiagnostics diagnostics = config.aiProviderDiagnostics(props);
        return config.aiExecutionPort(
                props,
                diagnostics,
                new FinancialSummaryPromptBuilder(objectMapper, props.getLimits().getMaxContextChars()),
                new AiGuardrailValidator(),
                new com.vier.pesopilot.ai.quota.InMemoryAiQuotaGuard(new AiUsageGuard(10, 100, 4, 256, fixedClock)),
                new DevTokenAuthenticator(props.getAccess()),
                catalog,
                objectMapper,
                fixedClock
        );
    }

    private AiProviderAdapter countingMockAdapter(AtomicInteger callCounter) {
        return new AiProviderAdapter() {
            @Override
            public String providerId() {
                return "gemini";
            }

            @Override
            public String model() {
                return "gemini-4-hydrogen";
            }

            @Override
            public AiProviderDiagnostics diagnostics() {
                return new AiProviderDiagnostics("gemini", "gemini-4-hydrogen", true, true, "READY");
            }

            @Override
            public AiProviderResponse generate(AiProviderPrompt prompt) {
                callCounter.incrementAndGet();
                return new AiProviderResponse(
                        "gemini",
                        "gemini-4-hydrogen",
                        "Should never be invoked on HTTP path for external destination.",
                        200,
                        30,
                        40,
                        270,
                        0,
                        0,
                        "STANDARD",
                        "STOP"
                );
            }
        };
    }

    @Test
    void normalHttpWiringUnconditionallyDisablesExternalGeminiEvenWithValidCredentialsTokenAndSyntheticOnly() {
        AiProperties props = baseExternalProperties();
        AiConfig config = new AiConfig();
        AiProviderDiagnostics diagnostics = config.aiProviderDiagnostics(props);

        assertFalse(diagnostics.configured());
        assertInstanceOf(UnavailableAiExecutionPort.class, wirePort(props));

        // Even if artificial READY diagnostics were passed directly to aiExecutionPort, it still fails closed
        AiProviderDiagnostics forgedReady = new AiProviderDiagnostics("gemini", "gemini-4-hydrogen", true, true, "READY");
        AiExecutionPort beltAndSuspenders = config.aiExecutionPort(
                props,
                forgedReady,
                new FinancialSummaryPromptBuilder(objectMapper, 24000),
                new AiGuardrailValidator(),
                new com.vier.pesopilot.ai.quota.InMemoryAiQuotaGuard(new AiUsageGuard(10, 100, 4, 256, fixedClock)),
                new DevTokenAuthenticator(props.getAccess()),
                catalog,
                objectMapper,
                fixedClock
        );
        assertInstanceOf(UnavailableAiExecutionPort.class, beltAndSuspenders);
    }

    @Test
    void loopbackClientIpAndLoopbackOverrideFlagCannotUnlockExternalGeminiAtExecutionBoundary() {
        AiProperties props = baseExternalProperties();
        props.getGemini().setAllowInsecureLoopbackBaseUrl(true);

        assertInstanceOf(UnavailableAiExecutionPort.class, wirePort(props));

        AtomicInteger providerCalls = new AtomicInteger(0);
        ProviderBackedAiExecutionPort directPort = new ProviderBackedAiExecutionPort(
                countingMockAdapter(providerCalls),
                new FinancialSummaryPromptBuilder(objectMapper, 24000),
                new AiGuardrailValidator(),
                new AiUsageGuard(10, 100, 4, 256, fixedClock),
                catalog,
                props,
                fixedClock
        );

        for (String clientAddr : new String[]{"127.0.0.1", "::1", "localhost", "203.0.113.42"}) {
            AiExecutionMetadata meta = new AiExecutionMetadata("true", "fake-gateway-token", clientAddr);
            assertThrows(AiExecutionUnavailableException.class, () -> directPort.preflight(meta));
            assertThrows(AiExecutionUnavailableException.class, () ->
                    directPort.execute(new AiExecutionCommand("req-ext", "financial_summary_v1", catalog.getFixture("S1"), meta)));
        }
        assertEquals(0, providerCalls.get());
    }

    @Test
    void allEnvironmentPermutationsKeepExternalGeminiDisabledInHttpApp() {
        for (boolean syntheticOnly : new boolean[]{true, false}) {
            for (boolean requireToken : new boolean[]{true, false}) {
                for (boolean allowLoopback : new boolean[]{true, false}) {
                    AiProperties props = baseExternalProperties();
                    props.setSyntheticOnly(syntheticOnly);
                    props.getAccess().setRequireToken(requireToken);
                    props.getGemini().setAllowInsecureLoopbackBaseUrl(allowLoopback);

                    assertInstanceOf(UnavailableAiExecutionPort.class, wirePort(props));
                }
            }
        }
    }

    @Test
    void explicitLoopbackMockedProviderRemainsAvailableForTestsAndLocalUat() {
        AiProperties loopbackProps = baseExternalProperties();
        loopbackProps.getGemini().setBaseUrl("http://127.0.0.1:18080");
        loopbackProps.getGemini().setAllowInsecureLoopbackBaseUrl(true);

        AiExecutionPort wired = wirePort(loopbackProps);
        assertInstanceOf(ProviderBackedAiExecutionPort.class, wired);

        // Without explicit allowInsecureLoopbackBaseUrl=true, even loopback HTTP fails closed
        loopbackProps.getGemini().setAllowInsecureLoopbackBaseUrl(false);
        assertInstanceOf(UnavailableAiExecutionPort.class, wirePort(loopbackProps));
    }

    @Nested
    @SpringBootTest(properties = {
            "app.cors.frontend-origin=http://localhost:5173",
            "server.address=127.0.0.1",
            "app.ai.enabled=true",
            "app.ai.synthetic-only=true",
            "app.ai.provider=gemini",
            "app.ai.gemini.api-key=fake-valid-looking-key-12345",
            "app.ai.gemini.model=gemini-4-hydrogen",
            "app.ai.gemini.base-url=https://generativelanguage.googleapis.com",
            "app.ai.gemini.allow-insecure-loopback-base-url=true",
            "app.ai.access.require-token=true",
            "app.ai.access.token=fake-valid-gateway-token"
    })
    @AutoConfigureMockMvc
    class HttpWebApplicationExternalLockIntegrationTest {

        @Autowired
        private MockMvc mockMvc;

        @Autowired
        private ApplicationContext applicationContext;

        @Autowired
        private AiExecutionPort aiExecutionPort;

        @Autowired
        private SyntheticFixtureCatalog syntheticFixtureCatalog;

        @Autowired
        private ObjectMapper springObjectMapper;

        @Test
        void rejectsSyntheticRequestsSameHostReverseProxyAndForwardingHeadersWith503AndRegistersNoBenchmarkBeans() throws Exception {
            assertInstanceOf(UnavailableAiExecutionPort.class, aiExecutionPort);
            assertEquals(0, applicationContext.getBeanNamesForType(SyntheticBenchmarkRunner.class).length);
            assertEquals(0, applicationContext.getBeanNamesForType(SyntheticBenchmarkCli.class).length);

            String s1Payload = springObjectMapper.writeValueAsString(
                    Map.of("context", syntheticFixtureCatalog.getFixture("S1"))
            );

            // 1. Direct loopback client IP + loopback Origin + valid token + explicit consent + exact S1 fixture -> still 503
            mockMvc.perform(post("/api/v1/ai/explanations")
                            .with(req -> {
                                req.setRemoteAddr("127.0.0.1");
                                return req;
                            })
                            .contentType(MediaType.APPLICATION_JSON)
                            .header("Origin", "http://localhost:5173")
                            .header("Host", "localhost:8080")
                            .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "fake-valid-gateway-token")
                            .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
                            .content(s1Payload))
                    .andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.success").value(false));

            // 2. Same-host reverse proxy forwarding public request over loopback -> still 503
            mockMvc.perform(post("/api/v1/ai/explanations")
                            .with(req -> {
                                req.setRemoteAddr("127.0.0.1");
                                return req;
                            })
                            .contentType(MediaType.APPLICATION_JSON)
                            .header("Host", "pesopilot.vercel.app")
                            .header("X-Forwarded-For", "203.0.113.99")
                            .header("X-Forwarded-Proto", "https")
                            .header("Forwarded", "for=203.0.113.99;proto=https;host=pesopilot.vercel.app")
                            .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "fake-valid-gateway-token")
                            .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
                            .content(s1Payload))
                    .andExpect(status().isServiceUnavailable());

            // 3. Spoofed loopback forwarding headers from remote client -> still 503
            mockMvc.perform(post("/api/v1/ai/explanations")
                            .with(req -> {
                                req.setRemoteAddr("198.51.100.77");
                                return req;
                            })
                            .contentType(MediaType.APPLICATION_JSON)
                            .header("X-Forwarded-For", "127.0.0.1")
                            .header("X-Real-IP", "127.0.0.1")
                            .header("Forwarded", "for=127.0.0.1")
                            .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "fake-valid-gateway-token")
                            .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
                            .content(s1Payload))
                    .andExpect(status().isServiceUnavailable());
        }
    }
}
