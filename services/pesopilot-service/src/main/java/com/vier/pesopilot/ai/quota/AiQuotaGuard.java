package com.vier.pesopilot.ai.quota;

public interface AiQuotaGuard {

    AiQuotaReservation reserve(AiQuotaRequest request);
}
