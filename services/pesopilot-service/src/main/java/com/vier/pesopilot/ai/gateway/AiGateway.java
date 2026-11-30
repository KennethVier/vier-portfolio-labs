package com.vier.pesopilot.ai.gateway;

import com.vier.pesopilot.ai.dto.AiExplanationRequest;
import com.vier.pesopilot.ai.dto.AiExplanationResponse;
import com.vier.pesopilot.ai.execution.AiExecutionMetadata;

public interface AiGateway {

    AiExplanationResponse generateExplanation(AiExplanationRequest request);

    default AiExplanationResponse generateExplanation(
            AiExplanationRequest request,
            AiExecutionMetadata metadata
    ) {
        return generateExplanation(request);
    }
}
