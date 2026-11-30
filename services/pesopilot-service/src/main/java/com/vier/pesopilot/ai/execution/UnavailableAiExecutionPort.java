package com.vier.pesopilot.ai.execution;

import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;

public class UnavailableAiExecutionPort implements AiExecutionPort {

    private final String reason;

    public UnavailableAiExecutionPort() {
        this("AI execution service is currently unavailable");
    }

    public UnavailableAiExecutionPort(String reason) {
        this.reason = (reason != null && !reason.isBlank())
                ? reason
                : "AI execution service is currently unavailable";
    }

    @Override
    public void preflight(AiExecutionMetadata metadata) {
        throw new AiExecutionUnavailableException(reason);
    }

    @Override
    public AiExecutionResult execute(AiExecutionCommand command) {
        throw new AiExecutionUnavailableException(reason);
    }
}
