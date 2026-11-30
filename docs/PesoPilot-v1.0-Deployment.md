 Deployment

Version: 1.0

Status: Approved Draft

Derived From:

* 00-source-of-truth.md
* 04-frontend-architecture.md
* 05-backend-architecture.md

---

# Purpose

This document defines how PesoPilot should be deployed during MVP development and production.

---

# Deployment Philosophy

Frontend:

```txt
Primary Application
```

Backend:

```txt
Supporting Service
```

The application should continue functioning even if backend AI services are unavailable.

---

# Environments

Supported:

```txt
Local
Development
Production
```

---

# Local Development

Frontend:

```bash
npm install
npm run dev
```

Expected:

```txt
http://localhost:5173
```

---

Backend:

```bash
mvn spring-boot:run
```

Expected:

```txt
http://localhost:8080
```

---

# Frontend Deployment

Platform:

```txt
Vercel
```

Responsibilities:

```txt
React Application
Static Assets
```

---

# Backend Deployment

Platform:

```txt
Render
```

Responsibilities:

```txt
AI Services
Forecast Services
Summary Services
Categorization Services
```

---

# Environment Variables

Frontend:

```txt
# Browser-exposed (safe public origin ONLY — omit for local same-origin dev proxy)
VITE_API_BASE_URL=

# Optional Supabase Auth (Dedicated PesoPilot Personal project — Google OAuth PKCE for Cloud AI ONLY)
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=

# Node-side local Vite development proxy ONLY (NOT VITE_*; never bundled, never active in build/preview/production)
PESOPILOT_DEV_GATEWAY_TOKEN=
PESOPILOT_DEV_BACKEND_ORIGIN=http://127.0.0.1:8080
```

Convention:
- For **local development**, keep `VITE_API_BASE_URL` unset so browser requests stay same-origin (`http://127.0.0.1:5173/api/v1/ai/explanations`), routed through the loopback-only Vite dev middleware (`devAiProxy.js`, `apply: 'serve'`) which enforces exact normalized loopback `Host`/`Origin` agreement and `Sec-Fetch-Site: same-origin`, strips untrusted caller gateway token headers, fails closed (`503`) if `PESOPILOT_DEV_GATEWAY_TOKEN` is unset, injects `X-PesoPilot-Gateway-Token` strictly on the Node server side, rejects upstream 3xx redirects (`502`), streams upstream responses up to a 131,072-byte cap (`502`), and enforces a 25-second total deadline covering headers and body (`504`).
- For **production**, `VITE_API_BASE_URL` is set to the backend origin without a trailing `/api` suffix (`client.js` automatically strips any legacy trailing `/api` suffix). The Vite dev proxy is strictly unavailable in `vite build`, `vite preview`, and production Vercel deployments.
- Never place `GEMINI_API_KEY`, `AI_GATEWAY_ACCESS_TOKEN`, or `PESOPILOT_DEV_GATEWAY_TOKEN` in `VITE_*` variables, frontend source, browser storage, or bundles.

---

Backend:

```txt
FRONTEND_ORIGIN=http://localhost:5173

# Emergency kill switch & pre-acceptance synthetic gate (both fail-closed by default)
AI_ENABLED=false
AI_SYNTHETIC_ONLY=true
AI_PROVIDER=unavailable

# Google Gemini REST API (Server-Side Only — official HTTPS Google host enforced)
GEMINI_API_KEY=
# Benchmark-selected default: gemini-3.5-flash-lite (MINIMAL)
# Supported configurable alternative: gemini-4-hydrogen (LOW)
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_API_BASE_URL=https://generativelanguage.googleapis.com
GEMINI_CONNECT_TIMEOUT_MS=5000
GEMINI_READ_TIMEOUT_MS=20000
GEMINI_MAX_OUTPUT_TOKENS=2048
# Model-aware UPPERCASE REST enum:
#   gemini-3.5-flash-lite: MINIMAL, LOW, MEDIUM, HIGH (default MINIMAL)
#   gemini-4-hydrogen:     LOW, MEDIUM, HIGH, XHIGH (MINIMAL unsupported)
GEMINI_THINKING_LEVEL=MINIMAL
# Note: temperature/top_p/top_k are deprecated for Gemini 3.5+/4 models and omitted by GeminiProviderAdapter

# Production Supabase JWT Authentication (default; dev_token prohibited unless AI_ALLOW_DEV_TOKEN_MODE=true)
AI_AUTH_MODE=supabase_jwt
AI_ALLOW_DEV_TOKEN_MODE=false
SUPABASE_JWT_ISSUER=
SUPABASE_JWKS_URI=
SUPABASE_JWT_AUDIENCE=authenticated
SUPABASE_JWT_ALLOWED_ALGORITHMS=ES256,RS256
AI_ALLOWED_SUBJECTS=
SUPABASE_JWT_CLOCK_SKEW_SECONDS=30

# Persistent PostgreSQL Quota & Integer Microdollar Spend Enforcement
AI_QUOTA_STORE=postgres
AI_QUOTA_DB_URL=
AI_QUOTA_DB_USERNAME=
AI_QUOTA_DB_PASSWORD=
AI_QUOTA_RPM_PER_USER=3
AI_QUOTA_DAILY_PER_USER=10
AI_QUOTA_MAX_CONCURRENT_PER_USER=1
AI_QUOTA_DAILY_BUDGET_MICRODOLLARS=100000
AI_QUOTA_MONTHLY_BUDGET_MICRODOLLARS=1000000
AI_QUOTA_RESERVATION_LEASE_SECONDS=90
AI_QUOTA_IDEMPOTENCY_WINDOW_SECONDS=300
AI_QUOTA_PRICING_CONFIGURED=true

# Dev-Only Local Gateway Access Token (strictly isolated to dev_token mode)
AI_REQUIRE_ACCESS_TOKEN=true
AI_GATEWAY_ACCESS_TOKEN=
AI_RATE_LIMIT_RPM=10
AI_DAILY_REQUEST_LIMIT=100
AI_MAX_CONCURRENT_REQUESTS=4
AI_MAX_TRACKED_CLIENTS=256
AI_MAX_REQUEST_BYTES=65536
AI_MAX_CONTEXT_CHARS=24000
AI_MAX_RESPONSE_CHARS=5000
```

Operational caveats & execution mode separation (`F-3`):
- **1. Normal web application (`PesoPilotServiceApplication`):** External Gemini destinations (`generativelanguage.googleapis.com` or any non-loopback URI) are **unconditionally disabled** on all HTTP API routes (`UnavailableAiExecutionPort`, HTTP `503`) regardless of `AI_ENABLED`, `AI_SYNTHETIC_ONLY`, `AI_REQUIRE_ACCESS_TOKEN`, `FRONTEND_ORIGIN`, `server.address`, client IP, `Host` headers, reverse-proxy topology, or forwarding headers. CORS origins, loopback client addresses, and forwarded headers are never relied upon as proof of privacy.
- **2. Mocked local browser UAT & automated tests:** Explicitly controlled loopback mocked providers (`http://127.0.0.1:<port>` with test-only `app.ai.gemini.allow-insecure-loopback-base-url=true`) remain available for integration suites and mocked local browser UAT via the loopback Vite dev proxy (`devAiProxy.js`).
- **3. Standalone synthetic live benchmark (`SyntheticBenchmarkCli`):** Authorized live comparison of `gemini-4-hydrogen` vs `gemini-3.5-flash-lite` runs exclusively through the non-web CLI entry point (`WebApplicationType.NONE` — zero HTTP server or listening socket, never started by the web app, requires explicit `--run-synthetic-benchmark`, supports `--dry-run`, and executes strictly against server-owned `SyntheticFixtureCatalog` scenarios `S1`–`S8`).
- **4. Future production-authorized AI inference:** Enabling external Gemini inference on HTTP routes requires separate approval and implementation of production user/gateway authentication, distributed quota/billing enforcement (since `AiUsageGuard` is a volatile single-JVM abuse control, not a guaranteed monetary billing cap), Tier 1 paid billing/non-training verification, and F-4 (`MEDIUM` deferral) dependency hardening.

See `services/pesopilot-service/.env.example` and `apps/pesopilot-web/.env.example` for safe templates. Only configure variables that are actively used.

---

# CORS

Backend must allow:

```txt
Frontend Origin
```

Example:

```txt
https://pesopilot.vercel.app
```

---

# Health Endpoint

Required:

```txt
GET /api/health
```

Used by:

```txt
Frontend
Render
Monitoring
```

Response:

```json
{
  "success": true,
  "message": "UP"
}
```

---

# Build Requirements

Frontend Build:

```bash
npm run build
```

Must complete without warnings or errors.

---

Backend Build:

```bash
mvn clean package
```

Must complete successfully.

---

# Production Checklist

Frontend:

```txt
✓ Build succeeds
✓ Environment variables configured
✓ Routing works
✓ Error states tested
✓ Dashboard loads
```

Backend:

```txt
✓ Build succeeds
✓ Health endpoint works
✓ Validation works
✓ Exception handling works
✓ AI services tested
```

---

# Monitoring

Track:

```txt
Availability
Response Time
Error Rate
```

Do not track:

```txt
Financial Records
Expense History
Income History
Savings History
```

---

# Backup Strategy

MVP:

```txt
Manual Export
Future Phase
```

Not implemented during MVP.

---

# MVP Deployment Success

Deployment is considered successful when:

```txt
Frontend available on Vercel

Backend available on Render

Health endpoint operational

Dashboard operational

AI features functional

Offline mode functional
```

---

# Dedicated PesoPilot Personal Supabase & Google OAuth Setup Guide

> **Isolation requirement:** Create a **dedicated Supabase project** exclusively for PesoPilot Personal Finance V1.0. Never share a Supabase project, database, OAuth client, or credentials with PesoPilot Business V2. Local Dexie.js financial records remain strictly on-device and are never synchronized to Supabase.

## 1. Provision Dedicated Personal Finance Supabase Project
1. Create a new Supabase project dedicated to PesoPilot Personal Finance V1.0 (note its `<personal-project-ref>` and region).
2. Confirm asymmetric JWT signing keys (`ES256` or `RS256`) are active and publicly reachable at:
   - Issuer (`SUPABASE_JWT_ISSUER`): `https://<personal-project-ref>.supabase.co/auth/v1`
   - JWKS URI (`SUPABASE_JWKS_URI`): `https://<personal-project-ref>.supabase.co/auth/v1/.well-known/jwks.json`
   - Audience (`SUPABASE_JWT_AUDIENCE`): `authenticated`
   - Permitted algorithms (`SUPABASE_JWT_ALLOWED_ALGORITHMS`): `ES256,RS256`

## 2. Configure Google OAuth (PKCE) & Exact Redirect URLs
1. In Google Cloud Console -> **APIs & Services -> Credentials**, create an **OAuth 2.0 Client ID (Web application)** for PesoPilot Personal.
2. Add the exact Supabase callback as an **Authorized redirect URI**:
   - `https://<personal-project-ref>.supabase.co/auth/v1/callback`
3. In Supabase Dashboard -> **Authentication -> Providers -> Google**, enable Google and configure the Client ID and Client Secret.
4. In Supabase Dashboard -> **Authentication -> URL Configuration**:
   - **Site URL:** `https://<production-vercel-domain>`
   - **Additional Redirect URLs:**
     - `https://<production-vercel-domain>/insights`
     - `https://<production-vercel-domain>/settings`
     - `http://localhost:5173/insights` (local dev only)
     - `http://localhost:5173/settings` (local dev only)
5. Frontend `supabaseClient.js` enforces `flowType: 'pkce'`, `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: true`, and never requests offline Google refresh tokens or persists `provider_token`.

## 3. Apply Quota Migrations & Create Restricted Backend Login Role
1. In Supabase SQL Editor (running as migration admin), execute:
   - `services/pesopilot-service/src/main/resources/db/migration/V1__create_ai_quota_tables.sql`
   - `services/pesopilot-service/src/main/resources/db/migration/V2__configure_ai_quota_roles_and_rls.sql`
2. Create the dedicated least-privilege backend login role (no superuser, no `BYPASSRLS`, no table ownership, no `DELETE`/`TRUNCATE`/DDL):
   ```sql
   CREATE ROLE pesopilot_ai_login
       LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
       PASSWORD '<generate-strong-random-password>'
       IN ROLE pesopilot_ai_service;
   ```
3. Verify RLS is enabled on all four quota tables and that `anon`/`authenticated` have zero table privileges and zero policies.

## 4. Secure JDBC Connectivity & Supabase Session Pooler (IPv4)
- **TLS enforcement:** Always require TLS (`sslmode=require`, or `sslmode=verify-full&sslrootcert=<path-to-supabase-ca-crt>` when mounting the Supabase root CA bundle on Render).
- **Direct IPv6 connection (only if host supports IPv6):**
  - `AI_QUOTA_DB_URL=jdbc:postgresql://db.<personal-project-ref>.supabase.co:5432/postgres?sslmode=require`
  - `AI_QUOTA_DB_USERNAME=pesopilot_ai_login`
- **Supabase Session Pooler (recommended for Render IPv4 connectivity — supports transactions and `SELECT ... FOR UPDATE`):**
  - `AI_QUOTA_DB_URL=jdbc:postgresql://aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=<absolute-path-to-prod-ca-2021.crt>`
  - `AI_QUOTA_DB_USERNAME=pesopilot_ai_login.<personal-project-ref>`
  - `AI_QUOTA_DB_PASSWORD=<password-from-step-3>`
  - Official Supabase root CA certificate: `https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt`
  - *(Use Session Pooler port `5432`, NOT Transaction Pooler port `6543` unless `prepareThreshold=0` is explicitly configured.)*

## 5. Enroll Owner Subject UUID & Set Environment Variables
1. Sign in once with Google through the Personal Finance Supabase project, open **Authentication -> Users**, and copy the immutable `User UID` (`sub` UUID).
2. **Render Docker Web Service (`pesopilot-service`, Singapore region, Free compute, root directory `services/pesopilot-service`, branch `master`, Secret File `/etc/secrets/prod-ca-2021.crt`, Health Check Path `/api/health`):**
   - `FRONTEND_ORIGIN=https://peso-pilot-three.vercel.app`
   - `AI_ENABLED=false` *(keep `false` until owner authorizes live production activation)*
   - `AI_ALLOW_PRODUCTION_EXTERNAL_INFERENCE=false` *(ADR-015 fail-closed activation gate; keep `false` by default)*
   - `AI_SYNTHETIC_ONLY=true` *(independent safety control; keep `true` until Tier 1+ billing & non-training evidence is confirmed)*
   - `AI_PROVIDER=gemini`
   - `GEMINI_API_KEY=<SECRET_RENDER_ENV>`
   - `GEMINI_MODEL=gemini-3.5-flash-lite`
   - `GEMINI_THINKING_LEVEL=MINIMAL`
   - `GEMINI_MAX_OUTPUT_TOKENS=2048`
   - `GEMINI_API_BASE_URL=https://generativelanguage.googleapis.com`
   - `AI_AUTH_MODE=supabase_jwt`
   - `AI_ALLOW_DEV_TOKEN_MODE=false`
   - `SUPABASE_JWT_ISSUER=https://tuhxxptutymzxkrthdre.supabase.co/auth/v1`
   - `SUPABASE_JWKS_URI=https://tuhxxptutymzxkrthdre.supabase.co/auth/v1/.well-known/jwks.json`
   - `SUPABASE_JWT_AUDIENCE=authenticated`
   - `SUPABASE_JWT_ALLOWED_ALGORITHMS=ES256,RS256`
   - `AI_ALLOWED_SUBJECTS=4b6b4288-393b-413e-b780-5bc9f99b1248`
   - `SUPABASE_JWT_CLOCK_SKEW_SECONDS=30`
   - `AI_QUOTA_STORE=postgres`
   - `AI_QUOTA_DB_URL=jdbc:postgresql://aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=/etc/secrets/prod-ca-2021.crt`
   - `AI_QUOTA_DB_USERNAME=pesopilot_ai_login.tuhxxptutymzxkrthdre`
   - `AI_QUOTA_DB_PASSWORD=<SECRET_RENDER_ENV>`
   - `AI_QUOTA_RPM_PER_USER=3`
   - `AI_QUOTA_DAILY_PER_USER=10`
   - `AI_QUOTA_MAX_CONCURRENT_PER_USER=1`
   - `AI_QUOTA_DAILY_BUDGET_MICRODOLLARS=100000`
   - `AI_QUOTA_MONTHLY_BUDGET_MICRODOLLARS=1000000`
   - `AI_QUOTA_RESERVATION_LEASE_SECONDS=90`
   - `AI_QUOTA_IDEMPOTENCY_WINDOW_SECONDS=300`
   - `AI_QUOTA_PRICING_CONFIGURED=false` *(set `true` ONLY after owner confirms current production Gemini pricing & Tier 1+ billing)*
3. **Vercel Frontend (`peso-pilot`, Production environment ONLY — preserve all existing Business V2 Preview variables):**
   - `VITE_API_BASE_URL=https://<pesopilot-service-render-hostname>` *(no trailing `/api` suffix)*
   - `VITE_SUPABASE_URL=https://tuhxxptutymzxkrthdre.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY=<PUBLIC_SUPABASE_PUBLISHABLE_KEY>`
   - *(NEVER set `GEMINI_API_KEY`, `AI_QUOTA_DB_PASSWORD`, `AI_GATEWAY_ACCESS_TOKEN`, or `PESOPILOT_DEV_GATEWAY_TOKEN` in Vercel.)*
4. **Owner Authorization Confirmed:** Gemini Standard Paid Tier 1+ with Contributor data sharing disabled; approved ceilings `3` req/min, `10` req/day, `1` concurrent, `$0.10` daily (`100000` microdollars), `$1.00` monthly (`1000000` microdollars), owner-only access (`4b6b4288-393b-413e-b780-5bc9f99b1248`). Keep `AI_ENABLED=false`, `AI_ALLOW_PRODUCTION_EXTERNAL_INFERENCE=false`, `AI_SYNTHETIC_ONLY=true`, and `AI_QUOTA_PRICING_CONFIGURED=false` on initial deployment until post-deploy verification is complete.

**PR #13 correction note:** the quota datasource URL must be exactly `jdbc:postgresql://<host>:<port>/<db>?sslmode=verify-full&sslrootcert=<absolute CA path>` (no other parameters, no spaces in the path). Per-request reservation (flash-lite, 2,048 max output) is about USD 0.012 and is reconciled to actual usage on settlement; missing usage metadata is charged at full reservation.
