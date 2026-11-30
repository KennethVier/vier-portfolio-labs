package com.vier.pesopilot.ai.constant;

public final class AiApiConstants {

    public static final String API_V1_PREFIX = "/api/v1/ai";
    public static final String EXPLANATIONS_PATH = API_V1_PREFIX + "/explanations";
    public static final String EXPLANATIONS_STREAM_PATH = API_V1_PREFIX + "/explanations/stream";
    public static final String WORKFLOW_TEMPLATE_ID = "financial-summary-explanation";

    public static final String CLOUD_AI_CONSENT_HEADER = "X-PesoPilot-Cloud-Ai-Consent";
    public static final String GATEWAY_ACCESS_TOKEN_HEADER = "X-PesoPilot-Gateway-Token";
    public static final String AUTHORIZATION_HEADER = "Authorization";
    public static final String IDEMPOTENCY_KEY_HEADER = "X-PesoPilot-Idempotency-Key";

    public static final String AUTH_MODE_SUPABASE_JWT = "supabase_jwt";
    public static final String AUTH_MODE_DEV_TOKEN = "dev_token";

    public static final String QUOTA_STORE_POSTGRES = "postgres";
    public static final String QUOTA_STORE_IN_MEMORY = "in_memory";

    public static final String PROVIDER_GEMINI = "gemini";
    public static final String PROVIDER_UNAVAILABLE = "unavailable";

    private AiApiConstants() {}
}
