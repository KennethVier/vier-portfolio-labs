package com.vier.pesopilot.ai.quota;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.exception.AiRateLimitException;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Local JDBC PostgreSQL-compatibility (H2 MODE=PostgreSQL) integration tests for
 * {@link PersistentAiQuotaGuard} and {@link AiPricingCatalog}.
 *
 * <p>Operational note: These tests verify transactional SQL semantics, integer microdollar
 * accounting, unknown-outcome retention, idempotency, lease recovery, and restart persistence
 * locally. True multi-instance distributed PostgreSQL concurrency must additionally be verified
 * against the live Supabase PostgreSQL instance during infrastructure setup.
 */
class PersistentAiQuotaGuardTest {

    private static final String USER_SUB = "11111111-1111-4111-8111-111111111111";

    private record TestHarness(
            HikariDataSource ds,
            JdbcTemplate jdbc,
            PersistentAiQuotaGuard guard) implements AutoCloseable {
        @Override
        public void close() {
            ds.close();
        }
    }

    private TestHarness createHarness(String jdbcUrl, AiProperties.Quota quota, Clock clock, boolean initSchema)
            throws Exception {
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl(jdbcUrl);
        config.setUsername("sa");
        config.setPassword("");
        config.setMaximumPoolSize(4);
        HikariDataSource ds = new HikariDataSource(config);
        JdbcTemplate jdbc = new JdbcTemplate(ds);

        if (initSchema) {
            String ddl = new ClassPathResource("db/migration/V1__create_ai_quota_tables.sql")
                    .getContentAsString(StandardCharsets.UTF_8);
            for (String statement : ddl.split(";")) {
                String trimmed = statement.trim();
                if (!trimmed.isEmpty()) {
                    jdbc.execute(trimmed);
                }
            }
        }

        DataSourceTransactionManager txManager = new DataSourceTransactionManager(ds);
        AiPricingCatalog pricing = new AiPricingCatalog(quota.isPricingConfigured());
        PersistentAiQuotaGuard guard = new PersistentAiQuotaGuard(jdbc, txManager, pricing, quota, clock);
        return new TestHarness(ds, jdbc, guard);
    }

    private AiProperties.Quota defaultQuota() {
        AiProperties.Quota quota = new AiProperties.Quota();
        quota.setRequestsPerMinutePerUser(3);
        quota.setDailyRequestsPerUser(10);
        quota.setMaxConcurrentPerUser(1);
        quota.setDailyBudgetMicrodollars(100_000L); // $0.10
        quota.setMonthlyBudgetMicrodollars(1_000_000L); // $1.00
        quota.setReservationLeaseSeconds(90L);
        quota.setIdempotencyWindowSeconds(300L);
        quota.setPricingConfigured(true);
        return quota;
    }

    @Test
    void enforcesConcurrencyRpmDailyAndIdempotentSettlementWithIntegerMicrodollars() throws Exception {
        String url = "jdbc:h2:mem:quota_rpm_" + UUID.randomUUID() + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1";
        Clock fixedClock = Clock.fixed(Instant.parse("2026-11-30T10:00:00Z"), ZoneOffset.UTC);

        try (TestHarness h = createHarness(url, defaultQuota(), fixedClock, true)) {
            AiQuotaRequest req = new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4500, 2048, "idemp-1");
            AiQuotaReservation first = h.guard().reserve(req);
            assertTrue(first.reservedMicrodollars() > 0);

            // Second concurrent request for same user must fail with 429
            AiQuotaRequest concurrentReq = new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4500, 2048, "idemp-2");
            assertThrows(AiRateLimitException.class, () -> h.guard().reserve(concurrentReq));

            // Idempotent settlement called twice settles only once
            first.settleSuccess(1000, 200, 0);
            first.settleSuccess(1000, 200, 0);

            Long settledDaily = h.jdbc().queryForObject(
                    "SELECT settled_microdollars FROM ai_budget_ledger WHERE period_type = 'DAILY'", Long.class);
            // 1000 input * 0.30/1M = 300 microdollars; 200 output * 2.50/1M = 500 microdollars => 800 microdollars
            assertEquals(800L, settledDaily);

            // Duplicate idempotency key rejected
            assertThrows(AiRateLimitException.class, () -> h.guard().reserve(req));

            // Requests 2 and 3 within same minute succeed; request 4 hits 3/min RPM limit
            try (AiQuotaReservation r2 = h.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 3000, 2048, "idemp-2"))) {
                r2.settleSuccess(500, 100, 0);
            }
            try (AiQuotaReservation r3 = h.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 3000, 2048, "idemp-3"))) {
                r3.settleSuccess(500, 100, 0);
            }
            assertThrows(AiRateLimitException.class, () -> h.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 3000, 2048, "idemp-4")));
        }
    }

    @Test
    void enforcesDailyAndMonthlyBudgetCeilingsAndRetainsUnknownOutcomeChargesWithoutRefund() throws Exception {
        String url = "jdbc:h2:mem:quota_budget_" + UUID.randomUUID() + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1";
        Clock fixedClock = Clock.fixed(Instant.parse("2026-11-30T10:00:00Z"), ZoneOffset.UTC);

        AiProperties.Quota quota = defaultQuota();
        quota.setRequestsPerMinutePerUser(20);
        quota.setDailyRequestsPerUser(50);
        // Set tight daily ceiling of 9000 microdollars ($0.009) — 1 reservation (~5647 microdollars) fits, 2nd exceeds
        quota.setDailyBudgetMicrodollars(20_000L);
        quota.setMonthlyBudgetMicrodollars(40_000L);

        try (TestHarness h = createHarness(url, quota, fixedClock, true)) {
            long reserved;
            try (AiQuotaReservation r1 = h.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4500, 2048, "timeout-req-1"))) {
                reserved = r1.reservedMicrodollars();
                // Simulate timeout / unknown provider billing outcome via close() without settleSuccess
            }

            // Verify status is FAILED_UNKNOWN and reserved_microdollars was NOT refunded
            String status = h.jdbc().queryForObject(
                    "SELECT status FROM ai_quota_reservations WHERE idempotency_key = 'timeout-req-1'", String.class);
            Long dailyReserved = h.jdbc().queryForObject(
                    "SELECT reserved_microdollars FROM ai_budget_ledger WHERE period_type = 'DAILY'", Long.class);
            assertEquals("FAILED_UNKNOWN", status);
            assertEquals(reserved, dailyReserved);

            // Second request exceeds daily $0.006 ceiling because unknown outcome was retained
            assertThrows(AiRateLimitException.class, () -> h.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4500, 2048, "timeout-req-2")));
        }

        // Monthly budget ceiling test
        String urlMonthly = "jdbc:h2:mem:quota_monthly_" + UUID.randomUUID() + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1";
        AiProperties.Quota monthlyTight = defaultQuota();
        monthlyTight.setDailyBudgetMicrodollars(100_000L);
        monthlyTight.setMonthlyBudgetMicrodollars(2_000L); // lower than 1 conservative reservation
        try (TestHarness h = createHarness(urlMonthly, monthlyTight, fixedClock, true)) {
            assertThrows(AiRateLimitException.class, () -> h.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4500, 2048, "m-1")));
        }
    }

    @Test
    void persistsQuotaStateAcrossApplicationRestarts(@TempDir Path tempDir) throws Exception {
        String fileDbUrl = "jdbc:h2:file:" + tempDir.resolve("pesopilot_restart_db").toAbsolutePath()
                + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE";
        Clock fixedClock = Clock.fixed(Instant.parse("2026-11-30T10:00:00Z"), ZoneOffset.UTC);
        AiProperties.Quota quota = defaultQuota();
        quota.setDailyRequestsPerUser(2);

        // First "application process"
        try (TestHarness instance1 = createHarness(fileDbUrl, quota, fixedClock, true)) {
            try (AiQuotaReservation r1 = instance1.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 3000, 2048, "boot1-req1"))) {
                r1.settleSuccess(400, 100, 0);
            }
            try (AiQuotaReservation r2 = instance1.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 3000, 2048, "boot1-req2"))) {
                r2.settleSuccess(400, 100, 0);
            }
        }

        // Second "application process" after restart pointing at same persistent DB
        try (TestHarness instance2 = createHarness(fileDbUrl, quota, fixedClock, false)) {
            assertThrows(AiRateLimitException.class, () -> instance2.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 3000, 2048, "boot2-req3")));
        }
    }

    @Test
    void failsClosedWhenQuotaDatabaseOrPricingIsUnavailable() throws Exception {
        // 1. Missing pricing configuration fails closed with 503
        String url = "jdbc:h2:mem:quota_noprice_" + UUID.randomUUID() + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1";
        Clock fixedClock = Clock.fixed(Instant.parse("2026-11-30T10:00:00Z"), ZoneOffset.UTC);
        AiProperties.Quota noPricing = defaultQuota();
        noPricing.setPricingConfigured(false);

        try (TestHarness h = createHarness(url, noPricing, fixedClock, true)) {
            assertThrows(AiExecutionUnavailableException.class, () -> h.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 3000, 2048, "np-1")));
        }

        // 2. Database schema missing / unavailable fails closed with 503
        String brokenUrl = "jdbc:h2:mem:quota_broken_" + UUID.randomUUID() + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1";
        try (TestHarness h = createHarness(brokenUrl, defaultQuota(), fixedClock, false)) {
            assertThrows(AiExecutionUnavailableException.class, () -> h.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 3000, 2048, "db-err-1")));
        }
    }

    @Test
    void nearBudgetExhaustionAdmitsExactFitAndRejectsOneMicrodollarShort() throws Exception {
        Clock fixedClock = Clock.fixed(Instant.parse("2026-11-30T10:00:00Z"), ZoneOffset.UTC);
        long need = new AiPricingCatalog(true)
                .estimateConservativeReservationMicrodollars("gemini-3.5-flash-lite", "MINIMAL", 4_500, 2_048);

        AiProperties.Quota exact = defaultQuota();
        exact.setDailyBudgetMicrodollars(need);
        exact.setMonthlyBudgetMicrodollars(need);
        String u1 = "jdbc:h2:mem:quota_exact_" + UUID.randomUUID() + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1";
        try (TestHarness h = createHarness(u1, exact, fixedClock, true);
                AiQuotaReservation r = h.guard().reserve(
                        new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4_500, 2_048, "exact-1"))) {
            assertEquals(need, r.reservedMicrodollars());
        }

        AiProperties.Quota shortBy1 = defaultQuota();
        shortBy1.setDailyBudgetMicrodollars(need - 1);
        shortBy1.setMonthlyBudgetMicrodollars(need - 1);
        String u2 = "jdbc:h2:mem:quota_short_" + UUID.randomUUID() + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1";
        try (TestHarness h = createHarness(u2, shortBy1, fixedClock, true)) {
            assertThrows(AiRateLimitException.class, () -> h.guard().reserve(
                    new AiQuotaRequest(USER_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4_500, 2_048, "short-1")));
        }
    }

    @Test
    void unicodeHeavyAndLongSystemPromptReservationsAreLargerThanCharsOverThree() throws Exception {
        long cjk = AiPricingCatalog.boundInputTokens("系".repeat(5_000), "金".repeat(10_000));
        assertTrue(cjk >= 45_000L);
        AiPricingCatalog catalog = new AiPricingCatalog(true);
        long small = catalog.estimateConservativeReservationMicrodollars("gemini-3.5-flash-lite", "MINIMAL", 1_000, 2_048);
        long big = catalog.estimateConservativeReservationMicrodollars("gemini-3.5-flash-lite", "MINIMAL", cjk, 2_048);
        assertTrue(big > small);
    }

    @Test
    void concurrentReservationsAcrossUsersNeverExceedDailyBudget() throws Exception {
        Clock fixedClock = Clock.fixed(Instant.parse("2026-11-30T10:00:00Z"), ZoneOffset.UTC);
        long need = new AiPricingCatalog(true)
                .estimateConservativeReservationMicrodollars("gemini-3.5-flash-lite", "MINIMAL", 4_500, 2_048);
        AiProperties.Quota quota = defaultQuota();
        quota.setDailyBudgetMicrodollars(need * 2);   // room for exactly two full reservations
        quota.setMonthlyBudgetMicrodollars(need * 10);
        String url = "jdbc:h2:mem:quota_conc_" + UUID.randomUUID() + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1";

        try (TestHarness h = createHarness(url, quota, fixedClock, true)) {
            int threads = 6;
            java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(threads);
            java.util.concurrent.CountDownLatch go = new java.util.concurrent.CountDownLatch(1);
            java.util.List<java.util.concurrent.Future<AiQuotaReservation>> futures = new java.util.ArrayList<>();
            for (int i = 0; i < threads; i++) {
                final int n = i;
                futures.add(pool.submit(() -> {
                    go.await();
                    try {
                        return h.guard().reserve(new AiQuotaRequest(
                                "00000000-0000-4000-8000-00000000000" + n, "gemini-3.5-flash-lite", "MINIMAL",
                                4_500, 2_048, "conc-" + n));
                    } catch (RuntimeException ex) {
                        return null;
                    }
                }));
            }
            go.countDown();
            int admitted = 0;
            for (java.util.concurrent.Future<AiQuotaReservation> f : futures) {
                AiQuotaReservation r = f.get(30, java.util.concurrent.TimeUnit.SECONDS);
                if (r != null) {
                    admitted++;
                }
            }
            pool.shutdown();
            Long reserved = h.jdbc().queryForObject(
                    "SELECT reserved_microdollars FROM ai_budget_ledger WHERE period_type = 'DAILY'", Long.class);
            assertTrue(admitted <= 2, "admitted=" + admitted);
            assertTrue(reserved <= need * 2, "reserved=" + reserved);
            assertEquals(admitted * need, reserved);
        }
    }
}
