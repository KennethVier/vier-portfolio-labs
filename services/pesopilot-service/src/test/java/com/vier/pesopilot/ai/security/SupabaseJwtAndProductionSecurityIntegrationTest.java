package com.vier.pesopilot.ai.security;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.Curve;
import com.nimbusds.jose.jwk.ECKey;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.ECKeyGenerator;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpServer;
import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.provider.GeminiModelValidator;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * End-to-end mocked production security integration test verifying:
 * - Cryptographic Supabase JWT verification (RS256 & ES256 via JWKS)
 * - Rejection of invalid signature, issuer, audience, algorithm (HS256), exp, nbf, missing sub
 * - Owner-only subject allowlist enforcement (403 for non-allowlisted authenticated user)
 * - Production rejection of static dev gateway tokens
 * - Persistent JDBC quota enforcement + idempotency deduplication
 * - Cache-Control: no-store on AI responses
 * - Unconditional F-3 external HTTP inference hard lock
 */
@SpringBootTest
@AutoConfigureMockMvc
class SupabaseJwtAndProductionSecurityIntegrationTest {

    private static final String TRUSTED_ISSUER = "https://pesopilot-personal-test.supabase.co/auth/v1";
    private static final String TRUSTED_AUDIENCE = "authenticated";
    private static final String OWNER_SUBJECT = "11111111-1111-4111-8111-111111111111";
    private static final String OTHER_SUBJECT = "22222222-2222-4222-8222-222222222222";
    private static final String DB_URL = "jdbc:h2:mem:pesopilot_jwt_it;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1";

    private static HttpServer jwksServer;
    private static HttpServer stubGeminiServer;
    private static Connection keepAliveDbConnection;
    private static RSAKey rsaKey;
    private static RSAKey untrustedRsaKey;
    private static ECKey ecKey;
    private static final AtomicInteger geminiCallCount = new AtomicInteger(0);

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
                  }
                }
              }
            }
            """;

    @Autowired
    private MockMvc mockMvc;

    @BeforeAll
    static void startServersAndInitSchema() throws Exception {
        rsaKey = new RSAKeyGenerator(2048).keyID("rsa-test-key").generate();
        untrustedRsaKey = new RSAKeyGenerator(2048).keyID("rsa-test-key").generate();
        ecKey = new ECKeyGenerator(Curve.P_256).keyID("ec-test-key").generate();

        JWKSet jwkSet = new JWKSet(List.of(rsaKey.toPublicJWK(), ecKey.toPublicJWK()));
        byte[] jwksBytes = jwkSet.toString().getBytes(StandardCharsets.UTF_8);

        jwksServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        jwksServer.createContext("/.well-known/jwks.json", exchange -> {
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, jwksBytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(jwksBytes);
            }
        });
        jwksServer.start();

        stubGeminiServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stubGeminiServer.createContext("/", exchange -> {
            geminiCallCount.incrementAndGet();
            String body = """
                    {
                      "candidates": [
                        {
                          "content": { "parts": [ { "text": "Your remaining cash is P12,500 in PHP with a 25% savings rate." } ] },
                          "finishReason": "STOP"
                        }
                      ],
                      "usageMetadata": {
                        "promptTokenCount": 400,
                        "candidatesTokenCount": 35,
                        "totalTokenCount": 435
                      }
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

        String ddl = new ClassPathResource("db/migration/V1__create_ai_quota_tables.sql")
                .getContentAsString(StandardCharsets.UTF_8);
        keepAliveDbConnection = DriverManager.getConnection(DB_URL, "sa", "");
        try (Statement stmt = keepAliveDbConnection.createStatement()) {
            for (String sql : ddl.split(";")) {
                String trimmed = sql.trim();
                if (!trimmed.isEmpty()) {
                    stmt.execute(trimmed);
                }
            }
        }
    }

    @AfterAll
    static void stopServers() throws Exception {
        if (keepAliveDbConnection != null && !keepAliveDbConnection.isClosed()) {
            keepAliveDbConnection.close();
        }
        if (jwksServer != null) {
            jwksServer.stop(0);
        }
        if (stubGeminiServer != null) {
            stubGeminiServer.stop(0);
        }
    }

    @DynamicPropertySource
    static void configureProductionSecurityProperties(DynamicPropertyRegistry registry) {
        registry.add("app.ai.enabled", () -> "true");
        registry.add("app.ai.synthetic-only", () -> "false");
        registry.add("app.ai.provider", () -> "gemini");
        registry.add("app.ai.gemini.api-key", () -> "fake-test-gemini-key");
        registry.add("app.ai.gemini.model", () -> "gemini-3.5-flash-lite");
        registry.add("app.ai.gemini.thinking-level", () -> "MINIMAL");
        registry.add("app.ai.gemini.base-url", () -> "http://127.0.0.1:" + stubGeminiServer.getAddress().getPort());
        registry.add("app.ai.gemini.allow-insecure-loopback-base-url", () -> "true");

        registry.add("app.ai.auth.mode", () -> "supabase_jwt");
        registry.add("app.ai.auth.allow-dev-token-mode", () -> "false");
        registry.add("app.ai.auth.issuer", () -> TRUSTED_ISSUER);
        registry.add("app.ai.auth.jwks-uri",
                () -> "http://127.0.0.1:" + jwksServer.getAddress().getPort() + "/.well-known/jwks.json");
        registry.add("app.ai.auth.audience", () -> TRUSTED_AUDIENCE);
        registry.add("app.ai.auth.allowed-algorithms", () -> "ES256,RS256");
        registry.add("app.ai.auth.allowed-subjects", () -> OWNER_SUBJECT);

        registry.add("app.ai.access.require-token", () -> "true");
        registry.add("app.ai.access.token", () -> "dev-static-secret-must-be-rejected");

        registry.add("app.ai.quota.store", () -> "postgres");
        registry.add("app.ai.quota.datasource-url", () -> DB_URL);
        registry.add("app.ai.quota.datasource-username", () -> "sa");
        registry.add("app.ai.quota.datasource-password", () -> "");
        registry.add("app.ai.quota.requests-per-minute-per-user", () -> "20");
        registry.add("app.ai.quota.daily-requests-per-user", () -> "50");
        registry.add("app.ai.quota.max-concurrent-per-user", () -> "1");
        registry.add("app.ai.quota.daily-budget-microdollars", () -> "100000");
        registry.add("app.ai.quota.monthly-budget-microdollars", () -> "1000000");
        registry.add("app.ai.quota.pricing-configured", () -> "true");
    }

    @BeforeEach
    void resetState() throws Exception {
        geminiCallCount.set(0);
        try (Connection conn = DriverManager.getConnection(DB_URL, "sa", "");
             Statement stmt = conn.createStatement()) {
            stmt.execute("DELETE FROM ai_quota_reservations");
            stmt.execute("DELETE FROM ai_budget_ledger");
            stmt.execute("DELETE FROM ai_user_rate_state");
            stmt.execute("DELETE FROM ai_user_concurrency_locks");
        }
    }

    private String signRs256(JWTClaimsSet claims, RSAKey signingKey) throws Exception {
        SignedJWT jwt = new SignedJWT(
                new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(signingKey.getKeyID()).build(),
                claims);
        jwt.sign(new RSASSASigner(signingKey));
        return jwt.serialize();
    }

    private String signEs256(JWTClaimsSet claims) throws Exception {
        SignedJWT jwt = new SignedJWT(
                new JWSHeader.Builder(JWSAlgorithm.ES256).keyID(ecKey.getKeyID()).build(),
                claims);
        jwt.sign(new ECDSASigner(ecKey));
        return jwt.serialize();
    }

    private JWTClaimsSet.Builder validClaims(String subject) {
        Instant now = Instant.now();
        return new JWTClaimsSet.Builder()
                .issuer(TRUSTED_ISSUER)
                .audience(TRUSTED_AUDIENCE)
                .subject(subject)
                .issueTime(Date.from(now.minusSeconds(10)))
                .notBeforeTime(Date.from(now.minusSeconds(10)))
                .expirationTime(Date.from(now.plusSeconds(300)));
    }

    @Test
    void acceptsValidRs256AndEs256OwnerJwtsWithNoStoreCacheHeaderAndIdempotencyProtection() throws Exception {
        String rs256Token = signRs256(validClaims(OWNER_SUBJECT).build(), rsaKey);
        String idempKey = "idem-" + UUID.randomUUID();

        mockMvc.perform(post(AiApiConstants.EXPLANATIONS_PATH)
                        .header(AiApiConstants.AUTHORIZATION_HEADER, "Bearer " + rs256Token)
                        .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
                        .header(AiApiConstants.IDEMPOTENCY_KEY_HEADER, idempKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_PAYLOAD))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")))
                .andExpect(jsonPath("$.success").value(true));

        assertEquals(1, geminiCallCount.get());

        // Duplicate request with identical idempotency key is rejected before provider invocation
        mockMvc.perform(post(AiApiConstants.EXPLANATIONS_PATH)
                        .header(AiApiConstants.AUTHORIZATION_HEADER, "Bearer " + rs256Token)
                        .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
                        .header(AiApiConstants.IDEMPOTENCY_KEY_HEADER, idempKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_PAYLOAD))
                .andExpect(status().isTooManyRequests());

        assertEquals(1, geminiCallCount.get());

        // Valid ES256 token WITHOUT optional Supabase nbf claim succeeds
        JWTClaimsSet realisticSupabaseClaimsWithoutNbf = new JWTClaimsSet.Builder()
                .issuer(TRUSTED_ISSUER)
                .audience(TRUSTED_AUDIENCE)
                .subject(OWNER_SUBJECT)
                .issueTime(Date.from(Instant.now().minusSeconds(10)))
                .expirationTime(Date.from(Instant.now().plusSeconds(300)))
                .build();
        String es256Token = signEs256(realisticSupabaseClaimsWithoutNbf);
        mockMvc.perform(post(AiApiConstants.EXPLANATIONS_PATH)
                        .header(AiApiConstants.AUTHORIZATION_HEADER, "Bearer " + es256Token)
                        .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
                        .header(AiApiConstants.IDEMPOTENCY_KEY_HEADER, "idem-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_PAYLOAD))
                .andExpect(status().isOk());

        assertEquals(2, geminiCallCount.get());
    }

    @Test
    void rejectsInvalidSignatureIssuerAudienceAlgorithmExpirationNbfAndMissingSubject() throws Exception {
        // 1. Untrusted signature key
        String badSig = signRs256(validClaims(OWNER_SUBJECT).build(), untrustedRsaKey);
        // 2. Wrong issuer
        String badIssuer = signRs256(validClaims(OWNER_SUBJECT).issuer("https://evil.supabase.co/auth/v1").build(), rsaKey);
        // 3. Wrong audience
        String badAud = signRs256(validClaims(OWNER_SUBJECT).audience("anon").build(), rsaKey);
        // 4. Disallowed symmetric algorithm (HS256)
        SignedJWT hs256Jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), validClaims(OWNER_SUBJECT).build());
        hs256Jwt.sign(new MACSigner("0123456789abcdef0123456789abcdef".getBytes(StandardCharsets.UTF_8)));
        String badAlg = hs256Jwt.serialize();
        // 5. Expired token
        String expired = signRs256(validClaims(OWNER_SUBJECT)
                .expirationTime(Date.from(Instant.now().minusSeconds(120))).build(), rsaKey);
        // 6. Future nbf
        String futureNbf = signRs256(validClaims(OWNER_SUBJECT)
                .notBeforeTime(Date.from(Instant.now().plusSeconds(300))).build(), rsaKey);
        // 7. Missing subject
        String missingSub = signRs256(validClaims(OWNER_SUBJECT).subject(null).build(), rsaKey);
        // 8. Missing required expiration (exp)
        String missingExp = signRs256(validClaims(OWNER_SUBJECT).expirationTime(null).build(), rsaKey);
        // 9. Missing required issued-at (iat)
        String missingIat = signRs256(validClaims(OWNER_SUBJECT).issueTime(null).build(), rsaKey);
        // 10. Future issued-at (iat) beyond clock skew
        String futureIat = signRs256(validClaims(OWNER_SUBJECT)
                .issueTime(Date.from(Instant.now().plusSeconds(300))).build(), rsaKey);

        for (String token : List.of(badSig, badIssuer, badAud, badAlg, expired, futureNbf, missingSub, missingExp,
                missingIat, futureIat)) {
            mockMvc.perform(post(AiApiConstants.EXPLANATIONS_PATH)
                            .header(AiApiConstants.AUTHORIZATION_HEADER, "Bearer " + token)
                            .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(VALID_PAYLOAD))
                    .andExpect(status().isUnauthorized());
        }

        assertEquals(0, geminiCallCount.get());
    }

    @Test
    void rejectsNonAllowlistedAuthenticatedUserWith403AndMissingConsentWith403() throws Exception {
        String nonOwnerToken = signRs256(validClaims(OTHER_SUBJECT).build(), rsaKey);

        mockMvc.perform(post(AiApiConstants.EXPLANATIONS_PATH)
                        .header(AiApiConstants.AUTHORIZATION_HEADER, "Bearer " + nonOwnerToken)
                        .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_PAYLOAD))
                .andExpect(status().isForbidden());

        String ownerToken = signRs256(validClaims(OWNER_SUBJECT).build(), rsaKey);
        mockMvc.perform(post(AiApiConstants.EXPLANATIONS_PATH)
                        .header(AiApiConstants.AUTHORIZATION_HEADER, "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_PAYLOAD))
                .andExpect(status().isForbidden());

        assertEquals(0, geminiCallCount.get());
    }

    @Test
    void rejectsDevelopmentStaticGatewayTokenOnProductionJwtRoute() throws Exception {
        mockMvc.perform(post(AiApiConstants.EXPLANATIONS_PATH)
                        .header(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, "dev-static-secret-must-be-rejected")
                        .header(AiApiConstants.CLOUD_AI_CONSENT_HEADER, "true")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_PAYLOAD))
                .andExpect(status().isUnauthorized());

        assertEquals(0, geminiCallCount.get());
    }

    @Test
    void rejectsDevTokenModeWhenAllowDevTokenModeIsFalseAndPreservesF3ExternalHardLock() {
        AiProperties devModeInProd = new AiProperties();
        devModeInProd.setEnabled(true);
        devModeInProd.setProvider("gemini");
        devModeInProd.getGemini().setApiKey("fake");
        devModeInProd.getGemini().setBaseUrl("http://127.0.0.1:9999");
        devModeInProd.getGemini().setAllowInsecureLoopbackBaseUrl(true);
        devModeInProd.getAuth().setMode("dev_token");
        devModeInProd.getAuth().setAllowDevTokenMode(false);

        String devModeError = GeminiModelValidator.validateHttpServingPolicy(devModeInProd);
        assertNotNull(devModeError);
        assertTrue(devModeError.contains("prohibited"));

        AiProperties externalWithValidJwt = new AiProperties();
        externalWithValidJwt.setEnabled(true);
        externalWithValidJwt.setProvider("gemini");
        externalWithValidJwt.getGemini().setApiKey("fake");
        externalWithValidJwt.getGemini().setBaseUrl("https://generativelanguage.googleapis.com");
        externalWithValidJwt.getAuth().setMode("supabase_jwt");
        externalWithValidJwt.getAuth().setIssuer(TRUSTED_ISSUER);
        externalWithValidJwt.getAuth().setJwksUri(TRUSTED_ISSUER + "/.well-known/jwks.json");
        externalWithValidJwt.getAuth().setAllowedSubjects(OWNER_SUBJECT);

        String f3Error = GeminiModelValidator.validateHttpServingPolicy(externalWithValidJwt);
        assertNotNull(f3Error);
        assertTrue(f3Error.contains("External Gemini inference via HTTP API routes is disabled"));
    }
}
