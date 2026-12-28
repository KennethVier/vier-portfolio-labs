 Decision Log

Version: 1.0

Status: Active

Purpose:

Record important architectural and product decisions.

This prevents:

```txt
Why was this done?
Why was this table added?
Why are we using Dexie?
```

months later.

---

# ADR-001

Title:

Local First Architecture

Status:

Accepted

Decision:

Financial records are stored in IndexedDB using Dexie.js.

Reason:

* Privacy
* Offline support
* Simplicity
* No infrastructure cost

Consequences:

* Browser-owned storage
* Backend not source of truth

---

# ADR-002

Title:

No Account Model

Status:

Accepted

Decision:

MVP does not require accounts.

Reason:

* Reduced friction
* Better privacy
* Faster onboarding

Consequences:

* No multi-device sync
* No cloud persistence

---

# ADR-003

Title:

Feature-Based Frontend Architecture

Status:

Accepted

Decision:

Frontend organized by feature.

Reason:

* Scalability
* Maintainability
* Clear ownership

Consequences:

* More folders
* Better long-term organization

---

# ADR-004

Title:

Backend-Assisted Intelligence

Status:

Accepted

Decision:

Backend exists primarily for AI workflows.

Reason:

* Frontend owns financial records
* AI logic isolated

Consequences:

* Backend remains lightweight
* Easier future AI upgrades

---

# ADR-005

Title:

Repository Pattern

Status:

Accepted

Decision:

Persistence must go through repositories.

Reason:

* Testability
* Separation of concerns
* Future flexibility

Consequences:

* Slightly more code
* Cleaner architecture

---

# ADR-006

Title:

AI as Advisor

Status:

Accepted

Decision:

AI cannot modify financial records automatically.

Reason:

* Trust
* Transparency
* Safety

Consequences:

* User approval required
* Reduced automation risk

---

# ADR-007

Title:

Design Authority

Status:

Accepted

Decision:

design.md is the visual authority.

Reason:

* Consistency
* Prevent redesign drift

Consequences:

* UI changes require design review

---

# ADR-008

Title:

MVP Scope Freeze

Status:

Accepted

Decision:

Only phases 0–13 belong to MVP.

Reason:

* Prevent scope creep
* Faster delivery

Excluded:

```txt
Goals
Paybacks
Financial Coach
Health Score
Spending Personality
```

Consequences:

* Additional features delayed
* Cleaner MVP

---

# ADR-009

Title:

React + Spring Boot

Status:

Accepted

Decision:

Frontend uses React.

Backend uses Spring Boot.

Reason:

* Existing expertise
* Maintainability
* Hiring familiarity

---

# ADR-010

Title:

Stitch Design System

Status:

Accepted

Decision:

Use Stitch-generated design system.

Reason:

* Consistency
* Professional appearance
* Faster development

Consequences:

* New screens must follow existing patterns

---

# ADR-011

Title:
Use Spring Boot 4 for Backend Foundation

Status:
Accepted

Decision:
PesoPilot will use Spring Boot 4 with Java 21 for the backend service.

Reason:
PesoPilot is a new greenfield project, and Spring Boot 4 is the selected backend foundation moving forward.

Consequences:
The original documentation references Spring Boot 3 in some places and must be updated to Spring Boot 4 when touched. All backend implementation should follow Spring Boot 4 conventions.

---

# ADR-012

Title:
Actual Income Must Come From Income Records

Status:
Accepted

Decision:
Salary cutoffs will store expectedIncome only. Actual income will be derived from Income Tracking records linked by cutoffId.

Reason:
Storing actualIncome on salary_cutoffs while also storing income.amount creates duplicate sources of truth and can lead to inconsistent financial calculations.

Consequences:
Cashflow and Dashboard phases must calculate actual income by summing income records for a cutoff. Existing legacy actualIncome properties in local IndexedDB records are ignored.

---

# ADR-013

Title:
Budget Shock Risk Threshold Policy

Status:
Accepted

Decision:
Adopt explicit deterministic threshold boundaries and ordinal risk scoring for Phase 13 Budget Shock Warning:
1. Severity precedence is Red > Orange > Yellow > Green. The highest matching severity always wins.
2. Risk scoring is an ORDINAL score:
   - Green = 0
   - Yellow = 1
   - Orange = 2
   - Red = 3
   No 0–100 composite financial risk score or arbitrary weighted factors are used.
3. Red (Score: 3, Meaning: Projected Deficit / Budget Overage):
   Triggers when projectedDeficit > 0 OR projectedRemaining < 0 OR availableCash < 0 OR any valid category budget utilization > 100% (raw ratio > 1.00; exactly 100.00% is Orange, 100.01% is Red).
4. Orange (Score: 2, Meaning: Likely Overspending):
   Evaluated only if not Red. Triggers when remainingDays > 0 AND safeDailySpend > 0 AND dailyBurnRate > safeDailySpend, OR any valid category budget utilization >= 80% AND <= 100%.
5. Yellow (Score: 1, Meaning: Monitor Spending):
   Evaluated only if not Red or Orange. Triggers when remainingDays > 0 AND safeDailySpend > 0 AND (dailyBurnRate / safeDailySpend) > 0.90 AND (dailyBurnRate / safeDailySpend) <= 1.00, OR any valid category budget utilization >= 70% AND < 80%.
6. Green (Score: 0, Meaning: Healthy):
   Evaluated when no Red, Orange, or Yellow rule matches.
7. Active alerts are persisted in budget_shock_alerts strictly for Orange and Red (one active alert per cutoff, updated/resolved deterministically; Green and Yellow remain purely computed UI states).

Reason:
Authoritative v1 documentation defined qualitative risk levels (Green: Healthy, Yellow: Monitor Spending, Orange: Likely Overspending, Red: Projected Deficit) and design system 80% budget cues, but did not define all quantitative boundaries or risk scoring mechanics. The 90% burn pressure and 70% category utilization watch thresholds provide a 10-point early warning buffer prior to primary overspending.

Consequences:
Budget Shock calculations are pure, deterministic, and local-first. Phase 12 ForecastResult is consumed directly without math duplication. Category budgets are optional; risk evaluates gracefully when no category budgets exist.

---

# ADR-014

Title:
Migrate Active Personal Finance AI Summary Provider from Loopback Ollama to Backend-Proxied Google Gemini API

Status:
Accepted

Decision:
Replace local browser-to-Ollama loopback inference with backend-proxied Google Gemini REST API execution (`POST /api/v1/ai/explanations`) for active Personal Finance V1.0 Batch 2 AI Financial Summary workflows:
1. Keep the existing Spring Boot AI Gateway (`AiExplanationController` -> `DefaultAiGateway` -> `AiExecutionPort`) and introduce a backend `AiProviderAdapter` abstraction with `GeminiProviderAdapter` implemented on Spring Boot 4's built-in `RestClient` using `x-goog-api-key` authentication against `/v1beta/models/{model}:generateContent` (zero new Maven dependencies).
2. Configure model selection strictly server-side via `GEMINI_MODEL`. Following the authorized 14-request `S1`–`S8` live synthetic benchmark (`gemini-3.5-flash-lite` `MINIMAL`: 1,115 ms avg, \$0.005668 est. vs `gemini-4-hydrogen` `LOW`: 4,972 ms avg, \$0.057357 est. — ~4.46× faster and ~90.1% lower estimated cost), set **`gemini-3.5-flash-lite`** (`GEMINI_THINKING_LEVEL=MINIMAL`, `maxOutputTokens=2048`) as the recommended default model, while retaining **`gemini-4-hydrogen`** (`GEMINI_THINKING_LEVEL=LOW`) as a supported configurable alternative with zero automatic silent fallback between paid models. Enforce model-aware UPPERCASE `thinkingLevel` validation (`gemini-3.5-flash-lite`: `MINIMAL/LOW/MEDIUM/HIGH`; `gemini-4-hydrogen`: `LOW/MEDIUM/HIGH/XHIGH`), omit deprecated `temperature` on Gemini 3.5+/4 models, enforce HTTPS official Google host with `HttpClient.Redirect.NEVER`, reject `MAX_TOKENS` truncations and non-`STOP` finish reasons, and log complete `usageMetadata` fields (`promptTokenCount`, `candidatesTokenCount`, `thoughtsTokenCount`, `totalTokenCount`, `cachedContentTokenCount`, `toolUsePromptTokenCount`, `serviceTier`).
3. Keep `GEMINI_API_KEY`, `AI_GATEWAY_ACCESS_TOKEN`, and local-dev `PESOPILOT_DEV_GATEWAY_TOKEN` exclusively server-side / Node-side; never expose credentials in frontend source, `VITE_*` variables, browser storage, production bundles, API responses, or logs. For local browser development, use a loopback-only Vite `apply: 'serve'` dev proxy (`devAiProxy.js`) with strict `Host`/`Origin`/`Sec-Fetch-Site` validation and fail-closed missing-token behavior.
4. Enforce fail-closed defaults: backend defaults to `AI_ENABLED=false`, `AI_SYNTHETIC_ONLY=true` (restricting pre-acceptance requests to the server-owned versioned `SyntheticFixtureCatalog` `S1`–`S8`), and `AI_PROVIDER=unavailable` (`UnavailableAiExecutionPort`, HTTP 503); frontend defaults to strict boolean `settings.cloudAiConsent === true` (`false` / `aiMode='rules_only'` by default).
5. Require explicit user Cloud AI consent persisted via `useCloudAiConsent` -> `settingsService` in Dexie settings and asserted per request via header `X-PesoPilot-Cloud-Ai-Consent: true` (treated strictly as a client assertion rather than authentication). Enforce availability, auth (`401`), consent (`403`), and payload-size (`413`) checks in `AiGatewayPreflightFilter` BEFORE Jackson body parsing and deep schema validation.
6. Enforce bounded backend access control (`AI_REQUIRE_ACCESS_TOKEN=true` + `X-PesoPilot-Gateway-Token`), bounded single-JVM `AiUsageGuard` (per-client sliding-window RPM with idle-key eviction and `maxTrackedClients` fail-closed cap, atomic admission ordering, global UTC daily cap, concurrency semaphore), context/response size caps, and independent dual-layer frontend + backend safety, financial-guidance, and MVP-scope stripping (including nested `goals`/`health` summary paragraphs).
7. Normalize real deterministic `InsightBundle` structures into canonical flat `AiPromptContextDto` payloads at the frontend gateway boundary (`promptContextNormalizer.js`), mapping `No Data` cashflow placeholders to `null` (preserving genuine `0`, negative, and positive balances), preserving authoritative `PHP` currency metadata without relabeling to `USD`, and omitting raw transaction notes, full histories, Phase 14+ goals, Phase 16+ health scores, conversation history, and memory. Invalidate/abort displayed or in-flight AI summaries immediately whenever deterministic financial context changes (`computeAiSummaryContextKey`).
8. Retain Phase 11B Ollama provider modules and regression tests intact as historical local-provider architecture, without exposing Ollama in active Batch 2 user-facing workflows or introducing automatic cross-provider fallback.
9. Retain existing SSE streaming interfaces in fail-closed 503 state until synchronous Gemini summaries pass independent acceptance.

Reason:
Browser-to-loopback Ollama (`http://127.0.0.1:11434`) is blocked in hosted HTTPS deployments by browser Mixed Content and Private Network Access restrictions and requires local model installation per user device. Routing optional, consent-gated AI explanations through Spring Boot's existing AI Gateway enables reliable cloud execution with Tier 1 Gemini data-processing protections while keeping Dexie.js local-first storage, deterministic engines, and offline rules-only functionality intact.

Consequences:
- Core financial tracking, insights, forecasting, and Budget Shock warnings continue working 100% offline in `rules_only` mode.
- Cloud AI remains disabled by default in production (`AI_ENABLED=false`) until live synthetic benchmarking (`gemini-4-hydrogen` vs `gemini-3.5-flash-lite`), Tier 1 billing/privacy verification, production gateway authentication, and independent Batch 2 acceptance audit are completed.

---

# ADR-015

Title:
Proposed Controlled Production Activation Gate for External Gemini HTTP Inference (F-3 Replacement Proposal) and F-4 Dependency Hardening

Status:
Implemented (Default Fail-Closed — `AI_ENABLED=false`, `AI_ALLOW_PRODUCTION_EXTERNAL_INFERENCE=false`, `AI_SYNTHETIC_ONLY=true`, `AI_QUOTA_PRICING_CONFIGURED=false`)

Decision:
1. Implemented the ADR-015 14-prerequisite fail-closed activation gate in `GeminiModelValidator.validateHttpServingPolicy`, `AiConfig.aiExecutionPort`, and `SupabaseJwtAuthenticator` (validating required `exp`, required `iat`, and optional `nbf` when present) while keeping external Gemini HTTP inference disabled by default (`AI_ALLOW_PRODUCTION_EXTERNAL_INFERENCE=false`).
2. External HTTP inference is permitted ONLY when ALL 14 mandatory prerequisites are simultaneously satisfied (zero browser-origin, client-IP, forwarding-header, or loopback heuristics):
   - `AI_ENABLED=true` AND explicit `AI_ALLOW_PRODUCTION_EXTERNAL_INFERENCE=true` (default `false`).
   - `AI_AUTH_MODE=supabase_jwt` AND `AI_ALLOW_DEV_TOKEN_MODE=false`.
   - Valid HTTPS `SUPABASE_JWT_ISSUER` & `SUPABASE_JWKS_URI`, `SUPABASE_JWT_AUDIENCE=authenticated`, asymmetric `SUPABASE_JWT_ALLOWED_ALGORITHMS` (`ES256,RS256` only), required `exp`/`iat`/`sub` validation (optional `nbf` validated when present), and non-empty `AI_ALLOWED_SUBJECTS`.
   - Per-request explicit `X-PesoPilot-Cloud-Ai-Consent: true` asserted before body deserialization.
   - `AI_QUOTA_STORE=postgres` with verified TLS JDBC URL (`sslmode=verify-full` + readable `sslrootcert`), least-privilege `pesopilot_ai_login` role under active RLS, `AI_QUOTA_PRICING_CONFIGURED=true` with verified model tariff (`gemini-3.5-flash-lite`: \$0.30/1M input, \$2.50/1M output including thinking, verified Nov 30, 2026), and bounded daily/monthly integer microdollar ceilings (`AI_QUOTA_DAILY_BUDGET_MICRODOLLARS`, `AI_QUOTA_MONTHLY_BUDGET_MICRODOLLARS`).
   - Strict official HTTPS Gemini host (`https://generativelanguage.googleapis.com`, `allowInsecureLoopbackBaseUrl=false`), `HttpClient.Redirect.NEVER`, zero retries, zero silent model fallback, zero grounding tools, and full input/output/financial/injection guardrails.
   - Fail-closed HTTP `503` (`UnavailableAiExecutionPort`) whenever any single prerequisite is absent or invalid.
3. Upgraded backend Maven dependencies to Spring Boot `4.0.10` (`Spring Security 7.0.9` resolving `CVE-2026-41003`, `Jackson 3.1.8`), `Tomcat 11.0.29` (clustering, `EncryptInterceptor`, and cluster TLS-PSK verified unused and disabled), and `PostgreSQL JDBC 42.7.15` (resolving `CVE-2026-134841`–`CVE-2026-134848`), alongside frontend F-4 remediation (`zod@^4.6.7`, `react-router-dom@^7.18.7`, `vite@^6.4.6`, `@vitejs/plugin-react@^4.7.0`, `vitest@^4.1.12`; 0 production / 0 dev vulnerabilities).
4. **Google Paid-Tier Data-Use & Owner Authorization Confirmed:** Owner confirmed Gemini Standard Paid Tier 1+ with Contributor data sharing disabled, owner-only access (`4b6b4288-393b-413e-b780-5bc9f99b1248`), and approved application-enforced ceilings (`3` req/min, `10` req/day, `1` concurrent, `$0.10` daily / `$1.00` monthly). Limited abuse-monitoring retention applies per Google API terms; advisory-only intended-use scope with deterministic PesoPilot calculations remaining authoritative. Production defaults remain disabled (`AI_ENABLED=false`, `AI_ALLOW_PRODUCTION_EXTERNAL_INFERENCE=false`, `AI_SYNTHETIC_ONLY=true`, `AI_QUOTA_PRICING_CONFIGURED=false`).

Reason:
Replacing an unconditional code lock with a multi-prerequisite fail-closed activation gate ensures external paid Gemini inference can never be accidentally enabled by a single misconfigured environment flag, while preserving all zero-trust security boundaries verified on `pesopilot-dev`.

Consequences:
- External Gemini HTTP inference remains unconditionally disabled (`503`) on `pesopilot-dev` and initial `master` deployment until explicit activation approval.
- Frontend dependency audit stands at 0 production and 0 development vulnerabilities.

---

# Future Decision Template

Copy for future decisions:

```md
# ADR-XXX

Title:

Status:

Accepted / Rejected / Superseded

Decision:

Reason:

Consequences:
```

---

# Governance Rule

Every major architectural change must be recorded here.

Examples:

```txt
Database Changes
AI Changes
Deployment Changes
Architecture Changes
```

If a change is not recorded:

It should be assumed unofficial.

- **ADR-015 addendum (PR #13 review):** AI budget reservation uses full-request UTF-8-byte input bound + independent output and thinking reservation, fail-closed; JDBC TLS policy is strict allow-list parsing (only sslmode=verify-full + sslrootcert to a valid CA file).


## Sulyap Personal · Grow amendment

Use versioned local plans and sparse overrides with stable sequence or ledger IDs. Allocate each ledger record once. The Horizon estimate covers all active plans together. No bank transfer or AI action occurs. See [Grow implementation and UAT](Sulyap-Grow.md). Earlier entries reflect the available historical documentation snapshot.
