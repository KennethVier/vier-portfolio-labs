package com.vier.pesopilot.common.exception;

import com.vier.pesopilot.ai.exception.AiApiException;
import com.vier.pesopilot.ai.exception.AiConsentRequiredException;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.exception.AiForbiddenException;
import com.vier.pesopilot.ai.exception.AiGuardrailViolationException;
import com.vier.pesopilot.ai.exception.AiPayloadTooLargeException;
import com.vier.pesopilot.ai.exception.AiProviderException;
import com.vier.pesopilot.ai.exception.AiProviderTimeoutException;
import com.vier.pesopilot.ai.exception.AiRateLimitException;
import com.vier.pesopilot.ai.exception.AiSyntheticModeViolationException;
import com.vier.pesopilot.ai.exception.AiUnauthorizedException;
import com.vier.pesopilot.ai.exception.AiValidationException;
import com.vier.pesopilot.common.response.ApiResponse;
import jakarta.validation.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger LOGGER = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiResponse<Void>> handleMethodArgumentNotValid(
            MethodArgumentNotValidException exception
    ) {
        LOGGER.warn("Request validation failed");
        String message = exception.getBindingResult().getFieldErrors().stream()
                .findFirst()
                .map(error -> error.getField() + " " + error.getDefaultMessage())
                .orElse("Validation failed");

        return ResponseEntity
                .status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.failure(message));
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<ApiResponse<Void>> handleConstraintViolation(
            ConstraintViolationException exception
    ) {
        LOGGER.warn("Constraint validation failed");

        return ResponseEntity
                .status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.failure("Validation failed"));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> handleUnreadableMessage(
            HttpMessageNotReadableException exception
    ) {
        Throwable cursor = exception;
        while (cursor != null) {
            if (cursor instanceof AiPayloadTooLargeException tooLarge) {
                LOGGER.warn("Oversized AI request payload rejected during message read");
                return ResponseEntity
                        .status(HttpStatus.valueOf(413))
                        .body(ApiResponse.failure(tooLarge.getMessage()));
            }
            cursor = cursor.getCause();
        }
        LOGGER.warn("Request body could not be read");

        return ResponseEntity
                .status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.failure("Invalid request body"));
    }

    @ExceptionHandler(AiValidationException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiValidationException(
            AiValidationException exception
    ) {
        LOGGER.warn("AI request contract validation failed");

        return ResponseEntity
                .status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiUnauthorizedException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiUnauthorized(
            AiUnauthorizedException exception
    ) {
        LOGGER.warn("Unauthorized AI gateway request rejected");

        return ResponseEntity
                .status(HttpStatus.UNAUTHORIZED)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiForbiddenException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiForbidden(
            AiForbiddenException exception
    ) {
        LOGGER.warn("Forbidden AI gateway request rejected");

        return ResponseEntity
                .status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiConsentRequiredException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiConsentRequired(
            AiConsentRequiredException exception
    ) {
        LOGGER.warn("Cloud AI request rejected due to missing or invalid consent");

        return ResponseEntity
                .status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiSyntheticModeViolationException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiSyntheticModeViolation(
            AiSyntheticModeViolationException exception
    ) {
        LOGGER.warn("AI request rejected by synthetic-only evaluation enforcement");

        return ResponseEntity
                .status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiPayloadTooLargeException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiPayloadTooLarge(
            AiPayloadTooLargeException exception
    ) {
        LOGGER.warn("Oversized AI request payload rejected");

        return ResponseEntity
                .status(HttpStatus.valueOf(413))
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiGuardrailViolationException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiGuardrailViolation(
            AiGuardrailViolationException exception
    ) {
        LOGGER.warn("AI request or response rejected by safety guardrails");

        return ResponseEntity
                .status(HttpStatus.valueOf(422))
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiRateLimitException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiRateLimit(
            AiRateLimitException exception
    ) {
        LOGGER.warn("AI usage limit exceeded");

        return ResponseEntity
                .status(HttpStatus.TOO_MANY_REQUESTS)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiProviderException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiProviderException(
            AiProviderException exception
    ) {
        LOGGER.warn("AI provider returned an invalid or incomplete response");

        return ResponseEntity
                .status(HttpStatus.BAD_GATEWAY)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiProviderTimeoutException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiProviderTimeout(
            AiProviderTimeoutException exception
    ) {
        LOGGER.warn("AI provider request timed out");

        return ResponseEntity
                .status(HttpStatus.GATEWAY_TIMEOUT)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiExecutionUnavailableException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiExecutionUnavailable(
            AiExecutionUnavailableException exception
    ) {
        LOGGER.warn("AI execution service unavailable");

        return ResponseEntity
                .status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(AiApiException.class)
    public ResponseEntity<ApiResponse<Void>> handleAiApiException(
            AiApiException exception
    ) {
        LOGGER.error("AI API internal error");

        return ResponseEntity
                .status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResponse.failure("AI processing error"));
    }

    @ExceptionHandler(BusinessException.class)
    public ResponseEntity<ApiResponse<Void>> handleBusinessException(
            BusinessException exception
    ) {
        LOGGER.warn("Business exception: {}", exception.getMessage());

        return ResponseEntity
                .status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.failure(exception.getMessage()));
    }

    @ExceptionHandler(org.springframework.web.servlet.resource.NoResourceFoundException.class)
    public ResponseEntity<ApiResponse<Void>> handleNoResourceFound(
            org.springframework.web.servlet.resource.NoResourceFoundException exception
    ) {
        return ResponseEntity
                .status(HttpStatus.NOT_FOUND)
                .body(ApiResponse.failure("Resource not found"));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> handleUnexpectedException(Exception exception) {
        LOGGER.error("Unexpected exception", exception);

        return ResponseEntity
                .status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResponse.failure("Unexpected error"));
    }
}
