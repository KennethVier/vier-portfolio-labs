package com.vier.pesopilot.ai.security;

import com.vier.pesopilot.ai.exception.AiRateLimitException;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AiUsageGuardTest {

    private static final class MutableClock extends Clock {
        private final AtomicReference<Instant> current;

        MutableClock(Instant initial) {
            this.current = new AtomicReference<>(initial);
        }

        void advanceSeconds(long seconds) {
            current.updateAndGet(instant -> instant.plusSeconds(seconds));
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return current.get();
        }
    }

    @Test
    void enforcesPerMinuteRateLimitDailyLimitAndConcurrencyWithSlidingWindowAndRollover() {
        MutableClock clock = new MutableClock(Instant.parse("2026-10-18T10:00:00Z"));
        AiUsageGuard rpmGuard = new AiUsageGuard(2, 10, 2, 16, clock);

        try (AiUsageGuard.Permit ignored1 = rpmGuard.acquire("127.0.0.1")) {
            // 1st request allowed
        }
        try (AiUsageGuard.Permit ignored2 = rpmGuard.acquire("127.0.0.1")) {
            // 2nd request allowed
        }
        assertThrows(AiRateLimitException.class, () -> rpmGuard.acquire("127.0.0.1"));
        assertEquals(2, rpmGuard.currentDailyCount());

        // Advance past 60s window — expired timestamps evicted and client admitted
        // again
        clock.advanceSeconds(61);
        try (AiUsageGuard.Permit ignored3 = rpmGuard.acquire("127.0.0.1")) {
            // Allowed after sliding window expiry
        }
        assertEquals(3, rpmGuard.currentDailyCount());

        // Daily UTC counter resets at UTC midnight rollover
        AiUsageGuard dailyGuard = new AiUsageGuard(10, 1, 2, 16, clock);
        try (AiUsageGuard.Permit ignored = dailyGuard.acquire("client-a")) {
            // 1st daily request allowed
        }
        assertThrows(AiRateLimitException.class, () -> dailyGuard.acquire("client-b"));

        clock.advanceSeconds(24 * 3600);
        try (AiUsageGuard.Permit ignored = dailyGuard.acquire("client-b")) {
            // Allowed on next UTC day
        }
        assertEquals(1, dailyGuard.currentDailyCount());
    }

    @Test
    void evictsExpiredClientKeysAndFailsClosedAtMaxTrackedClientsWithoutEvictingActiveClients() {
        MutableClock clock = new MutableClock(Instant.parse("2026-10-18T10:00:00Z"));
        AiUsageGuard guard = new AiUsageGuard(2, 50, 5, 2, clock);

        try (AiUsageGuard.Permit ignored = guard.acquire("client-1")) {
            // Active client 1
        }
        try (AiUsageGuard.Permit ignored = guard.acquire("client-2")) {
            // Active client 2
        }
        assertEquals(2, guard.trackedClientCount());

        // 3rd distinct client fails closed while both existing clients are active in
        // the window
        assertThrows(AiRateLimitException.class, () -> guard.acquire("client-3"));
        assertEquals(2, guard.trackedClientCount());
        assertEquals(2, guard.currentDailyCount());

        // Existing active client-1 still retains its exact active accounting (2nd
        // request succeeds, 3rd blocked)
        try (AiUsageGuard.Permit ignored = guard.acquire("client-1")) {
            // 2nd request within window allowed
        }
        assertThrows(AiRateLimitException.class, () -> guard.acquire("client-1"));

        // Advance > 60s: expired entries evicted so client-3 can now be tracked cleanly
        clock.advanceSeconds(61);
        try (AiUsageGuard.Permit ignored = guard.acquire("client-3")) {
            // Expired keys evicted on acquire
        }
        assertEquals(1, guard.trackedClientCount());
    }

    @Test
    void atomicAdmissionOrderingDoesNotConsumeQuotaWhenAnotherLimitRejects() {
        MutableClock clock = new MutableClock(Instant.parse("2026-10-18T10:00:00Z"));

        // Concurrency rejection must NOT consume client RPM slot or daily counter
        AiUsageGuard guard = new AiUsageGuard(1, 5, 1, 16, clock);
        try (AiUsageGuard.Permit active = guard.acquire("client-a")) {
            assertThrows(AiRateLimitException.class, () -> guard.acquire("client-b"));
            assertEquals(1, guard.currentDailyCount());
            assertEquals(1, guard.trackedClientCount());
        }
        // Now concurrency permit is released — client-b must still have its full RPM
        // slot available!
        try (AiUsageGuard.Permit afterRelease = guard.acquire("client-b")) {
            assertEquals(2, guard.currentDailyCount());
        }

        // Daily limit rejection must NOT consume client RPM slot
        AiUsageGuard dailyTightGuard = new AiUsageGuard(1, 1, 2, 16, clock);
        try (AiUsageGuard.Permit ignored = dailyTightGuard.acquire("client-x")) {
            // Consumes the 1 daily request
        }
        assertThrows(AiRateLimitException.class, () -> dailyTightGuard.acquire("client-y"));
        assertEquals(1, dailyTightGuard.trackedClientCount());
    }

    @Test
    void releasesSemaphorePermitOnDownstreamExceptionAndHandlesConcurrentAccessSafely() throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-10-18T10:00:00Z"));
        AiUsageGuard guard = new AiUsageGuard(10, 20, 1, 16, clock);

        assertThrows(IllegalStateException.class, () -> {
            try (AiUsageGuard.Permit ignored = guard.acquire("client-err")) {
                throw new IllegalStateException("Simulated downstream failure");
            }
        });

        // Permit must have been released by try-with-resources despite exception
        try (AiUsageGuard.Permit ignored = guard.acquire("client-err")) {
            // Succeeds immediately
        }

        // Multi-threaded concurrent admission check
        AiUsageGuard concurrentGuard = new AiUsageGuard(10, 50, 2, 32, clock);
        ExecutorService executor = Executors.newFixedThreadPool(6);
        try {
            CountDownLatch startLatch = new CountDownLatch(1);
            CountDownLatch holdLatch = new CountDownLatch(1);
            AtomicInteger admitted = new AtomicInteger(0);
            AtomicInteger rejected = new AtomicInteger(0);
            List<Callable<Void>> tasks = new ArrayList<>();

            for (int i = 0; i < 6; i++) {
                final String client = "thread-client-" + i;
                tasks.add(() -> {
                    startLatch.await();
                    try (AiUsageGuard.Permit ignored = concurrentGuard.acquire(client)) {
                        admitted.incrementAndGet();
                        holdLatch.await();
                    } catch (AiRateLimitException ex) {
                        rejected.incrementAndGet();
                    }
                    return null;
                });
            }

            List<Future<Void>> futures = new ArrayList<>();
            for (Callable<Void> task : tasks) {
                futures.add(executor.submit(task));
            }
            startLatch.countDown();
            Thread.sleep(100);
            holdLatch.countDown();
            for (Future<Void> future : futures) {
                future.get();
            }

            assertEquals(2, admitted.get());
            assertEquals(4, rejected.get());
            assertEquals(2, concurrentGuard.currentDailyCount());
        } finally {
            executor.shutdownNow();
        }
    }
}
