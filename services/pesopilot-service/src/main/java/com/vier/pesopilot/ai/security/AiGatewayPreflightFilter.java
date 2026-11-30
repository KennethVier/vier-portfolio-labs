package com.vier.pesopilot.ai.security;

import com.vier.pesopilot.ai.config.AiProperties;
import com.vier.pesopilot.ai.constant.AiApiConstants;
import com.vier.pesopilot.ai.exception.AiConsentRequiredException;
import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.exception.AiForbiddenException;
import com.vier.pesopilot.ai.exception.AiPayloadTooLargeException;
import com.vier.pesopilot.ai.exception.AiUnauthorizedException;
import com.vier.pesopilot.ai.execution.AiExecutionMetadata;
import com.vier.pesopilot.ai.execution.AiExecutionPort;
import com.vier.pesopilot.common.response.ApiResponse;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

/**
 * Enforces declared and actual byte-counted request size bounds (including
 * chunked and
 * unknown Content-Length requests), service availability, gateway access token
 * authentication,
 * and explicit cloud consent BEFORE JSON body parsing and deep DTO validation
 * on
 * POST /api/v1/ai/explanations (D-4).
 */
@Component
public class AiGatewayPreflightFilter extends OncePerRequestFilter {

    private static final Logger LOGGER = LoggerFactory.getLogger(AiGatewayPreflightFilter.class);
    private static final String PAYLOAD_TOO_LARGE_MESSAGE = "AI request payload exceeds maximum allowed size";
    private static final int READ_CHUNK_BYTES = 4096;

    private final AiExecutionPort executionPort;
    private final AiProperties aiProperties;
    private final ObjectMapper objectMapper;

    public AiGatewayPreflightFilter(
            AiExecutionPort executionPort,
            AiProperties aiProperties,
            ObjectMapper objectMapper) {
        this.executionPort = executionPort;
        this.aiProperties = aiProperties;
        this.objectMapper = objectMapper;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!"POST".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        String path = request.getRequestURI();
        return !AiApiConstants.EXPLANATIONS_PATH.equals(path);
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {
        // Prevent shared HTTP caches and service workers from caching AI gateway responses
        response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
        response.setHeader("Pragma", "no-cache");
        response.setHeader("Expires", "0");

        int maxRequestBytes = resolveMaxRequestBytes();

        // 1. Fast-fail on declared Content-Length without reading body bytes
        long declaredLength = request.getContentLengthLong();
        if (declaredLength > maxRequestBytes) {
            LOGGER.warn("Oversized AI request payload rejected early via Content-Length");
            writeFailure(response, HttpStatus.valueOf(413), PAYLOAD_TOO_LARGE_MESSAGE);
            return;
        }

        // 2. Enforce availability, gateway auth, and explicit consent BEFORE reading
        // body bytes
        AiExecutionMetadata metadata = new AiExecutionMetadata(
                request.getHeader(AiApiConstants.CLOUD_AI_CONSENT_HEADER),
                request.getHeader(AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER),
                request.getRemoteAddr() != null ? request.getRemoteAddr() : "unknown",
                request.getHeader(AiApiConstants.AUTHORIZATION_HEADER),
                request.getHeader(AiApiConstants.IDEMPOTENCY_KEY_HEADER));

        try {
            executionPort.preflight(metadata);
        } catch (AiExecutionUnavailableException ex) {
            LOGGER.warn("AI execution service unavailable");
            writeFailure(response, HttpStatus.SERVICE_UNAVAILABLE, ex.getMessage());
            return;
        } catch (AiUnauthorizedException ex) {
            LOGGER.warn("Unauthorized AI gateway request rejected");
            writeFailure(response, HttpStatus.UNAUTHORIZED, ex.getMessage());
            return;
        } catch (AiForbiddenException ex) {
            LOGGER.warn("Forbidden AI gateway request rejected");
            writeFailure(response, HttpStatus.FORBIDDEN, ex.getMessage());
            return;
        } catch (AiConsentRequiredException ex) {
            LOGGER.warn("Cloud AI request rejected due to missing or invalid consent");
            writeFailure(response, HttpStatus.FORBIDDEN, ex.getMessage());
            return;
        }

        // 3. Enforce actual received byte count (handles Transfer-Encoding: chunked and
        // Content-Length: -1)
        // without ever buffering more than maxRequestBytes.
        byte[] boundedBody;
        try {
            boundedBody = readBoundedBody(request.getInputStream(), maxRequestBytes);
        } catch (AiPayloadTooLargeException ex) {
            LOGGER.warn("Oversized AI request payload rejected during bounded stream read");
            writeFailure(response, HttpStatus.valueOf(413), PAYLOAD_TOO_LARGE_MESSAGE);
            return;
        }

        filterChain.doFilter(new BoundedBodyHttpServletRequest(request, boundedBody), response);
    }

    private int resolveMaxRequestBytes() {
        int configured = aiProperties != null ? aiProperties.getLimits().getMaxRequestBytes() : 65536;
        return Math.max(1, configured);
    }

    static byte[] readBoundedBody(InputStream inputStream, int maxBytes) throws IOException {
        if (inputStream == null) {
            return new byte[0];
        }
        ByteArrayOutputStream buffer = new ByteArrayOutputStream(Math.min(maxBytes, READ_CHUNK_BYTES));
        byte[] chunk = new byte[Math.min(READ_CHUNK_BYTES, Math.max(256, maxBytes))];
        int totalRead = 0;

        while (true) {
            int remainingAllowed = maxBytes - totalRead;
            int toRead = Math.min(chunk.length, remainingAllowed + 1);
            int read = inputStream.read(chunk, 0, toRead);
            if (read == -1) {
                break;
            }
            if (totalRead + read > maxBytes) {
                throw new AiPayloadTooLargeException(PAYLOAD_TOO_LARGE_MESSAGE);
            }
            buffer.write(chunk, 0, read);
            totalRead += read;
        }

        return buffer.toByteArray();
    }

    private void writeFailure(HttpServletResponse response, HttpStatus status, String message) throws IOException {
        response.setStatus(status.value());
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.getWriter().write(objectMapper.writeValueAsString(ApiResponse.failure(message)));
    }

    private static final class BoundedBodyHttpServletRequest extends HttpServletRequestWrapper {
        private final byte[] body;

        BoundedBodyHttpServletRequest(HttpServletRequest request, byte[] body) {
            super(request);
            this.body = body;
        }

        @Override
        public int getContentLength() {
            return body.length;
        }

        @Override
        public long getContentLengthLong() {
            return body.length;
        }

        @Override
        public ServletInputStream getInputStream() {
            ByteArrayInputStream bais = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override
                public boolean isFinished() {
                    return bais.available() == 0;
                }

                @Override
                public boolean isReady() {
                    return true;
                }

                @Override
                public void setReadListener(ReadListener readListener) {
                    // Synchronous bounded stream
                }

                @Override
                public int read() {
                    return bais.read();
                }

                @Override
                public int read(byte[] b, int off, int len) {
                    return bais.read(b, off, len);
                }
            };
        }

        @Override
        public BufferedReader getReader() {
            String encoding = getCharacterEncoding();
            Charset charset = encoding != null ? Charset.forName(encoding) : StandardCharsets.UTF_8;
            return new BufferedReader(new InputStreamReader(getInputStream(), charset));
        }
    }
}
