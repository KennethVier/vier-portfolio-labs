package com.vier.pesopilot.ai.controller;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.dto.AiExplanationRequest;
import com.vier.pesopilot.ai.dto.AiExplanationResponse;
import com.vier.pesopilot.ai.exception.AiPayloadTooLargeException;
import com.vier.pesopilot.ai.execution.AiExecutionMetadata;
import com.vier.pesopilot.ai.gateway.AiGateway;
import com.vier.pesopilot.common.response.ApiResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(AiApiConstants.EXPLANATIONS_PATH)
public class AiExplanationController {

    private final AiGateway aiGateway;
    private final AiProperties aiProperties;

    public AiExplanationController(AiGateway aiGateway, AiProperties aiProperties) {
        this.aiGateway = aiGateway;
        this.aiProperties = aiProperties;
    }

    @PostMapping
    public ApiResponse<AiExplanationResponse> explain(
            @Valid @RequestBody AiExplanationRequest request,
            @RequestHeader(value = AiApiConstants.CLOUD_AI_CONSENT_HEADER, required = false) String cloudAiConsent,
            @RequestHeader(value = AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER, required = false) String gatewayToken,
            @RequestHeader(value = AiApiConstants.AUTHORIZATION_HEADER, required = false) String authorizationHeader,
            @RequestHeader(value = AiApiConstants.IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            HttpServletRequest servletRequest) {
        int maxRequestBytes = aiProperties != null ? aiProperties.getLimits().getMaxRequestBytes() : 65536;
        if (servletRequest != null && servletRequest.getContentLengthLong() > maxRequestBytes) {
            throw new AiPayloadTooLargeException("AI request payload exceeds maximum allowed size");
        }

        String clientKey = servletRequest != null && servletRequest.getRemoteAddr() != null
                ? servletRequest.getRemoteAddr()
                : "unknown";
        AiExecutionMetadata metadata = new AiExecutionMetadata(
                cloudAiConsent,
                gatewayToken,
                clientKey,
                authorizationHeader,
                idempotencyKey);
        AiExplanationResponse response = aiGateway.generateExplanation(request, metadata);
        return ApiResponse.success("Success", response);
    }
}
