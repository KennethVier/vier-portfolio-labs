package com.vier.pesopilot.ai.quota;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.exception.AiRateLimitException;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Real PostgreSQL integration verification suite (opt-in via PESOPILOT_REAL_PG_URL).
 *
 * <p>Applies the exact version-controlled V1 + V2 migrations as admin, then runs ALL
 * operational quota tests exclusively as the restricted non-superuser, non-BYPASSRLS
 * backend login role ({@code pesopilot_ai_login} inheriting {@code pesopilot_ai_service}).
 */
@EnabledIfEnvironmentVariable(named = "PESOPILOT_REAL_PG_URL", matches = ".+")
class RealPostgresQuotaAndRlsIntegrationTest {

    private static final String ADMIN_USER = System.getenv().getOrDefault("PESOPILOT_REAL_PG_ADMIN_USER", "postgres");
    private static final String ADMIN_PASS = System.getenv().getOrDefault("PESOPILOT_REAL_PG_ADMIN_PASS", "postgres");
    private static final String PG_URL = System.getenv("PESOPILOT_REAL_PG_URL");
    private static final String APP_LOGIN_USER = "pesopilot_ai_login";
    private static final String APP_LOGIN_PASS = "pesopilot_restricted_pw_123!";
    private static final String ANON_LOGIN_USER = "pesopilot_test_anon";
    private static final String AUTH_LOGIN_USER = "pesopilot_test_authenticated";
    private static final String TEST_SUB = "11111111-1111-4111-8111-111111111111";

    @BeforeAll
    static void applyMigrationsAndConfigureRoles() throws Exception {
        String v1 = new ClassPathResource("db/migration/V1__create_ai_quota_tables.sql")
                .getContentAsString(StandardCharsets.UTF_8);
        String v2 = new ClassPathResource("db/migration/V2__configure_ai_quota_roles_and_rls.sql")
                .getContentAsString(StandardCharsets.UTF_8);

        try (Connection adminConn = DriverManager.getConnection(PG_URL, ADMIN_USER, ADMIN_PASS);
             Statement stmt = adminConn.createStatement()) {
            // Simulate Supabase anon & authenticated roles in disposable PostgreSQL
            stmt.execute("""
                    DO $$
                    BEGIN
                        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                            CREATE ROLE anon NOLOGIN;
                        END IF;
                        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                            CREATE ROLE authenticated NOLOGIN;
                        END IF;
                    END $$;
                    """);

            stmt.execute(v1);
            stmt.execute(v2);

            // Create restricted backend login role (NO superuser, NO BYPASSRLS, NOT table owner)
            stmt.execute("""
                    DO $$
                    BEGIN
                        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pesopilot_ai_login') THEN
                            CREATE ROLE pesopilot_ai_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'pesopilot_restricted_pw_123!' IN ROLE pesopilot_ai_service;
                        END IF;
                        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pesopilot_test_anon') THEN
                            CREATE ROLE pesopilot_test_anon LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'anon_pw' IN ROLE anon;
                        END IF;
                        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pesopilot_test_authenticated') THEN
                            CREATE ROLE pesopilot_test_authenticated LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'auth_pw' IN ROLE authenticated;
                        END IF;
                    END $$;
                    """);
        }
    }

    @AfterEach
    void cleanupTablesAsAdmin() throws Exception {
        try (Connection adminConn = DriverManager.getConnection(PG_URL, ADMIN_USER, ADMIN_PASS);
             Statement stmt = adminConn.createStatement()) {
            stmt.execute("TRUNCATE TABLE ai_quota_reservations, ai_budget_ledger, ai_user_rate_state, ai_user_concurrency_locks");
        }
    }

    private HikariDataSource createRestrictedPool(String poolName) {
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl(PG_URL);
        config.setUsername(APP_LOGIN_USER);
        config.setPassword(APP_LOGIN_PASS);
        config.setMaximumPoolSize(4);
        config.setPoolName(poolName);
        return new HikariDataSource(config);
    }

    private AiProperties.Quota defaultQuota() {
        AiProperties.Quota quota = new AiProperties.Quota();
        quota.setRequestsPerMinutePerUser(3);
        quota.setDailyRequestsPerUser(10);
        quota.setMaxConcurrentPerUser(1);
        quota.setDailyBudgetMicrodollars(100_000L);
        quota.setMonthlyBudgetMicrodollars(1_000_000L);
        quota.setReservationLeaseSeconds(90L);
        quota.setIdempotencyWindowSeconds(300L);
        quota.setPricingConfigured(true);
        return quota;
    }

    @Test
    void verifiesLeastPrivilegeRolesAndRlsDenyUnauthorizedAccess() throws Exception {
        // 1. Verify pesopilot_ai_login is NOT superuser, NOT bypassrls, NOT table owner
        try (Connection adminConn = DriverManager.getConnection(PG_URL, ADMIN_USER, ADMIN_PASS);
             Statement stmt = adminConn.createStatement()) {
            var rs = stmt.executeQuery(
                    "SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = 'pesopilot_ai_login'");
            assertTrue(rs.next());
            assertFalse(rs.getBoolean("rolsuper"));
            assertFalse(rs.getBoolean("rolbypassrls"));
            assertFalse(rs.getBoolean("rolcreaterole"));
            assertFalse(rs.getBoolean("rolcreatedb"));

            var rlsRs = stmt.executeQuery(
                    "SELECT COUNT(*) FROM pg_class WHERE relname IN ('ai_quota_reservations','ai_budget_ledger','ai_user_rate_state','ai_user_concurrency_locks') AND relrowsecurity = true");
            assertTrue(rlsRs.next());
            assertEquals(4, rlsRs.getInt(1));
        }

        // 2. Verify anon and authenticated roles are completely denied on all quota tables
        for (String[] creds : List.of(
                new String[]{ANON_LOGIN_USER, "anon_pw"},
                new String[]{AUTH_LOGIN_USER, "auth_pw"})) {
            try (Connection clientConn = DriverManager.getConnection(PG_URL, creds[0], creds[1]);
                 Statement stmt = clientConn.createStatement()) {
                for (String table : List.of(
                        "ai_quota_reservations", "ai_budget_ledger", "ai_user_rate_state", "ai_user_concurrency_locks")) {
                    assertThrows(SQLException.class, () -> stmt.executeQuery("SELECT * FROM " + table));
                }
            }
        }

        // 3. Verify pesopilot_ai_login CANNOT DELETE, TRUNCATE, or ALTER TABLE
        try (Connection appConn = DriverManager.getConnection(PG_URL, APP_LOGIN_USER, APP_LOGIN_PASS);
             Statement stmt = appConn.createStatement()) {
            assertThrows(SQLException.class, () -> stmt.execute("DELETE FROM ai_quota_reservations"));
            assertThrows(SQLException.class, () -> stmt.execute("TRUNCATE TABLE ai_budget_ledger"));
            assertThrows(SQLException.class, () -> stmt.execute("ALTER TABLE ai_budget_ledger ADD COLUMN evil INT"));
        }
    }

    @Test
    void enforcesConcurrentReservationsAcrossSeparatePoolsAndInstancesUnderRealPostgresRls() throws Exception {
        Clock clock = Clock.fixed(Instant.parse("2026-11-30T12:00:00Z"), ZoneOffset.UTC);
        AiProperties.Quota quota = defaultQuota();
        quota.setRequestsPerMinutePerUser(20);
        quota.setDailyRequestsPerUser(50);
        quota.setMaxConcurrentPerUser(1);

        try (HikariDataSource poolA = createRestrictedPool("instance-a");
             HikariDataSource poolB = createRestrictedPool("instance-b")) {
            PersistentAiQuotaGuard instanceA = new PersistentAiQuotaGuard(
                    new JdbcTemplate(poolA), new DataSourceTransactionManager(poolA),
                    new AiPricingCatalog(true), quota, clock);
            PersistentAiQuotaGuard instanceB = new PersistentAiQuotaGuard(
                    new JdbcTemplate(poolB), new DataSourceTransactionManager(poolB),
                    new AiPricingCatalog(true), quota, clock);

            int threads = 8;
            CountDownLatch startGate = new CountDownLatch(1);
            AtomicInteger admitted = new AtomicInteger(0);
            AtomicInteger rejected = new AtomicInteger(0);
            ExecutorService executor = Executors.newFixedThreadPool(threads);
            List<Future<AiQuotaReservation>> futures = new ArrayList<>();

            for (int i = 0; i < threads; i++) {
                final PersistentAiQuotaGuard target = (i % 2 == 0) ? instanceA : instanceB;
                final String idemp = "race-" + i + "-" + UUID.randomUUID();
                Callable<AiQuotaReservation> task = () -> {
                    startGate.await();
                    try {
                        AiQuotaReservation res = target.reserve(
                                new AiQuotaRequest(TEST_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4000, 2048, idemp));
                        admitted.incrementAndGet();
                        return res;
                    } catch (AiRateLimitException ex) {
                        rejected.incrementAndGet();
                        return null;
                    }
                };
                futures.add(executor.submit(task));
            }

            startGate.countDown();
            List<AiQuotaReservation> handles = new ArrayList<>();
            for (Future<AiQuotaReservation> f : futures) {
                AiQuotaReservation r = f.get();
                if (r != null) {
                    handles.add(r);
                }
            }
            executor.shutdownNow();

            assertEquals(1, admitted.get(), "Exactly one concurrent reservation must win across instances");
            assertEquals(threads - 1, rejected.get(), "All other concurrent reservations must be rejected");

            // Idempotent settlement twice
            AiQuotaReservation winner = handles.get(0);
            winner.settleSuccess(1000, 200, 0);
            winner.settleSuccess(1000, 200, 0);

            JdbcTemplate appJdbc = new JdbcTemplate(poolA);
            Long settled = appJdbc.queryForObject(
                    "SELECT settled_microdollars FROM ai_budget_ledger WHERE period_type = 'DAILY'", Long.class);
            Integer activeAfter = appJdbc.queryForObject(
                    "SELECT active_count FROM ai_user_concurrency_locks WHERE user_subject = ?", Integer.class, TEST_SUB);
            assertEquals(800L, settled);
            assertEquals(0, activeAfter);
        }
    }

    @Test
    void enforcesBudgetsRestartPersistenceLeaseRecoveryUnknownOutcomesAndFailClosedOnRealPostgres() {
        Instant t0 = Instant.parse("2026-11-30T12:00:00Z");
        AiProperties.Quota quota = defaultQuota();
        quota.setRequestsPerMinutePerUser(10);
        quota.setDailyRequestsPerUser(2);
        quota.setDailyBudgetMicrodollars(30_000L);
        quota.setMonthlyBudgetMicrodollars(100_000L);
        quota.setReservationLeaseSeconds(30L);

        // 1. Instance 1 reserves and simulates crashed/unsettled lease (no close)
        long leakedReserved;
        try (HikariDataSource pool1 = createRestrictedPool("restart-1")) {
            PersistentAiQuotaGuard guard1 = new PersistentAiQuotaGuard(
                    new JdbcTemplate(pool1), new DataSourceTransactionManager(pool1),
                    new AiPricingCatalog(true), quota, Clock.fixed(t0, ZoneOffset.UTC));
            AiQuotaReservation leaked = guard1.reserve(
                    new AiQuotaRequest(TEST_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4000, 2048, "leaked-1"));
            leakedReserved = leaked.reservedMicrodollars();
            // Duplicate idempotency key immediately rejected
            assertThrows(AiRateLimitException.class, () -> guard1.reserve(
                    new AiQuotaRequest(TEST_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4000, 2048, "leaked-1")));
        }

        // 2. Instance 2 after restart AND after lease expiry (t0 + 45s):
        //    - Recovers stale lease as FAILED_UNKNOWN WITHOUT refunding leakedReserved
        //    - Allows 2nd daily request, then rejects 3rd (dailyRequestsPerUser=2 persisted across restart!)
        try (HikariDataSource pool2 = createRestrictedPool("restart-2")) {
            PersistentAiQuotaGuard guard2 = new PersistentAiQuotaGuard(
                    new JdbcTemplate(pool2), new DataSourceTransactionManager(pool2),
                    new AiPricingCatalog(true), quota, Clock.fixed(t0.plusSeconds(45), ZoneOffset.UTC));

            try (AiQuotaReservation r2 = guard2.reserve(
                    new AiQuotaRequest(TEST_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4000, 2048, "unknown-2"))) {
                // Unknown outcome on close() -> retains reserved budget, no refund
            }

            JdbcTemplate jdbc2 = new JdbcTemplate(pool2);
            Long dailyReserved = jdbc2.queryForObject(
                    "SELECT reserved_microdollars FROM ai_budget_ledger WHERE period_type = 'DAILY'", Long.class);
            assertEquals(leakedReserved * 2L, dailyReserved);

            // 3rd request hits persisted daily user limit
            assertThrows(AiRateLimitException.class, () -> guard2.reserve(
                    new AiQuotaRequest(TEST_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4000, 2048, "req-3")));
        }

        // 3. Fail-closed when database pool is closed / unavailable
        HikariDataSource closedPool = createRestrictedPool("closed-pool");
        PersistentAiQuotaGuard closedGuard = new PersistentAiQuotaGuard(
                new JdbcTemplate(closedPool), new DataSourceTransactionManager(closedPool),
                new AiPricingCatalog(true), quota, Clock.fixed(t0, ZoneOffset.UTC));
        closedPool.close();
        assertThrows(AiExecutionUnavailableException.class, () -> closedGuard.reserve(
                new AiQuotaRequest(TEST_SUB, "gemini-3.5-flash-lite", "MINIMAL", 4000, 2048, "down-1")));
    }
}
