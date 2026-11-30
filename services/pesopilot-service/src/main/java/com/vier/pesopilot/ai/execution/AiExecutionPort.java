package com.vier.pesopilot.ai.execution;

public interface AiExecutionPort {

    /**
     * Performs early availability, authentication, and consent checks before deep
     * request contract validation and workflow construction.
     */
    default void preflight(AiExecutionMetadata metadata) {
        // Default no-op for test doubles; production ports enforce fail-closed checks.
    }

    AiExecutionResult execute(AiExecutionCommand command);
}
