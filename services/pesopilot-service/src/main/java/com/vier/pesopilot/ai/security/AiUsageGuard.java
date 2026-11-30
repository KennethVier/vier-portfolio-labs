package com.vier.pesopilot.ai.security;

import com.vier.pesopilot.ai.exception.AiRateLimitException;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Semaphore;

/**
 * Bounded in-memory AI usage guard providing per-client sliding-window RPM
 * limiting,
 * global daily request budgeting, bounded client-key tracking, and concurrency
 * limiting.
 *
 * <p>
 * Important operational scope: These limits are volatile, single-JVM-process
 * controls.
 * Counters reset on JVM restart, Render sleep/redeploy, and multiply across
 * horizontal
 * instances. Client IP keying is subject to reverse-proxy topology. They are
 * abuse-reduction
 * guardrails and NOT a guaranteed monetary billing cap.
 */
public class AiUsageGuard {

    private final int requestsPerMinute;
    private final int dailyRequestLimit;
    private final int maxTrackedClients;
    private final Semaphore concurrencySemaphore;
    private final Clock clock;

    private final Object admissionLock = new Object();
    private final Map<String, Deque<Instant>> clientWindowMap = new LinkedHashMap<>();
    private LocalDate currentUtcDate;
    private int dailyCount = 0;

    public AiUsageGuard(
            int requestsPerMinute,
            int dailyRequestLimit,
            int maxConcurrentRequests,
            Clock clock) {
        this(requestsPerMinute, dailyRequestLimit, maxConcurrentRequests, 256, clock);
    }

    public AiUsageGuard(
            int requestsPerMinute,
            int dailyRequestLimit,
            int maxConcurrentRequests,
            int maxTrackedClients,
            Clock clock) {
        this.requestsPerMinute = Math.max(1, requestsPerMinute);
        this.dailyRequestLimit = Math.max(1, dailyRequestLimit);
        this.maxTrackedClients = Math.max(1, maxTrackedClients);
        this.concurrencySemaphore = new Semaphore(Math.max(1, maxConcurrentRequests), true);
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.currentUtcDate = LocalDate.now(this.clock.withZone(ZoneOffset.UTC));
    }

    public Permit acquire(String clientKey) {
        String key = (clientKey == null || clientKey.isBlank()) ? "unknown" : clientKey.trim();

        synchronized (admissionLock) {
            Instant now = clock.instant();
            Instant cutoff = now.minusSeconds(60);

            // 1. Evict expired timestamps and remove idle client buckets while preserving
            // active accounting
            evictExpiredEntriesLocked(cutoff);

            // 2. Roll over daily UTC counter when date advances
            LocalDate todayUtc = now.atZone(ZoneOffset.UTC).toLocalDate();
            if (!todayUtc.equals(currentUtcDate)) {
                currentUtcDate = todayUtc;
                dailyCount = 0;
            }

            // 3. Validate ALL admission constraints BEFORE mutating any quota counter or
            // acquiring semaphore
            Deque<Instant> timestamps = clientWindowMap.get(key);
            if (timestamps == null && clientWindowMap.size() >= maxTrackedClients) {
                throw new AiRateLimitException("AI usage tracker capacity reached. Please try again shortly.");
            }
            if (timestamps != null && timestamps.size() >= requestsPerMinute) {
                throw new AiRateLimitException("AI rate limit exceeded. Please wait before retrying.");
            }
            if (dailyCount >= dailyRequestLimit) {
                throw new AiRateLimitException("Daily AI usage limit reached. Please try again tomorrow.");
            }
            if (!concurrencySemaphore.tryAcquire()) {
                throw new AiRateLimitException("AI service is busy. Please try again shortly.");
            }

            // 4. All checks passed atomically — commit quota state
            if (timestamps == null) {
                timestamps = new ArrayDeque<>();
                clientWindowMap.put(key, timestamps);
            }
            timestamps.addLast(now);
            dailyCount += 1;

            return new Permit(concurrencySemaphore);
        }
    }

    int trackedClientCount() {
        synchronized (admissionLock) {
            return clientWindowMap.size();
        }
    }

    int currentDailyCount() {
        synchronized (admissionLock) {
            return dailyCount;
        }
    }

    private void evictExpiredEntriesLocked(Instant cutoff) {
        Iterator<Map.Entry<String, Deque<Instant>>> iterator = clientWindowMap.entrySet().iterator();
        while (iterator.hasNext()) {
            Map.Entry<String, Deque<Instant>> entry = iterator.next();
            Deque<Instant> deque = entry.getValue();
            while (!deque.isEmpty() && !deque.peekFirst().isAfter(cutoff)) {
                deque.pollFirst();
            }
            if (deque.isEmpty()) {
                iterator.remove();
            }
        }
    }

    public static final class Permit implements AutoCloseable {
        private final Semaphore semaphore;
        private boolean released = false;

        Permit(Semaphore semaphore) {
            this.semaphore = semaphore;
        }

        @Override
        public void close() {
            if (!released) {
                released = true;
                semaphore.release();
            }
        }
    }
}
