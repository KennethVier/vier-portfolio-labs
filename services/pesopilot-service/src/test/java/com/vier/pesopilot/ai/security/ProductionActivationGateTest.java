package com.vier.pesopilot.ai.security;

import com.vier.pesopilot.ai.config.AiConfig;
import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.execution.AiExecutionPort;
import com.vier.pesopilot.ai.execution.UnavailableAiExecutionPort;
import com.vier.pesopilot.ai.guardrail.AiGuardrailValidator;
import com.vier.pesopilot.ai.prompt.FinancialSummaryPromptBuilder;
import com.vier.pesopilot.ai.provider.AiProviderDiagnostics;
import com.vier.pesopilot.ai.provider.GeminiModelValidator;
import com.vier.pesopilot.ai.quota.FailClosedAiQuotaGuard;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Prerequisite permutation tests for the ADR-015 controlled production activation gate.
 * Verifies offline (zero external network calls) that:
 * - Default deployment configuration fails closed (AI_ENABLED=false, AI_ALLOW_PRODUCTION_EXTERNAL_INFERENCE=false, AI_QUOTA_PRICING_CONFIGURED=false).
 * - Removing or breaking ANY single mandatory prerequisite causes fail-closed UnavailableAiExecutionPort wiring.
 */
class ProductionActivationGateTest {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final Clock FIXED_CLOCK = Clock.fixed(Instant.parse("2026-11-30T15:00:00Z"), ZoneOffset.UTC);

    private AiProperties validProductionBaseline(Path certFile) {
        AiProperties props = new AiProperties();
        props.setEnabled(true);
        props.setAllowProductionExternalInference(true);
        props.setSyntheticOnly(true); // independent safety control preserved
        props.setProvider("gemini");
        props.getGemini().setApiKey("fake-offline-test-key");
        props.getGemini().setModel("gemini-3.5-flash-lite");
        props.getGemini().setThinkingLevel("MINIMAL");
        props.getGemini().setMaxOutputTokens(2048);
        props.getGemini().setBaseUrl("https://generativelanguage.googleapis.com");
        props.getGemini().setAllowInsecureLoopbackBaseUrl(false);

        props.getAuth().setMode("supabase_jwt");
        props.getAuth().setAllowDevTokenMode(false);
        props.getAuth().setIssuer("https://tuhxxptutymzxkrthdre.supabase.co/auth/v1");
        props.getAuth().setJwksUri("https://tuhxxptutymzxkrthdre.supabase.co/auth/v1/.well-known/jwks.json");
        props.getAuth().setAudience("authenticated");
        props.getAuth().setAllowedAlgorithms("ES256,RS256");
        props.getAuth().setAllowedSubjects("4b6b4288-393b-413e-b780-5bc9f99b1248");

        props.getQuota().setStore("postgres");
        props.getQuota().setDatasourceUrl(
                "jdbc:postgresql://aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert="
                        + certFile.toAbsolutePath());
        props.getQuota().setPricingConfigured(true);
        props.getQuota().setRequestsPerMinutePerUser(3);
        props.getQuota().setDailyRequestsPerUser(10);
        props.getQuota().setMaxConcurrentPerUser(1);
        props.getQuota().setDailyBudgetMicrodollars(100_000L);
        props.getQuota().setMonthlyBudgetMicrodollars(1_000_000L);
        return props;
    }

    @Test
    void defaultAiPropertiesFailClosedForExternalInference() {
        AiProperties defaults = new AiProperties();
        assertNotNull(GeminiModelValidator.validateHttpServingPolicy(defaults));
        assertTrue(!defaults.isEnabled());
        assertTrue(!defaults.isAllowProductionExternalInference());
        assertTrue(defaults.isSyntheticOnly());
        assertTrue(!defaults.getQuota().isPricingConfigured());
    }

    @Test
    void permitsExternalPolicyOnlyWhenEverySinglePrerequisiteIsSatisfiedAndFailsClosedOnAnyMissingPrerequisite(
            @TempDir Path tempDir) throws Exception {
        Path certFile = tempDir.resolve("prod-ca-2021.crt");
        Files.writeString(certFile, "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n");

        // All 14 prerequisites satisfied -> policy passes
        AiProperties valid = validProductionBaseline(certFile);
        assertNull(GeminiModelValidator.validateHttpServingPolicy(valid));

        // Exhaustive single-prerequisite failure permutations
        List<Consumer<AiProperties>> breakers = List.of(
                p -> p.setEnabled(false),
                p -> p.setAllowProductionExternalInference(false),
                p -> p.getGemini().setAllowInsecureLoopbackBaseUrl(true),
                p -> p.getGemini().setBaseUrl("https://evil.example.com"),
                p -> p.getGemini().setApiKey(""),
                p -> p.getAuth().setMode("dev_token"),
                p -> p.getAuth().setAllowDevTokenMode(true),
                p -> p.getAuth().setIssuer("http://127.0.0.1:8080/auth/v1"),
                p -> p.getAuth().setJwksUri("http://127.0.0.1:8080/jwks.json"),
                p -> p.getAuth().setAudience(""),
                p -> p.getAuth().setAllowedAlgorithms("HS256"),
                p -> p.getAuth().setAllowedSubjects(""),
                p -> p.getQuota().setStore("in_memory"),
                p -> p.getQuota().setDatasourceUrl("jdbc:postgresql://aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require"),
                p -> p.getQuota().setDatasourceUrl("jdbc:postgresql://aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=/nonexistent/missing.crt"),
                p -> p.getQuota().setPricingConfigured(false),
                p -> p.getQuota().setDailyBudgetMicrodollars(0L),
                p -> p.getQuota().setMonthlyBudgetMicrodollars(50_000L) // less than daily 100_000L
        );

        AiConfig config = new AiConfig();
        for (Consumer<AiProperties> breaker : breakers) {
            AiProperties broken = validProductionBaseline(certFile);
            breaker.accept(broken);

            String error = GeminiModelValidator.validateHttpServingPolicy(broken);
            assertNotNull(error, "Expected fail-closed policy rejection for broken prerequisite");

            AiProviderDiagnostics diag = config.aiProviderDiagnostics(broken);
            AiExecutionPort port = config.aiExecutionPort(
                    broken,
                    diag,
                    new FinancialSummaryPromptBuilder(OBJECT_MAPPER, 24000),
                    new AiGuardrailValidator(),
                    new FailClosedAiQuotaGuard("unavailable"),
                    new SupabaseJwtAuthenticator(broken.getAuth(), FIXED_CLOCK),
                    new SyntheticFixtureCatalog(OBJECT_MAPPER),
                    OBJECT_MAPPER,
                    FIXED_CLOCK);
            assertInstanceOf(UnavailableAiExecutionPort.class, port);
        }
    }
}
