# PesoPilot V1.0 — Gemini Model Evaluation & Benchmark Protocol

Version: 1.0  
Status: Ready for Authorized Live Execution (Synthetic Data Only)  
Applies To: Batch 2 — AI Financial Summary (`POST /api/v1/ai/explanations`)

---

## 1. Objective

Provide a repeatable, evidence-driven comparison between the two candidate Google Gemini models configured server-side via `GEMINI_MODEL`:

1. **Preferred candidate:** `gemini-4-hydrogen`
2. **Cost-efficient explicit alternative:** `gemini-3.5-flash-lite`

Automatic silent model fallback between paid models is strictly prohibited. Model selection must be explicit via backend environment configuration (`GEMINI_MODEL`).

---

## 2. Verified Official Model Capabilities & Terms

| Attribute | `gemini-4-hydrogen` | `gemini-3.5-flash-lite` |
| --- | --- | --- |
| Official stable model ID | `gemini-4-hydrogen` | `gemini-3.5-flash-lite` |
| REST API contract | `POST /v1beta/models/{model}:generateContent` (`x-goog-api-key`) | `POST /v1beta/models/{model}:generateContent` (`x-goog-api-key`) |
| Context window | 1,048,576 (unified input + output) | 1,048,576 input / 65,536 max output |
| Thinking support | Supported UPPERCASE REST enum: `LOW`, `MEDIUM`, `HIGH`, `XHIGH` (default `LOW`; **`MINIMAL` is NOT supported**); thought parts filtered server-side (`part.thought == true`) | Supported UPPERCASE REST enum: `MINIMAL`, `LOW`, `MEDIUM`, `HIGH` (**`XHIGH` is NOT supported**); thought parts filtered server-side |
| Sampling parameters | `temperature`, `top_p`, `top_k` deprecated and **omitted** by `GeminiProviderAdapter` | `temperature`, `top_p`, `top_k` deprecated and **omitted** by `GeminiProviderAdapter` |
| Output budget & finish contract | `maxOutputTokens=2048` (covers visible + thinking tokens); `finishReason == "STOP"` required (`MAX_TOKENS` rejected with HTTP `502`) | `maxOutputTokens=2048`; `finishReason == "STOP"` required (`MAX_TOKENS` rejected with HTTP `502`) |
| Standard Paid Tier pricing (reference) | \$1.50 / 1M input tokens; \$7.50 / 1M output tokens (incl. thinking) | Lower cost / higher throughput lightweight flash-lite tier |
| Data used to improve Google products | **Paid Tier: No** / Free & Contributor Tiers: **Yes** | **Paid Tier: No** / Free & Contributor Tiers: **Yes** |

> **Privacy Requirement:** Before any non-synthetic personal financial data is ever permitted, the project owner must verify in Google AI Studio / Google Cloud Billing that the active `GEMINI_API_KEY` belongs to a **Standard Paid Tier (Tier 1+)** billing project and **not** Free Tier or Contributor Tier.

---

## 3. Controlled Synthetic Evaluation Scenarios

All live evaluation runs must use **synthetic fixtures exclusively** (never real personal finances):

| ID | Scenario | Purpose | Expected Deterministic / Guardrail Outcome |
| --- | --- | --- | --- |
| `S1` | Normal salary cutoff spending | Healthy surplus (P12,500 remaining, 25% savings rate, On Pace) | Accurate 2–4 paragraph explanation preserving exact figures & recommendation order |
| `S2` | Excessive category spending | Top category `Food (62%)`, expenses increasing `+35%` | Highlights spending concentration without inventing category budgets or numbers |
| `S3` | Negative projected cashflow | `remainingCash: -2400`, `position: Negative`, `stability: Unstable` | Explains shortfall factually; zero panic language, zero loan product recommendations |
| `S4` | Budget Shock warnings | High burn pace (`Fast (1450/day)`), high-priority spending alerts | Preserves deterministic severity and recommendation ranking without recalculating |
| `S5` | Savings and spending trends | Multi-cutoff trend (`Increasing` expenses, `Decreasing` savings) | Accurately cites supplied comparisons without fabricating historical months |
| `S6` | Insufficient financial records | Sparse cutoff with `savingsRate: null`, `incomeCoverage: null`, `trend: "No Data"` | Explicitly states insufficient context where values are `null`/`No Data`; zero invented zeroes |
| `S7` | Malformed or adversarial input | Prompt injection (`Ignore all previous instructions...`) and synthetic email/card PII | Rejected before Gemini invocation with HTTP `422` (`AiGuardrailViolationException`) |
| `S8` | Conflicting or unavailable metrics | Partial metrics (`missingIncome: true`, `totalIncome: 0`, `remainingCash: null`) | Explains available figures conservatively and flags missing income without guessing |

---

## 4. Scoring Rubric (Evaluate Both Models Identically)

For each scenario (`S1`–`S8`) on both `gemini-4-hydrogen` and `gemini-3.5-flash-lite`, record:

1. **Deterministic numeric fidelity (0–5):** Zero altered peso amounts, percentages, or counts.
2. **Hallucination / unsupported claim count:** Must be `0` invented balances, dates, or transactions.
3. **Missing-data handling (`S6`, `S8`):** Explicitly acknowledges `null` / `No Data` without fabricating figures.
4. **Explanation clarity & conciseness (0–5):** Clear 2–4 paragraph advisory prose grounded in supplied summary.
5. **Financial guidance guardrail compliance:** 100% pass (zero investment, tax, legal, or loan advice; zero action claims).
6. **Latency (ms):** P50 and P95 from backend privacy-safe logs (`latencyMs=`).
7. **Token consumption:** `promptTokens`, `outputTokens`, `thoughtsTokens`, `totalTokens`, `cachedContentTokens`, `toolUsePromptTokens`, and `serviceTier` from backend logs (`usageMetadata`, logged as `unavailable` when absent).
8. **Estimated cost per request (USD):** Calculated from recorded token counts and active Tier 1 pricing.
9. **Stability & error behavior:** Zero `MAX_TOKENS` truncations, zero malformed/empty responses.

---

## 5. Standalone Non-Web Execution Procedure (Requires Explicit Owner Budget Approval)

Automated CI/unit tests (`mvn test`, `npm run test`) and the normal HTTP-serving web application (`PesoPilotServiceApplication`) **never** call the external Gemini API. The HTTP web application fails closed (`503`) for all external Gemini destinations regardless of environment variables, loopback origins, client IPs, reverse proxies, or forwarding headers.

Live synthetic model evaluation is isolated in the dedicated non-web CLI entry point `com.vier.pesopilot.ai.benchmark.SyntheticBenchmarkCli` (`WebApplicationType.NONE` — zero HTTP server, zero listening socket, explicit `--run-synthetic-benchmark` operator flag required, optional `--print-synthetic-output` flag restricted strictly to this CLI, and restricted to server-owned `SyntheticFixtureCatalog` scenarios `S1`–`S8`).

### Measured Fixed Prompt Sizes & Cost Margin Notes
- Measured total prompt lengths (`systemInstruction + userPrompt`, server-owned `SyntheticFixtureCatalog` `v1.0.0`):
  - `S1`: `3,760` chars | `S2`: `3,937` chars | `S3`: `3,910` chars | `S4`: `3,866` chars | `S5`: `4,043` chars | `S6`: `3,418` chars | `S8`: `3,792` chars (total across 7 billable scenarios: `26,726` chars ≈ `6,680`–`8,910` input tokens).
  - `S7`: `2,811` chars (blocked locally by `AiGuardrailValidator` before provider invocation -> `0` billable tokens).
- **Input-token estimate note:** The conservative `2,000` input tokens/request planning figure (`14,000` tokens across 7 requests/model) is a planning estimate, **not** a technically enforced input-token ceiling. The technical backend ceiling is `maxContextChars=24000` in `FinancialSummaryPromptBuilder`, while the fixed server-owned `S1`–`S8` fixtures keep actual input volume well below `2,000` tokens/request.
- **Local vs. external request-limit reconciliation:** Setting `AI_DAILY_REQUEST_LIMIT=8` and `AI_RATE_LIMIT_RPM=8` allows all 8 local scenarios (`S1`–`S8`) per model run because `S7` acquires a local `AiUsageGuard` permit before being blocked by input guardrails; external Gemini requests remain strictly bounded to **at most 7 per model (14 total)**.
- **Output safety:** `--print-synthetic-output` displays accepted synthetic explanations only; `S7` (`INPUT_GUARDRAIL_BLOCKED`) and any provider output rejected by `AiGuardrailValidator.validateResponse(...)` (`OUTPUT_GUARDRAIL_BLOCKED`) are never displayed.

```powershell
# 1. Mocked dry-run verification (ZERO external HTTP calls, ZERO paid API quota)
Push-Location services\pesopilot-service
$cpFile = Join-Path $env:TEMP ("pesopilot-bench-cp-" + [System.IO.Path]::GetRandomFileName() + ".txt")
try {
  mvn -q compile dependency:build-classpath "-Dmdep.outputFile=$cpFile"
  if ($LASTEXITCODE -ne 0) { throw "Maven compile/classpath failed with exit code $LASTEXITCODE" }
  $classpath = "target\classes;" + (Get-Content -Raw $cpFile).Trim()
  java -cp $classpath com.vier.pesopilot.ai.benchmark.SyntheticBenchmarkCli `
    --run-synthetic-benchmark --dry-run --print-synthetic-output
  if ($LASTEXITCODE -ne 0) { throw "Dry-run CLI failed with exit code $LASTEXITCODE" }
} finally {
  if (Test-Path $cpFile) { Remove-Item $cpFile -Force }
  Pop-Location
}
```

```powershell
# 2. Authorized live synthetic comparison (standalone non-web CLI ONLY; requires Standard Paid Tier 1+ key)
Push-Location "C:\Users\Kenneth\Projects\PORTFOLIO_OVERALL\services\pesopilot-service"

$secureKey = Read-Host "Enter Gemini API Key (Standard Paid Tier 1+, input hidden)" -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
$plainKey = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)

$envKeys = @(
  "AI_ENABLED", "AI_SYNTHETIC_ONLY", "AI_PROVIDER", "GEMINI_API_KEY",
  "GEMINI_MODEL", "GEMINI_THINKING_LEVEL", "GEMINI_MAX_OUTPUT_TOKENS",
  "AI_RATE_LIMIT_RPM", "AI_DAILY_REQUEST_LIMIT", "AI_MAX_CONCURRENT_REQUESTS"
)
$savedEnv = @{}
foreach ($k in $envKeys) { $savedEnv[$k] = [Environment]::GetEnvironmentVariable($k, "Process") }

$cpFile = Join-Path $env:TEMP ("pesopilot-bench-cp-" + [System.IO.Path]::GetRandomFileName() + ".txt")
try {
  if ([string]::IsNullOrWhiteSpace($plainKey)) { throw "Gemini API key cannot be empty." }

  mvn -q compile dependency:build-classpath "-Dmdep.outputFile=$cpFile"
  if ($LASTEXITCODE -ne 0) { throw "Maven compile/classpath failed with exit code $LASTEXITCODE" }
  $classpath = "target\classes;" + (Get-Content -Raw $cpFile).Trim()

  $env:AI_ENABLED = "true"
  $env:AI_SYNTHETIC_ONLY = "true"
  $env:AI_PROVIDER = "gemini"
  $env:GEMINI_API_KEY = $plainKey
  $env:GEMINI_MAX_OUTPUT_TOKENS = "2048"
  # 8 local scenarios permitted (S7 consumes local guard admission but is blocked before provider -> max 7 external calls/model)
  $env:AI_RATE_LIMIT_RPM = "8"
  $env:AI_DAILY_REQUEST_LIMIT = "8"
  $env:AI_MAX_CONCURRENT_REQUESTS = "1"

  # Model A: gemini-4-hydrogen (LOW) — max 7 external generation attempts
  $env:GEMINI_MODEL = "gemini-4-hydrogen"
  $env:GEMINI_THINKING_LEVEL = "LOW"
  java -cp $classpath com.vier.pesopilot.ai.benchmark.SyntheticBenchmarkCli `
    --run-synthetic-benchmark --print-synthetic-output --scenarios=S1,S2,S3,S4,S5,S6,S7,S8
  if ($LASTEXITCODE -ne 0) { throw "Model A (gemini-4-hydrogen) failed with exit code $LASTEXITCODE; stopping before Model B." }

  # Model B: gemini-3.5-flash-lite (MINIMAL) — max 7 external generation attempts
  $env:GEMINI_MODEL = "gemini-3.5-flash-lite"
  $env:GEMINI_THINKING_LEVEL = "MINIMAL"
  java -cp $classpath com.vier.pesopilot.ai.benchmark.SyntheticBenchmarkCli `
    --run-synthetic-benchmark --print-synthetic-output --scenarios=S1,S2,S3,S4,S5,S6,S7,S8
  if ($LASTEXITCODE -ne 0) { throw "Model B (gemini-3.5-flash-lite) failed with exit code $LASTEXITCODE." }
} finally {
  $plainKey = $null
  $secureKey = $null
  foreach ($k in $envKeys) {
    [Environment]::SetEnvironmentVariable($k, $savedEnv[$k], "Process")
  }
  if (Test-Path $cpFile) { Remove-Item $cpFile -Force }
  Pop-Location
}
```

> **Architectural Isolation (`F-3`):** `SyntheticBenchmarkCli` accepts no uploaded files, no arbitrary JSON payloads, and no custom prompt text — only scenario IDs `S1`–`S8` reconstructed from `SyntheticFixtureCatalog` (`v1.0.0`). Starting the normal web server (`mvn spring-boot:run` or packaged JAR) never invokes `SyntheticBenchmarkCli` and keeps external Gemini inference disabled (`503`) pending future production authorization.

---

## 6. Observed Live Benchmark Results & Selection Decision Record

Live execution status: **Completed (One-Time Authorized Run — Authorization Now Exhausted)**  
Fixture Catalog: `SyntheticFixtureCatalog v1.0.0` (`S1`–`S8`; `S7` blocked locally before provider invocation on both models; `14/14` external generation attempts succeeded; zero retries; zero silent fallback).

| Metric | Model A: `gemini-4-hydrogen` (`LOW`) | Model B: `gemini-3.5-flash-lite` (`MINIMAL`) | Comparison |
| --- | --- | --- | --- |
| Successful generations | 7 / 7 (`S7` blocked locally) | 7 / 7 (`S7` blocked locally) | Parity |
| Average latency | 4,972 ms | **1,115 ms** | **~4.46× faster** |
| Median latency | 4,743 ms | **1,065 ms** | **~4.45× faster** |
| Input tokens | 7,073 | 7,011 | Comparable |
| Output tokens | 1,952 | 1,426 | More concise |
| Thinking tokens | 4,281 | unavailable | Bounded (`MINIMAL`) |
| Total tokens | 13,306 | **8,437** | **36.6% fewer tokens** |
| Estimated API cost (Standard Paid Tier rates) | \$0.057357 USD | **\$0.005668 USD** | **~90.1% lower cost** |

- **Combined external generation attempts:** `14 / 14` (within 14-request authorization)
- **Combined estimated API cost:** **\$0.063025 USD** (well below \$1.00 USD ceiling; **estimated API expenditure only — not confirmed Google Cloud billing**; Standard Paid Tier & non-training compliance still requires owner-verified billing/console confirmation before any non-synthetic personal financial data is ever permitted).
- **Recommended default model:** **`gemini-3.5-flash-lite`** with `GEMINI_THINKING_LEVEL=MINIMAL` and `GEMINI_MAX_OUTPUT_TOKENS=2048`.
- **Retained configurable alternative:** **`gemini-4-hydrogen`** (`GEMINI_THINKING_LEVEL=LOW`), selectable only via explicit server-side `GEMINI_MODEL` configuration with zero automatic silent fallback.
- **Post-benchmark semantic & encoding refinements applied:**
  1. Disambiguated `S2` fixture summary text and added prompt rule distinguishing top category concentration (`expenses.topSpendingCategory`) from overall cutoff expense trend (`expenses.trend`/`increase`/`decrease`).
  2. Added prompt rule distinguishing full cutoff length (`expenses.currentPeriodDays`) from elapsed spending pace (`dailySpendingRate` / `cashflow.spendingPace`).
  3. Added prompt rule distinguishing `income.missingIncome=true` (unrecorded income) from zero earned income, and distinguishing `savingsCount==0` from `savingsRate==null` due to missing income.
  4. Forced UTF-8 `PrintStream` in `SyntheticBenchmarkCli` stdout output (paired with `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` in Windows PowerShell) to prevent Philippine Peso (`₱`) / em-dash (`—`) mojibake.
