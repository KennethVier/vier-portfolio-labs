package com.vier.pesopilot.config;

import com.vier.pesopilot.ai.constant.AiApiConstants;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.Arrays;

@Configuration
public class CorsConfig {

    @Value("${app.cors.frontend-origin:http://localhost:5173}")
    private String frontendOrigin;

    @Bean
    public WebMvcConfigurer corsConfigurer() {
        String[] allowedOrigins = Arrays.stream(frontendOrigin.split(","))
                .map(String::trim)
                .filter(origin -> !origin.isEmpty())
                .toArray(String[]::new);

        return new WebMvcConfigurer() {
            @Override
            public void addCorsMappings(CorsRegistry registry) {
                registry.addMapping("/api/**")
                        .allowedOrigins(allowedOrigins)
                        .allowedMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
                        .allowedHeaders(
                                "Content-Type",
                                "Accept",
                                AiApiConstants.AUTHORIZATION_HEADER,
                                AiApiConstants.CLOUD_AI_CONSENT_HEADER,
                                AiApiConstants.GATEWAY_ACCESS_TOKEN_HEADER,
                                AiApiConstants.IDEMPOTENCY_KEY_HEADER);
            }
        };
    }
}
