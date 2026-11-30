package com.vier.pesopilot.ai.quota;

import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;

/**
 * Fail-closed quota guard wired when persistent quota storage is required
 * but its datasource or pricing configuration is unavailable.
 */
public class FailClosedAiQuotaGuard implements AiQuotaGuard {

    private final String reason;

    public FailClosedAiQuotaGuard(String reason) {
        this.reason = reason != null ? reason : "AI quota storage is unavailable";
    }

    @Override
    public AiQuotaReservation reserve(AiQuotaRequest request) {
        throw new AiExecutionUnavailableException(reason);
    }
}
