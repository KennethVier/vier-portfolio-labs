package com.vier.pesopilot.ai.execution;

import com.vier.pesopilot.ai.dto.context.AiPromptContextDto;

public record AiExecutionCommand(
        String requestId,
        String workflowTemplateId,
        AiPromptContextDto context,
        AiExecutionMetadata metadata) {
    public AiExecutionCommand(
            String requestId,
            String workflowTemplateId,
            AiPromptContextDto context) {
        this(requestId, workflowTemplateId, context, AiExecutionMetadata.empty());
    }

    public AiExecutionCommand {
        metadata = metadata != null ? metadata : AiExecutionMetadata.empty();
    }
}
