package com.vier.pesopilot.ai.quota;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.exception.AiRateLimitException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * PostgreSQL-backed transactional AI quota and spend accounting guard.
 *
 * <p>Guarantees:
 * - Atomic admission, per-user concurrency locking, per-user RPM/daily limits,
 *   global daily/monthly integer microdollar spend ceilings, and short-lived idempotency checks.
 * - Idempotent post-call reservation settlement using provider token usage metadata.
 * - Conservative accounting with NO automatic refund of timeouts or unknown provider outcomes.
 * - Fail-closed (HTTP 503) when quota storage or pricing configuration is unavailable.
 * - Stores ZERO financial prompts, generated explanations, transactions, or personal metrics.
 */
public class PersistentAiQuotaGuard implements AiQuotaGuard {

    private static final Logger LOGGER = LoggerFactory.getLogger(PersistentAiQuotaGuard.class);
    private static final DateTimeFormatter MINUTE_KEY_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm")
            .withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter MONTH_KEY_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM")
            .withZone(ZoneOffset.UTC);

    private final JdbcTemplate jdbcTemplate;
    private final TransactionTemplate transactionTemplate;
    private final AiPricingCatalog pricingCatalog;
    private final AiProperties.Quota quotaConfig;
    private final Clock clock;

    public PersistentAiQuotaGuard(
            JdbcTemplate jdbcTemplate,
            PlatformTransactionManager transactionManager,
            AiPricingCatalog pricingCatalog,
            AiProperties.Quota quotaConfig,
            Clock clock) {
        this.jdbcTemplate = jdbcTemplate;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
        this.transactionTemplate.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        this.pricingCatalog = pricingCatalog;
        this.quotaConfig = quotaConfig;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    @Override
    public AiQuotaReservation reserve(AiQuotaRequest request) {
        if (request == null || request.userSubject() == null || request.userSubject().isBlank()) {
            throw new AiExecutionUnavailableException("Quota subject is unavailable");
        }
        String subject = request.userSubject().trim();
        long reservedMicrodollars = pricingCatalog.estimateConservativeReservationMicrodollars(
                request.modelId(),
                request.thinkingLevel(),
                request.inputTokenBound(),
                request.maxOutputTokens());

        int maxConcurrent = Math.max(1, quotaConfig.getMaxConcurrentPerUser());
        int rpmLimit = Math.max(1, quotaConfig.getRequestsPerMinutePerUser());
        int dailyUserLimit = Math.max(1, quotaConfig.getDailyRequestsPerUser());
        long dailyBudgetCap = Math.max(1L, quotaConfig.getDailyBudgetMicrodollars());
        long monthlyBudgetCap = Math.max(1L, quotaConfig.getMonthlyBudgetMicrodollars());
        long leaseSeconds = Math.max(10L, quotaConfig.getReservationLeaseSeconds());
        long idempotencyWindowSeconds = Math.max(10L, quotaConfig.getIdempotencyWindowSeconds());

        String reservationId = UUID.randomUUID().toString();

        try {
            ReservationRecord record = transactionTemplate.execute(status -> {
                Instant now = clock.instant();
                Timestamp nowTs = Timestamp.from(now);
                Instant expiresAt = now.plusSeconds(leaseSeconds);
                Timestamp expiresTs = Timestamp.from(expiresAt);

                LocalDate utcDate = now.atZone(ZoneOffset.UTC).toLocalDate();
                String dailyKey = utcDate.toString();
                String monthlyKey = MONTH_KEY_FORMAT.format(now);
                String minuteKey = MINUTE_KEY_FORMAT.format(now);

                // 1. Acquire row-level lock on per-user concurrency state
                ensureConcurrencyRow(subject, nowTs);
                ConcurrencyRow concurrency = jdbcTemplate.queryForObject(
                        "SELECT active_count, lock_expires_at FROM ai_user_concurrency_locks WHERE user_subject = ? FOR UPDATE",
                        (rs, rowNum) -> new ConcurrencyRow(
                                rs.getInt("active_count"),
                                rs.getTimestamp("lock_expires_at").toInstant()),
                        subject);

                // 2. Recover any expired stale reservations for this user (NO budget refund)
                int recoveredStale = jdbcTemplate.update(
                        "UPDATE ai_quota_reservations SET status = 'FAILED_UNKNOWN', settled_at = ? "
                                + "WHERE user_subject = ? AND status = 'RESERVED' AND expires_at <= ?",
                        nowTs, subject, nowTs);

                int currentActive = concurrency != null ? concurrency.activeCount() : 0;
                if (recoveredStale > 0) {
                    currentActive = Math.max(0, currentActive - recoveredStale);
                } else if (concurrency != null && currentActive > 0 && !concurrency.lockExpiresAt().isAfter(now)) {
                    currentActive = 0;
                }

                // 3. Enforce short-lived idempotency deduplication before incrementing any counter
                String idempotencyKey = normalizeIdempotencyKey(request.idempotencyKey());
                if (idempotencyKey != null) {
                    Timestamp windowStart = Timestamp.from(now.minusSeconds(idempotencyWindowSeconds));
                    Integer existingDuplicates = jdbcTemplate.queryForObject(
                            "SELECT COUNT(*) FROM ai_quota_reservations "
                                    + "WHERE user_subject = ? AND idempotency_key = ? AND created_at >= ?",
                            Integer.class,
                            subject, idempotencyKey, windowStart);
                    if (existingDuplicates != null && existingDuplicates > 0) {
                        throw new AiRateLimitException(
                                "Duplicate AI request is already in progress or recently processed.");
                    }
                }

                // 4. Enforce per-user concurrency limit
                if (currentActive >= maxConcurrent) {
                    throw new AiRateLimitException(
                            "An AI explanation request is already in progress. Please wait.");
                }

                // 5. Lock and enforce per-user minute & daily request limits
                int minuteCount = lockAndReadUserRate(subject, "MINUTE", minuteKey, nowTs);
                if (minuteCount >= rpmLimit) {
                    throw new AiRateLimitException(
                            "AI rate limit exceeded. Please wait before retrying.");
                }

                int dayCount = lockAndReadUserRate(subject, "DAY", dailyKey, nowTs);
                if (dayCount >= dailyUserLimit) {
                    throw new AiRateLimitException(
                            "Daily AI request limit reached. Please try again tomorrow.");
                }

                // 6. Lock and enforce global daily and monthly integer microdollar budgets
                long dailyCommitted = lockAndReadBudget("DAILY", dailyKey, nowTs);
                if (Math.addExact(dailyCommitted, reservedMicrodollars) > dailyBudgetCap) {
                    throw new AiRateLimitException(
                            "Daily AI service budget reached. Please try again tomorrow.");
                }

                long monthlyCommitted = lockAndReadBudget("MONTHLY", monthlyKey, nowTs);
                if (Math.addExact(monthlyCommitted, reservedMicrodollars) > monthlyBudgetCap) {
                    throw new AiRateLimitException(
                            "Monthly AI service budget reached. Please try again next month.");
                }

                // 7. Atomically commit concurrency lock, user counters, budget ledger, and reservation
                jdbcTemplate.update(
                        "UPDATE ai_user_concurrency_locks SET active_count = ?, lock_expires_at = ?, updated_at = ? "
                                + "WHERE user_subject = ?",
                        currentActive + 1, expiresTs, nowTs, subject);

                jdbcTemplate.update(
                        "UPDATE ai_user_rate_state SET request_count = request_count + 1, updated_at = ? "
                                + "WHERE user_subject = ? AND window_type = ? AND window_key = ?",
                        nowTs, subject, "MINUTE", minuteKey);

                jdbcTemplate.update(
                        "UPDATE ai_user_rate_state SET request_count = request_count + 1, updated_at = ? "
                                + "WHERE user_subject = ? AND window_type = ? AND window_key = ?",
                        nowTs, subject, "DAY", dailyKey);

                jdbcTemplate.update(
                        "UPDATE ai_budget_ledger SET reserved_microdollars = reserved_microdollars + ?, "
                                + "request_count = request_count + 1, updated_at = ? "
                                + "WHERE period_type = ? AND period_key = ?",
                        reservedMicrodollars, nowTs, "DAILY", dailyKey);

                jdbcTemplate.update(
                        "UPDATE ai_budget_ledger SET reserved_microdollars = reserved_microdollars + ?, "
                                + "request_count = request_count + 1, updated_at = ? "
                                + "WHERE period_type = ? AND period_key = ?",
                        reservedMicrodollars, nowTs, "MONTHLY", monthlyKey);

                jdbcTemplate.update(
                        "INSERT INTO ai_quota_reservations "
                                + "(reservation_id, user_subject, idempotency_key, model_id, status, "
                                + "reserved_microdollars, utc_date, utc_month, created_at, expires_at) "
                                + "VALUES (?, ?, ?, ?, 'RESERVED', ?, ?, ?, ?, ?)",
                        reservationId,
                        subject,
                        idempotencyKey,
                        request.modelId(),
                        reservedMicrodollars,
                        Date.valueOf(utcDate),
                        monthlyKey,
                        nowTs,
                        expiresTs);

                return new ReservationRecord(
                        reservationId,
                        subject,
                        request.modelId(),
                        reservedMicrodollars,
                        dailyKey,
                        monthlyKey);
            });

            if (record == null) {
                throw new AiExecutionUnavailableException("AI quota reservation failed");
            }
            return new PersistentReservationHandle(record);
        } catch (AiRateLimitException | AiExecutionUnavailableException ex) {
            throw ex;
        } catch (DataAccessException | TransactionException ex) {
            LOGGER.warn("AI quota database unavailable during reservation type={}", ex.getClass().getSimpleName());
            throw new AiExecutionUnavailableException("AI quota storage is currently unavailable");
        }
    }

    private void ensureConcurrencyRow(String subject, Timestamp nowTs) {
        jdbcTemplate.update(
                "INSERT INTO ai_user_concurrency_locks (user_subject, active_count, lock_expires_at, updated_at) "
                        + "VALUES (?, 0, ?, ?) ON CONFLICT DO NOTHING",
                subject, nowTs, nowTs);
    }

    private int lockAndReadUserRate(String subject, String windowType, String windowKey, Timestamp nowTs) {
        jdbcTemplate.update(
                "INSERT INTO ai_user_rate_state (user_subject, window_type, window_key, request_count, updated_at) "
                        + "VALUES (?, ?, ?, 0, ?) ON CONFLICT DO NOTHING",
                subject, windowType, windowKey, nowTs);
        Integer locked = jdbcTemplate.queryForObject(
                "SELECT request_count FROM ai_user_rate_state "
                        + "WHERE user_subject = ? AND window_type = ? AND window_key = ? FOR UPDATE",
                Integer.class,
                subject, windowType, windowKey);
        return locked != null ? locked : 0;
    }

    private long lockAndReadBudget(String periodType, String periodKey, Timestamp nowTs) {
        jdbcTemplate.update(
                "INSERT INTO ai_budget_ledger (period_type, period_key, reserved_microdollars, settled_microdollars, request_count, updated_at) "
                        + "VALUES (?, ?, 0, 0, 0, ?) ON CONFLICT DO NOTHING",
                periodType, periodKey, nowTs);
        Long locked = jdbcTemplate.queryForObject(
                "SELECT reserved_microdollars FROM ai_budget_ledger "
                        + "WHERE period_type = ? AND period_key = ? FOR UPDATE",
                Long.class,
                periodType, periodKey);
        return locked != null ? locked : 0L;
    }

    private static String normalizeIdempotencyKey(String key) {
        if (key == null || key.isBlank()) {
            return null;
        }
        String trimmed = key.trim();
        return trimmed.length() <= 128 ? trimmed : trimmed.substring(0, 128);
    }

    private record ConcurrencyRow(int activeCount, Instant lockExpiresAt) {
    }

    private record ReservationRecord(
            String reservationId,
            String userSubject,
            String modelId,
            long reservedMicrodollars,
            String dailyKey,
            String monthlyKey) {
    }

    private final class PersistentReservationHandle implements AiQuotaReservation {

        private final ReservationRecord record;
        private final AtomicBoolean finalized = new AtomicBoolean(false);

        PersistentReservationHandle(ReservationRecord record) {
            this.record = record;
        }

        @Override
        public String reservationId() {
            return record.reservationId();
        }

        @Override
        public long reservedMicrodollars() {
            return record.reservedMicrodollars();
        }

        @Override
        public void settleSuccess(Integer promptTokens, Integer outputTokens, Integer thoughtsTokens) {
            if (!finalized.compareAndSet(false, true)) {
                return;
            }
            long settledMicrodollars = pricingCatalog.calculateSettledMicrodollars(
                    record.modelId(),
                    promptTokens,
                    outputTokens,
                    thoughtsTokens,
                    record.reservedMicrodollars());

            try {
                transactionTemplate.executeWithoutResult(status -> {
                    Timestamp nowTs = Timestamp.from(clock.instant());
                    int updated = jdbcTemplate.update(
                            "UPDATE ai_quota_reservations SET status = 'SETTLED', settled_microdollars = ?, "
                                    + "prompt_tokens = ?, output_tokens = ?, thoughts_tokens = ?, settled_at = ? "
                                    + "WHERE reservation_id = ? AND status = 'RESERVED'",
                            settledMicrodollars,
                            promptTokens,
                            outputTokens,
                            thoughtsTokens,
                            nowTs,
                            record.reservationId());

                    if (updated == 1) {
                        long delta = settledMicrodollars - record.reservedMicrodollars();
                        jdbcTemplate.update(
                                "UPDATE ai_budget_ledger "
                                        + "SET reserved_microdollars = CASE WHEN reserved_microdollars + ? < 0 THEN 0 ELSE reserved_microdollars + ? END, "
                                        + "settled_microdollars = settled_microdollars + ?, updated_at = ? "
                                        + "WHERE period_type = 'DAILY' AND period_key = ?",
                                delta, delta, settledMicrodollars, nowTs, record.dailyKey());
                        jdbcTemplate.update(
                                "UPDATE ai_budget_ledger "
                                        + "SET reserved_microdollars = CASE WHEN reserved_microdollars + ? < 0 THEN 0 ELSE reserved_microdollars + ? END, "
                                        + "settled_microdollars = settled_microdollars + ?, updated_at = ? "
                                        + "WHERE period_type = 'MONTHLY' AND period_key = ?",
                                delta, delta, settledMicrodollars, nowTs, record.monthlyKey());
                        releaseConcurrencyLock(record.userSubject(), nowTs);
                    }
                });
            } catch (DataAccessException | TransactionException ex) {
                LOGGER.warn("Failed to settle AI quota reservation id={}; conservative reservation retained",
                        record.reservationId());
            }
        }

        @Override
        public void settleUnknownOutcome() {
            if (!finalized.compareAndSet(false, true)) {
                return;
            }
            try {
                transactionTemplate.executeWithoutResult(status -> {
                    Timestamp nowTs = Timestamp.from(clock.instant());
                    int updated = jdbcTemplate.update(
                            "UPDATE ai_quota_reservations SET status = 'FAILED_UNKNOWN', settled_at = ? "
                                    + "WHERE reservation_id = ? AND status = 'RESERVED'",
                            nowTs,
                            record.reservationId());
                    if (updated == 1) {
                        // Intentionally retain reserved_microdollars in ai_budget_ledger (no automatic refund)
                        releaseConcurrencyLock(record.userSubject(), nowTs);
                    }
                });
            } catch (DataAccessException | TransactionException ex) {
                LOGGER.warn("Failed to finalize unknown-outcome AI reservation id={}; lease expiry will recover lock",
                        record.reservationId());
            }
        }

        @Override
        public void close() {
            if (!finalized.get()) {
                settleUnknownOutcome();
            }
        }

        private void releaseConcurrencyLock(String subject, Timestamp nowTs) {
            jdbcTemplate.update(
                    "UPDATE ai_user_concurrency_locks "
                            + "SET active_count = CASE WHEN active_count > 0 THEN active_count - 1 ELSE 0 END, "
                            + "updated_at = ? WHERE user_subject = ?",
                    nowTs, subject);
        }
    }
}
