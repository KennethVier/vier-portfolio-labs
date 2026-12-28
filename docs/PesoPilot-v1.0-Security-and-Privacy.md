# Security and Privacy

Version: 1.0

Status: Approved Draft

Derived From:

* 00-source-of-truth.md

---

# Purpose

PesoPilot's primary security goal is:

```txt
Protect User Financial Data
```

---

# Privacy Philosophy

PesoPilot follows:

```txt
Privacy First
Local First
```

The application is designed so users maintain ownership of their financial data.

---

# Data Ownership

Users own:

```txt
Expenses
Income
Savings
Budgets
Insights
```

The application never claims ownership of user financial information.

---

# No Account Model

PesoPilot MVP requires:

```txt
No Account
No Login
No Registration
```

Benefits:

```txt
Less Friction
Higher Privacy
Lower Risk
```

---

# Storage Model

Primary Storage:

```txt
IndexedDB
```

via:

```txt
Dexie.js
```

The browser stores data locally.

---

# Backend Data Rules

The backend must never become the primary financial database.

Backend may process:

```txt
Forecast Requests
Summary Requests
Categorization Requests
```

Backend must not permanently store:

```txt
Expense History
Income History
Savings History
```

---

# Cloud AI Privacy

Cloud AI is:

```txt
Disabled By Default
```

Users must explicitly enable it.

---

# Cloud AI Consent

Before enabling cloud AI:

User must acknowledge:

```txt
Selected financial information
may be transmitted to the chosen AI provider.
```

Consent stored in:

```txt
settings.cloudAiConsent
```

Batch 2 Gemini Cloud AI Enforcement (ADR-014):

* Cloud AI is disabled by default both on the frontend (`settings.cloudAiConsent = false`, `aiMode = 'rules_only'`) and backend (`AI_ENABLED = false`, `AI_PROVIDER = unavailable`).
* Every cloud explanation request requires explicit header `X-PesoPilot-Cloud-Ai-Consent: true`. Missing, false, or invalid values fail closed (`403 Forbidden`) before any provider invocation.
* The consent header is a client assertion only and must never be treated as authentication or proof of authorization.
* Backend enforces bounded gateway access control (`AI_REQUIRE_ACCESS_TOKEN=true` + `X-PesoPilot-Gateway-Token`), per-client rate limits (`AI_RATE_LIMIT_RPM`), global daily usage caps (`AI_DAILY_REQUEST_LIMIT`), concurrency limits (`AI_MAX_CONCURRENT_REQUESTS`), payload/output size bounds, and input/output safety guardrails.
* `GEMINI_API_KEY` must remain strictly server-side in backend environment variables (never in `VITE_*`, client bundles, browser storage, logs, or API responses).
* Before any real personal financial information is permitted on Gemini, the project owner must verify active Standard Paid Tier (Tier 1+) billing and non-training data-processing terms (never Free Tier or Contributor Tier). Live testing prior to acceptance must use synthetic data only.
* Because V1 MVP intentionally omits full user accounts, production deployments must keep `AI_ENABLED=false` until production-grade gateway authentication/authorization is approved and independently reviewed.

---

# Data Minimization

Only send information required for a task.

Example:

Summary Generation:

Send:

```txt
Category Totals
Income Totals
Savings Totals
```

Avoid:

```txt
Entire Financial History
```

when unnecessary.

---

# Logging Policy

Never log:

```txt
Expense Notes
Income Notes
Savings Notes
Raw Financial History
```

Allowed logs:

```txt
Execution Time
Provider Name
Success/Failure
```

---

# Environment Variables

Secrets must never be hardcoded or exposed via `VITE_*` browser variables, frontend bundles, browser storage, API responses, or logs.

Use:

```txt
.env
```

Examples (backend / Node dev-proxy only):

```txt
GEMINI_API_KEY
AI_GATEWAY_ACCESS_TOKEN
PESOPILOT_DEV_GATEWAY_TOKEN
OPENAI_API_KEY
CLAUDE_API_KEY
SMTP_PASSWORD
```

Batch 2 Cloud AI Security Invariants (ADR-014):
- **HTTP External-Inference Isolation & Standalone Benchmark Separation (`F-3`):**
  1. **Normal web application:** External Gemini destinations are unconditionally disabled (`UnavailableAiExecutionPort` / HTTP `503`) across all HTTP routes at both `AiConfig` and `ProviderBackedAiExecutionPort`, regardless of environment variables, CORS origins, loopback client addresses, reverse proxies, or forwarding headers (none of which are treated as proof of privacy).
  2. **Mocked local browser UAT:** Only explicitly opted-in loopback mocked providers (`http://127.0.0.1` / `http://localhost` with `allow-insecure-loopback-base-url=true`) may run on HTTP routes for automated tests and mocked UAT.
  3. **Standalone synthetic live benchmark:** Live model evaluation runs exclusively via the non-web `SyntheticBenchmarkCli` (`WebApplicationType.NONE`, zero listening ports, explicit `--run-synthetic-benchmark` operator flag required, `--dry-run` supported, restricted strictly to server-owned `SyntheticFixtureCatalog` `S1`–`S8` with zero file/prompt input).
  4. **Future production-authorized inference:** Remains disabled until production authorization, distributed quota controls, and Tier 1 non-training verification are completed. Frontend enforces strict boolean `cloudAiConsent === true` (default `false` / `rules_only`) with a shared session-wide revocation override in `settingsStore` + `sessionStorage` (`E-3`).
- **Pre-Parsing Bounded Enforcement (`D-4`):** `AiGatewayPreflightFilter` enforces declared `Content-Length` (`413`), availability (`503`), gateway auth (`401`), explicit consent (`403`), and actual byte-counted bounded request reading (`413`, covering `Transfer-Encoding: chunked` and `Content-Length: -1`) before Jackson deserialization.
- **Local Dev Proxy Isolation (`F-1`):** `devAiProxy.js` runs strictly under Vite `apply: 'serve'` on `127.0.0.1`, enforces exact normalized loopback `Host`/`Origin` agreement and `Sec-Fetch-Site: same-origin`, strips caller gateway token headers, fails closed when `PESOPILOT_DEV_GATEWAY_TOKEN` is missing, rejects upstream 3xx redirects (`502`), bounds streamed upstream responses (131,072 bytes) and total upstream deadline (25s), and is absent from production builds/previews.
- **Outbound Hardening & Data Minimization:** `GeminiProviderAdapter` restricts outbound calls to HTTPS `generativelanguage.googleapis.com` with `HttpClient.Redirect.NEVER`. Both frontend normalizer and backend prompt builder strip raw notes, Phase 14+ goals, Phase 16+ health scores (including nested summary paragraphs), conversation history, and memory.
- **Single-JVM Quota Caveat:** In-memory `AiUsageGuard` limits reset on restart/redeploy and do not synchronize across horizontal instances; treat them as local abuse controls rather than a guaranteed monetary billing cap.

---

# Input Validation

All inputs must be validated.

Frontend:

```txt
React Hook Form
Zod
```

Backend:

```txt
Jakarta Validation
```

---

# Future Security Features

Not MVP:

```txt
Encryption
Biometrics
PIN Lock
Secure Backup
```

Future phases only.

---

# Security Success Criteria

Users should be able to confidently say:

```txt
My financial data stays under my control.
```


## Sulyap Personal · Grow amendment

Grow stays local. Device reminders require an explicit opt-in, use generic text and avoid exact alarms. Treat JSON backups as sensitive. No Grow data is sent to a new service. See [Grow implementation and UAT](Sulyap-Grow.md). Earlier entries reflect the available historical documentation snapshot.
