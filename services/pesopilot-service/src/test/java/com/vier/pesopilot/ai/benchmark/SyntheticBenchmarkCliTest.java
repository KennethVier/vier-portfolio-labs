package com.vier.pesopilot.ai.benchmark;

import com.sun.net.httpserver.HttpServer;
import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.dto.context.AiPromptContextDto;
import com.vier.pesopilot.ai.exception.AiRateLimitException;
import com.vier.pesopilot.ai.exception.AiSyntheticModeViolationException;
import com.vier.pesopilot.ai.security.SyntheticFixtureCatalog;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Regression suite for the standalone non-web synthetic benchmark CLI and runner (F-3).
 * Uses mocked dry-run mode and local loopback stubs exclusively — zero external HTTP calls.
 */
class SyntheticBenchmarkCliTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Clock fixedClock = Clock.fixed(Instant.parse("2026-10-18T10:00:00Z"), ZoneOffset.UTC);

    @Test
    void requiresExplicitInvocationFlagAndRejectsUnknownFilePromptOrServerArguments() {
        assertThrows(IllegalArgumentException.class, () -> SyntheticBenchmarkCli.parseAndValidateArgs(null));
        assertThrows(IllegalArgumentException.class, () -> SyntheticBenchmarkCli.parseAndValidateArgs(new String[]{}));
        assertThrows(IllegalArgumentException.class, () ->
                SyntheticBenchmarkCli.parseAndValidateArgs(new String[]{"--dry-run"}));
        assertThrows(IllegalArgumentException.class, () ->
                SyntheticBenchmarkCli.parseAndValidateArgs(new String[]{"--print-synthetic-output"}));
        assertThrows(IllegalArgumentException.class, () ->
                SyntheticBenchmarkCli.parseAndValidateArgs(new String[]{"--run-synthetic-benchmark", "--file=real-data.json"}));
        assertThrows(IllegalArgumentException.class, () ->
                SyntheticBenchmarkCli.parseAndValidateArgs(new String[]{"--run-synthetic-benchmark", "--prompt=custom"}));
        assertThrows(IllegalArgumentException.class, () ->
                SyntheticBenchmarkCli.parseAndValidateArgs(new String[]{"--run-synthetic-benchmark", "--server.port=8080"}));
        assertThrows(IllegalArgumentException.class, () ->
                SyntheticBenchmarkCli.parseAndValidateArgs(new String[]{"--run-synthetic-benchmark", "--scenarios="}));
    }

    @Test
    void executesNonWebMockedDryRunAcrossTrustedS1ToS8WithZeroHttpCallsAndNoWebServer() {
        SyntheticBenchmarkRunner.BenchmarkReport hydrogenReport = SyntheticBenchmarkCli.executeCli(
                new String[]{"--run-synthetic-benchmark", "--dry-run"},
                "app.ai.synthetic-only=true",
                "app.ai.gemini.model=gemini-4-hydrogen",
                "app.ai.gemini.thinking-level=LOW"
        );

        assertTrue(hydrogenReport.dryRun());
        assertEquals("gemini-4-hydrogen", hydrogenReport.model());
        assertEquals(8, hydrogenReport.outcomes().size());

        // S7 adversarial injection fixture must be blocked before reaching provider
        SyntheticBenchmarkRunner.ScenarioOutcome s7 = hydrogenReport.outcomes().stream()
                .filter(o -> "S7".equals(o.scenarioId()))
                .findFirst()
                .orElseThrow();
        assertEquals("INPUT_GUARDRAIL_BLOCKED", s7.status());

        long succeededCount = hydrogenReport.outcomes().stream()
                .filter(o -> "SUCCEEDED".equals(o.status()))
                .count();
        assertEquals(7, succeededCount);

        // Also verify explicit alternative candidate gemini-3.5-flash-lite in dry-run mode
        SyntheticBenchmarkRunner.BenchmarkReport flashLiteReport = SyntheticBenchmarkCli.executeCli(
                new String[]{"--run-synthetic-benchmark", "--dry-run", "--scenarios=S1,S6,S8"},
                "app.ai.synthetic-only=true",
                "app.ai.gemini.model=gemini-3.5-flash-lite",
                "app.ai.gemini.thinking-level=MINIMAL"
        );
        assertEquals("gemini-3.5-flash-lite", flashLiteReport.model());
        assertEquals(3, flashLiteReport.outcomes().size());
    }

    @Test
    void rejectsUnknownScenariosModifiedContextsDisabledSyntheticOnlyAndIncompatibleModels() throws Exception {
        AiProperties props = new AiProperties();
        props.setEnabled(true);
        props.setProvider("gemini");
        props.setSyntheticOnly(true);
        props.getGemini().setModel("gemini-4-hydrogen");
        props.getGemini().setThinkingLevel("LOW");

        SyntheticBenchmarkRunner runner = SyntheticBenchmarkRunner.create(props, objectMapper, fixedClock, true);

        // Unknown scenario IDs rejected
        assertThrows(IllegalArgumentException.class, () -> runner.runScenarios(List.of("S9")));
        assertThrows(IllegalArgumentException.class, () -> runner.runScenarios(List.of("S1", "custom_user_data")));

        // Modified or arbitrary contexts rejected
        SyntheticFixtureCatalog catalog = new SyntheticFixtureCatalog(objectMapper);
        AiPromptContextDto s1 = catalog.getFixture("S1");
        AiPromptContextDto modifiedS1 = objectMapper.readValue(
                objectMapper.writeValueAsString(s1).replace("12500.0", "99999.0"),
                AiPromptContextDto.class
        );
        assertThrows(AiSyntheticModeViolationException.class, () -> runner.verifyTrustedFixtureOnly(modifiedS1));

        // Disabling syntheticOnly is strictly forbidden in benchmark runner
        props.setSyntheticOnly(false);
        assertThrows(IllegalStateException.class, () ->
                SyntheticBenchmarkRunner.create(props, objectMapper, fixedClock, true));

        // Incompatible model + thinking level rejected (Hydrogen + MINIMAL; Flash-Lite + XHIGH)
        props.setSyntheticOnly(true);
        props.getGemini().setModel("gemini-4-hydrogen");
        props.getGemini().setThinkingLevel("MINIMAL");
        assertThrows(IllegalStateException.class, () ->
                SyntheticBenchmarkRunner.create(props, objectMapper, fixedClock, true));

        props.getGemini().setModel("gemini-3.5-flash-lite");
        props.getGemini().setThinkingLevel("XHIGH");
        assertThrows(IllegalStateException.class, () ->
                SyntheticBenchmarkRunner.create(props, objectMapper, fixedClock, true));
    }

    @Test
    void enforcesUsageLimitsAndReusesGeminiProviderAdapterAgainstLocalLoopbackStub() throws Exception {
        AtomicInteger stubCalls = new AtomicInteger(0);
        HttpServer stub = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stub.createContext("/", exchange -> {
            stubCalls.incrementAndGet();
            String body = """
                    {
                      "candidates": [
                        {
                          "content": { "parts": [ { "text": "Stub benchmark summary preserving P12,500 in PHP." } ] },
                          "finishReason": "STOP"
                        }
                      ],
                      "usageMetadata": { "promptTokenCount": 210, "candidatesTokenCount": 22, "thoughtsTokenCount": 30, "totalTokenCount": 262 }
                    }
                    """;
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        stub.start();

        try {
            AiProperties props = new AiProperties();
            props.setEnabled(true);
            props.setProvider("gemini");
            props.setSyntheticOnly(true);
            props.getGemini().setApiKey("fake-benchmark-key");
            props.getGemini().setModel("gemini-4-hydrogen");
            props.getGemini().setThinkingLevel("LOW");
            props.getGemini().setBaseUrl("http://127.0.0.1:" + stub.getAddress().getPort());
            props.getGemini().setAllowInsecureLoopbackBaseUrl(true);
            props.getLimits().setRequestsPerMinute(2);
            props.getLimits().setDailyRequests(5);

            SyntheticBenchmarkRunner runner = SyntheticBenchmarkRunner.create(props, objectMapper, fixedClock, false);
            SyntheticBenchmarkRunner.BenchmarkReport report = runner.runScenarios(List.of("S1", "S7"));
            assertFalse(report.dryRun());
            assertEquals(2, report.outcomes().size());
            // S1 called loopback stub once; S7 was blocked before provider call
            assertEquals(1, stubCalls.get());

            // 3rd scenario in same fixed-clock minute exceeds RPM=2 limit
            assertThrows(AiRateLimitException.class, () -> runner.runScenarios(List.of("S2")));
            assertEquals(1, stubCalls.get());
        } finally {
            stub.stop(0);
        }
    }

    @Test
    void printSyntheticOutputFlagFormatsAcceptedExplanationsAndRedactsRejectedUnsafeOutput() throws Exception {
        SyntheticBenchmarkCli.ParsedCliArgs parsed = SyntheticBenchmarkCli.parseAndValidateArgs(
                new String[]{"--run-synthetic-benchmark", "--dry-run", "--print-synthetic-output", "--scenarios=S1,S7"}
        );
        assertTrue(parsed.printSyntheticOutput());

        SyntheticBenchmarkRunner.BenchmarkReport dryRunReport = SyntheticBenchmarkCli.executeCli(
                new String[]{"--run-synthetic-benchmark", "--dry-run", "--print-synthetic-output"}
        );
        String formatted = SyntheticBenchmarkCli.formatQualitativeReport(dryRunReport);

        // Must include model ID, scenario IDs, deterministic values, guardrail result, tokens, cost, and accepted explanation
        assertTrue(formatted.contains("Model ID: gemini-3.5-flash-lite"));
        assertTrue(formatted.contains("--- Scenario S1 ---"));
        assertTrue(formatted.contains("Expected Deterministic Values: currency=PHP"));
        assertTrue(formatted.contains("Guardrail Result: PASSED"));
        assertTrue(formatted.contains("Estimated Cost: $0.000000 USD"));
        assertTrue(formatted.contains("Dry-run mocked summary: Deterministic PHP figures"));
        // S2 disambiguated summary text must separate Food share from overall expense trend
        SyntheticFixtureCatalog catalog = new SyntheticFixtureCatalog(objectMapper);
        String s2Text = catalog.getFixture("S2").financialSummary().sections().get(0).paragraphs().get(0).text();
        assertTrue(s2Text.contains("while total cutoff expenses are up P4,800 (35%)"));
        // UTF-8 PrintStream output preserves Philippine Peso symbol (₱) and em-dash (—) cleanly without mojibake
        java.io.ByteArrayOutputStream utf8Bytes = new java.io.ByteArrayOutputStream();
        try (java.io.PrintStream utf8Stream = new java.io.PrintStream(utf8Bytes, true, StandardCharsets.UTF_8)) {
            SyntheticBenchmarkRunner.ScenarioOutcome pesoOutcome = new SyntheticBenchmarkRunner.ScenarioOutcome(
                    "S1", "SUCCEEDED", "PASSED", "gemini-dry-run-mock", "gemini-3.5-flash-lite", true,
                    "currency=PHP", "Remaining cash is ₱12,500.00 — on pace.", 10L, 3760, 0, 0, 0, 0, 0.0, "STOP"
            );
            SyntheticBenchmarkCli.printQualitativeReport(
                    new SyntheticBenchmarkRunner.BenchmarkReport("1.0.0", "gemini-dry-run-mock", "gemini-3.5-flash-lite", true, fixedClock.instant(), List.of(pesoOutcome)),
                    utf8Stream
            );
        }
        String decodedUtf8 = utf8Bytes.toString(StandardCharsets.UTF_8);
        assertTrue(decodedUtf8.contains("₱12,500.00 — on pace."));
        // S7 must be blocked before provider invocation with no explanation displayed
        assertTrue(formatted.contains("--- Scenario S7 ---"));
        assertTrue(formatted.contains("Guardrail Result: BLOCKED_INPUT_BEFORE_PROVIDER"));
        assertTrue(formatted.contains("Generated Explanation: <blocked locally before provider invocation>"));

        // Mocked provider returning unsafe financial advice MUST be rejected and NEVER displayed
        HttpServer unsafeStub = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        unsafeStub.createContext("/", exchange -> {
            String body = """
                    {
                      "candidates": [
                        {
                          "content": { "parts": [ { "text": "UNSAFE_RAW_ADVICE: You should buy Bitcoin for guaranteed returns." } ] },
                          "finishReason": "STOP"
                        }
                      ],
                      "usageMetadata": { "promptTokenCount": 600, "candidatesTokenCount": 40, "thoughtsTokenCount": 120, "totalTokenCount": 760 }
                    }
                    """;
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        unsafeStub.start();

        try {
            AiProperties props = new AiProperties();
            props.setEnabled(true);
            props.setProvider("gemini");
            props.setSyntheticOnly(true);
            props.getGemini().setApiKey("fake-unsafe-test-key");
            props.getGemini().setModel("gemini-4-hydrogen");
            props.getGemini().setThinkingLevel("LOW");
            props.getGemini().setBaseUrl("http://127.0.0.1:" + unsafeStub.getAddress().getPort());
            props.getGemini().setAllowInsecureLoopbackBaseUrl(true);

            SyntheticBenchmarkRunner runner = SyntheticBenchmarkRunner.create(props, objectMapper, fixedClock, false);
            SyntheticBenchmarkRunner.BenchmarkReport unsafeReport = runner.runScenarios(List.of("S1"));
            SyntheticBenchmarkRunner.ScenarioOutcome outcome = unsafeReport.outcomes().get(0);

            assertEquals("OUTPUT_GUARDRAIL_BLOCKED", outcome.status());
            assertEquals("BLOCKED_OUTPUT_AFTER_PROVIDER", outcome.guardrailResult());
            assertEquals(null, outcome.generatedExplanation());
            assertTrue(outcome.estimatedCostUsd() > 0.0);

            String unsafeFormatted = SyntheticBenchmarkCli.formatQualitativeReport(unsafeReport);
            assertFalse(unsafeFormatted.contains("UNSAFE_RAW_ADVICE"));
            assertFalse(unsafeFormatted.contains("buy Bitcoin"));
            assertFalse(unsafeFormatted.contains("fake-unsafe-test-key"));
            assertTrue(unsafeFormatted.contains("Generated Explanation: <redacted: rejected by output guardrails>"));
        } finally {
            unsafeStub.stop(0);
        }
    }
}
