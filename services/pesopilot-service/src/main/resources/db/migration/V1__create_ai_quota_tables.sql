-- PesoPilot Personal Finance V1.0 — AI Quota & Spend Accounting Schema
-- Strictly operational quota metadata ONLY.
-- NEVER store financial prompts, generated explanations, transaction records, or personal financial metrics here.

CREATE TABLE IF NOT EXISTS ai_quota_reservations (
    reservation_id          VARCHAR(64) PRIMARY KEY,
    user_subject            VARCHAR(128) NOT NULL,
    idempotency_key         VARCHAR(128),
    model_id                VARCHAR(64) NOT NULL,
    status                  VARCHAR(24) NOT NULL
                            CHECK (status IN ('RESERVED', 'SETTLED', 'FAILED_UNKNOWN')),
    reserved_microdollars   BIGINT NOT NULL CHECK (reserved_microdollars >= 1),
    settled_microdollars    BIGINT CHECK (settled_microdollars IS NULL OR settled_microdollars >= 0),
    prompt_tokens           INTEGER CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
    output_tokens           INTEGER CHECK (output_tokens IS NULL OR output_tokens >= 0),
    thoughts_tokens         INTEGER CHECK (thoughts_tokens IS NULL OR thoughts_tokens >= 0),
    utc_date                DATE NOT NULL,
    utc_month               VARCHAR(7) NOT NULL,
    created_at              TIMESTAMP WITH TIME ZONE NOT NULL,
    expires_at              TIMESTAMP WITH TIME ZONE NOT NULL,
    settled_at              TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_ai_quota_res_user_status
    ON ai_quota_reservations (user_subject, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_ai_quota_res_user_idemp
    ON ai_quota_reservations (user_subject, idempotency_key, created_at);

CREATE TABLE IF NOT EXISTS ai_budget_ledger (
    period_type             VARCHAR(16) NOT NULL CHECK (period_type IN ('DAILY', 'MONTHLY')),
    period_key              VARCHAR(16) NOT NULL,
    reserved_microdollars   BIGINT NOT NULL DEFAULT 0 CHECK (reserved_microdollars >= 0),
    settled_microdollars    BIGINT NOT NULL DEFAULT 0 CHECK (settled_microdollars >= 0),
    request_count           INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
    updated_at              TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (period_type, period_key)
);

CREATE TABLE IF NOT EXISTS ai_user_rate_state (
    user_subject            VARCHAR(128) NOT NULL,
    window_type             VARCHAR(16) NOT NULL CHECK (window_type IN ('MINUTE', 'DAY')),
    window_key              VARCHAR(24) NOT NULL,
    request_count           INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
    updated_at              TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (user_subject, window_type, window_key)
);

CREATE TABLE IF NOT EXISTS ai_user_concurrency_locks (
    user_subject            VARCHAR(128) PRIMARY KEY,
    active_count            INTEGER NOT NULL DEFAULT 0 CHECK (active_count >= 0),
    lock_expires_at         TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at              TIMESTAMP WITH TIME ZONE NOT NULL
);
