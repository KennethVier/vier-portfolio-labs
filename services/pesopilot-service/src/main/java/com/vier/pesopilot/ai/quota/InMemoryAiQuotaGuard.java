package com.vier.pesopilot.ai.quota;

import com.vier.pesopilot.ai.security.AiUsageGuard;

import java.util.UUID;

/**
 * In-memory quota guard adapter wrapping {@link AiUsageGuard}.
 * Intended exclusively for local development and unit tests; NOT a persistent billing cap.
 */
public class InMemoryAiQuotaGuard implements AiQuotaGuard {

    private final AiUsageGuard usageGuard;

    public InMemoryAiQuotaGuard(AiUsageGuard usageGuard) {
        this.usageGuard = usageGuard;
    }

    @Override
    public AiQuotaReservation reserve(AiQuotaRequest request) {
        String key = request != null ? request.userSubject() : "unknown";
        AiUsageGuard.Permit permit = usageGuard.acquire(key);
        String reservationId = UUID.randomUUID().toString();
        return new AiQuotaReservation() {
            @Override
            public String reservationId() {
                return reservationId;
            }

            @Override
            public long reservedMicrodollars() {
                return 0L;
            }

            @Override
            public void settleSuccess(Integer promptTokens, Integer outputTokens, Integer thoughtsTokens) {
                permit.close();
            }

            @Override
            public void settleUnknownOutcome() {
                permit.close();
            }

            @Override
            public void close() {
                permit.close();
            }
        };
    }
}
