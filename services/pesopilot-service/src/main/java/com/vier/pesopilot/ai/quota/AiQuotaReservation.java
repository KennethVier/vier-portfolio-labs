package com.vier.pesopilot.ai.quota;

/**
 * Active quota reservation handle.
 *
 * <p>Calling {@link #settleSuccess(Integer, Integer, Integer)} reconciles actual provider
 * token usage and releases the concurrency lock idempotently.
 * Calling {@link #settleUnknownOutcome()} or closing without explicit settlement transitions
 * the reservation to {@code FAILED_UNKNOWN}, retains the conservative reserved budget charge
 * (no automatic refund of potentially billable provider attempts), and releases the concurrency lock.
 */
public interface AiQuotaReservation extends AutoCloseable {

    String reservationId();

    long reservedMicrodollars();

    void settleSuccess(Integer promptTokens, Integer outputTokens, Integer thoughtsTokens);

    void settleUnknownOutcome();

    @Override
    void close();
}
