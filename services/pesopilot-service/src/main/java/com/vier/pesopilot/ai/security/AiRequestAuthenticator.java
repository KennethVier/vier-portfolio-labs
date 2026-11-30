package com.vier.pesopilot.ai.security;

import com.vier.pesopilot.ai.execution.AiExecutionMetadata;

public interface AiRequestAuthenticator {

    VerifiedAiPrincipal authenticate(AiExecutionMetadata metadata);
}
