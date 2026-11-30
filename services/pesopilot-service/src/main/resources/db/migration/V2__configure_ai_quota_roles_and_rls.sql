-- PesoPilot Personal Finance V1.0 — Supabase PostgreSQL Least-Privilege Roles & RLS
-- Apply this migration in the dedicated PesoPilot Personal Supabase PostgreSQL database
-- after V1__create_ai_quota_tables.sql.
--
-- Guarantees:
-- 1. PUBLIC, anonymous (anon), and ordinary authenticated Supabase clients have ZERO privileges
--    and ZERO RLS policies on quota tables (default-deny).
-- 2. Dedicated backend group role (pesopilot_ai_service) receives ONLY least-privilege
--    SELECT, INSERT, UPDATE grants (no DELETE, TRUNCATE, DDL, BYPASSRLS, superuser, or ownership).
-- 3. Narrowly scoped RLS policies explicitly authorize ONLY pesopilot_ai_service for
--    SELECT, INSERT, and UPDATE operations on operational quota tables (no DELETE policy).
-- 4. Operational login role (created separately during Supabase setup) inherits pesopilot_ai_service
--    and cannot delete rows, truncate tables, alter schema, or escalate privileges.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pesopilot_ai_service') THEN
        CREATE ROLE pesopilot_ai_service NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    END IF;
END
$$;

-- Revoke all default/public/client access
REVOKE ALL ON TABLE ai_quota_reservations FROM PUBLIC;
REVOKE ALL ON TABLE ai_budget_ledger FROM PUBLIC;
REVOKE ALL ON TABLE ai_user_rate_state FROM PUBLIC;
REVOKE ALL ON TABLE ai_user_concurrency_locks FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE ai_quota_reservations FROM anon;
        REVOKE ALL ON TABLE ai_budget_ledger FROM anon;
        REVOKE ALL ON TABLE ai_user_rate_state FROM anon;
        REVOKE ALL ON TABLE ai_user_concurrency_locks FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE ai_quota_reservations FROM authenticated;
        REVOKE ALL ON TABLE ai_budget_ledger FROM authenticated;
        REVOKE ALL ON TABLE ai_user_rate_state FROM authenticated;
        REVOKE ALL ON TABLE ai_user_concurrency_locks FROM authenticated;
    END IF;
END
$$;

-- Enable Row Level Security (default-deny for PUBLIC, anon, authenticated, and any unlisted role)
ALTER TABLE ai_quota_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_budget_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_user_rate_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_user_concurrency_locks ENABLE ROW LEVEL SECURITY;

-- Grant least-privilege DML only to backend quota service role (no DELETE or TRUNCATE)
GRANT USAGE ON SCHEMA public TO pesopilot_ai_service;
GRANT SELECT, INSERT, UPDATE ON TABLE ai_quota_reservations TO pesopilot_ai_service;
GRANT SELECT, INSERT, UPDATE ON TABLE ai_budget_ledger TO pesopilot_ai_service;
GRANT SELECT, INSERT, UPDATE ON TABLE ai_user_rate_state TO pesopilot_ai_service;
GRANT SELECT, INSERT, UPDATE ON TABLE ai_user_concurrency_locks TO pesopilot_ai_service;

-- Narrowly scoped RLS policies exclusively for pesopilot_ai_service (SELECT, INSERT, UPDATE only; NO DELETE)
-- Idempotent DROP IF EXISTS before CREATE so re-running migration is safe.

DROP POLICY IF EXISTS pesopilot_ai_res_select ON ai_quota_reservations;
DROP POLICY IF EXISTS pesopilot_ai_res_insert ON ai_quota_reservations;
DROP POLICY IF EXISTS pesopilot_ai_res_update ON ai_quota_reservations;

CREATE POLICY pesopilot_ai_res_select ON ai_quota_reservations
    FOR SELECT TO pesopilot_ai_service
    USING (true);

CREATE POLICY pesopilot_ai_res_insert ON ai_quota_reservations
    FOR INSERT TO pesopilot_ai_service
    WITH CHECK (status = 'RESERVED' AND reserved_microdollars >= 1);

CREATE POLICY pesopilot_ai_res_update ON ai_quota_reservations
    FOR UPDATE TO pesopilot_ai_service
    USING (status = 'RESERVED')
    WITH CHECK (status IN ('SETTLED', 'FAILED_UNKNOWN') AND reserved_microdollars >= 1);

DROP POLICY IF EXISTS pesopilot_ai_budget_select ON ai_budget_ledger;
DROP POLICY IF EXISTS pesopilot_ai_budget_insert ON ai_budget_ledger;
DROP POLICY IF EXISTS pesopilot_ai_budget_update ON ai_budget_ledger;

CREATE POLICY pesopilot_ai_budget_select ON ai_budget_ledger
    FOR SELECT TO pesopilot_ai_service
    USING (true);

CREATE POLICY pesopilot_ai_budget_insert ON ai_budget_ledger
    FOR INSERT TO pesopilot_ai_service
    WITH CHECK (
        period_type IN ('DAILY', 'MONTHLY')
        AND reserved_microdollars >= 0
        AND settled_microdollars >= 0
        AND request_count >= 0
    );

CREATE POLICY pesopilot_ai_budget_update ON ai_budget_ledger
    FOR UPDATE TO pesopilot_ai_service
    USING (period_type IN ('DAILY', 'MONTHLY'))
    WITH CHECK (
        period_type IN ('DAILY', 'MONTHLY')
        AND reserved_microdollars >= 0
        AND settled_microdollars >= 0
        AND request_count >= 0
    );

DROP POLICY IF EXISTS pesopilot_ai_rate_select ON ai_user_rate_state;
DROP POLICY IF EXISTS pesopilot_ai_rate_insert ON ai_user_rate_state;
DROP POLICY IF EXISTS pesopilot_ai_rate_update ON ai_user_rate_state;

CREATE POLICY pesopilot_ai_rate_select ON ai_user_rate_state
    FOR SELECT TO pesopilot_ai_service
    USING (true);

CREATE POLICY pesopilot_ai_rate_insert ON ai_user_rate_state
    FOR INSERT TO pesopilot_ai_service
    WITH CHECK (window_type IN ('MINUTE', 'DAY') AND request_count >= 0);

CREATE POLICY pesopilot_ai_rate_update ON ai_user_rate_state
    FOR UPDATE TO pesopilot_ai_service
    USING (window_type IN ('MINUTE', 'DAY'))
    WITH CHECK (window_type IN ('MINUTE', 'DAY') AND request_count >= 0);

DROP POLICY IF EXISTS pesopilot_ai_conc_select ON ai_user_concurrency_locks;
DROP POLICY IF EXISTS pesopilot_ai_conc_insert ON ai_user_concurrency_locks;
DROP POLICY IF EXISTS pesopilot_ai_conc_update ON ai_user_concurrency_locks;

CREATE POLICY pesopilot_ai_conc_select ON ai_user_concurrency_locks
    FOR SELECT TO pesopilot_ai_service
    USING (true);

CREATE POLICY pesopilot_ai_conc_insert ON ai_user_concurrency_locks
    FOR INSERT TO pesopilot_ai_service
    WITH CHECK (active_count >= 0);

CREATE POLICY pesopilot_ai_conc_update ON ai_user_concurrency_locks
    FOR UPDATE TO pesopilot_ai_service
    USING (active_count >= 0)
    WITH CHECK (active_count >= 0);
