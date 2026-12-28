# SULYAP GROW — Complete implementation specification

**Revision:** consolidated handoff, 2026-12-28. This self-contained specification supersedes the truncated chat copy. It preserves the approved feature scope, with an explicit source-recovery gate and financial-integrity clarifications. Read the entire file before implementation.

## 1. Objective and execution mode
Act as senior software engineer, solution architect, mobile UX designer and QA engineer. Implement Sulyap Grow as one consolidated development initiative, working through internally validated phases. Deliver working integrated functionality rather than just a plan, mockup or partial scaffold. Do not stop after one phase unless a genuine blocker prevents safe work. Preserve user changes, disclose limitations, and never fabricate test/build/commit evidence.

Grow is a deliberate, approved expansion of the earlier savings MVP. Sulyap helps users organize money (Rhythm), understand what it can cover (Horizon), and build saving habits (Grow). The tagline remains **A glimpse into tomorrow.** Grow's message is **Small steps toward a better tomorrow.** Encourage sustainable progress, not financial pressure. Support employees, students, freelancers, retirees, people without income and irregular-income users without classifying them by employment.

## 2. Repository and source recovery — mandatory before coding
- Repo: `KennethVier/vier-portfolio-labs`; Windows root historically `C:\Users\Kenneth\Projects\PORTFOLIO_OVERALL`; intended Personal branch `feature/pesopilot-personal-mobile`.
- Frontend: `apps/pesopilot-web`; backend: `services/pesopilot-service`. Preserve unrelated applications, Business V2 branches/worktrees and production.
- Codex reported branch `work`, HEAD `fd2d5fc`, clean working tree, and remote Personal HEAD `f820079`. These are historical observations, not assumed current state.
- Approved frontend checkpoint: `23b59377392cf1a9872f7a6ad91bc6bf92df2c9e`. Original reported baseline: 1,211 passing tests in 118 files, lint/build/Android sync passed. Re-run; do not treat this as new evidence.
- Supplied `sulyap-approved-source.zip` SHA-256: `3c8a241460e2b3d0563f241e78ef6ead32d8cb4a926aa96dfd0541eaa2d7ecd4`. ZIP comment identifies the checkpoint. Original UAT README describes 586 tracked files. Verify the hash, safe archive paths, ZIP integrity and scope before extracting. The outer UAT package (if supplied) contains README, Windows build script and this inner ZIP; do not mistake the outer archive hash for the inner hash.
- This is a source snapshot, NOT a Git bundle, complete Git repository, complete backend snapshot or documentation snapshot. It contains the Personal frontend/native projects and `services/pesopilot-service/src/test/resources/fixtures/frontend-normalized-context.json`. The original Git commit object and ancestry cannot be reconstructed or claimed from an archive alone.
- First inspect git status, branches, remotes, worktrees and HEAD; inspect repository instructions (AGENTS.md), project docs, existing ledger schema, backup code, native configuration and test scripts. If an actual verified checkpoint/successor exists, prefer it after confirming the approved changes are present. Otherwise use an isolated Personal worktree or local recovery branch from the available repository; extract the archive into a separate staging folder. Compare the archived Personal subtree against the checkout, including files removed or renamed. Reconcile **only** the approved Personal subtree to the snapshot, preserving separately identified newer work; do not blindly overlay an older snapshot over newer changes or leave stale files from the older branch. Review all diffs and the synthetic fixture; do not overwrite unrelated files or secrets. Never reset or force-push.
- Verify the actual files for all four Rhythms, Horizon confirmed funds, recurring planning and reconciliation, Horizon AI frontend/consent, compact mobile Home, detail refinements, and `MobileLedgerFilterSheet.jsx`. Inspect actual backend contract and feature flags; the archive does not restore the latest backend Horizon implementation or its docs. Keep cloud Horizon features disabled; Grow has no backend dependency. If backend parity cannot be proven, document it as a separate release blocker, preserve the frontend and continue independent offline Grow work only if safe. Do not claim full cross-stack restoration.
- Record source-recovery provenance, diff and a new local recovery checkpoint if needed. This new commit is NOT the historical SHA. If the environment requires a branch named `work`, use its isolated checkout rather than modifying a shared branch, and report the actual branch. No remote push, merge or production deployment without separate authorization.
- If the archive cannot be accessed or validated, stop rather than implementing against stale `f820079`. Do not recreate existing features from compiled galleries or APKs.

## 3. Existing stack and architectural constraints
Use established React, Vite, Tailwind, Dexie/IndexedDB, Zustand, React Hook Form, Zod, Capacitor Android/iOS and Vitest conventions. Inspect versions, routing, existing components and data contracts. Spring Boot Gemini gateway and Supabase OAuth remain unchanged; no paid calls. Avoid new frameworks, databases, state libraries, chart libraries or dependencies unless necessary and justified. All actual financial data remains local. Preserve native IDs, backup/privacy settings and OAuth callback architecture.

## 4. Complete feature scope
Implement a configurable engine and twelve templates; library, customization and review; active trackers and contribution recording/linking; partial contributions, extra contributions, pause/resume/skip/reschedule/archive/completion; calendar and strategy-specific trackers; milestones and consistency; local growth illustration; adaptive Horizon/Rhythm suggestions; optional reminders; challenge history; backup migration and restore; responsive UI; regression and large-data checks; documentation; actual visual gallery and Android UAT handoff. No separate app or bottom-navigation tab.

## 5. Challenge catalog and calculations
All monetary amounts in PHP examples; use existing supported currency semantics, not a new currency system. Implement a data-driven schedule engine with template version and immutable stable opportunity identities. Separate planned targets from recorded actual savings. Do not make income or savings automatic.

| Template | Defaults and example total | Required configuration/behavior |
|---|---|---|
| 365-Day Peso | Day 1 ₱1, +₱1/day, day 365 ₱365; ₱66,795 | Start amount a, increment d, start date, duration/count, forward/reverse order, partial and flexible contribution dates. Exactly 365 opportunities even across leap years; any starting date. |
| Reverse 365-Day | ₱365 decreasing to ₱1; ₱66,795 | Reverse same arithmetic progression rather than separate engine. |
| 52-Week | ₱10, ₱20 … ₱520; ₱13,780 | Start amount, increment, number of weeks, weekday, first eligible date. |
| Fixed Savings | ₱20/day ×365 = ₱7,300 | Amount, frequency and count/date range; daily, weekly, fortnightly, monthly and custom. Other examples ₱10/day=₱3,650, ₱50/day=₱18,250, ₱100/day=₱36,500, ₱500/week×52=₱26,000. |
| 30-Day Starter | ₱10 increasing ₱10/day to ₱300; ₱4,650 | Lower configurable amount/increment; fixed ₱10/day alternative=₱300. |
| 100 Envelope | ₱1…₱100; ₱5,050 | Count, multiplier; ₱5 multiplier=₱25,250. Manual selection, any order, optional affordable unfinished envelope suggestion, partial funding, filter available/completed. No mandatory random draw. |
| Payday | ₱500×24 semi-monthly paydays=₱12,000 | Actual configured frequency/dates (weekly, fortnightly, semi-monthly, monthly, custom). Derive count rather than assuming 24. Planned payday is not evidence of receipt. |
| Percentage of Income | 10% of actual ₱5,000=₱500 | Configurable percentage e.g. 5%, 10%, 20%; eligible actual income only; user confirms/reduces/declines; stable source identity; deduplicate; reconcile changes/deletion; no auto transaction. |
| Spare Change | ₱47 rounded to next ₱10 suggests ₱3 | Round-up increment e.g. ₱5/10/20/50; exact multiple suggests 0. Original expense unchanged. One suggestion per eligible source per challenge; prevent duplicate recording and reconcile source edits/deletion. |
| No-Spend | User-defined 7 or 30 days; no guaranteed saved amount | Discretionary categories only, user check-ins, optional real contribution; successful days and actual saved money separate. Never promote avoiding essentials or invent avoided expenditure as savings. |
| Custom Target | e.g. ₱30,000 in 180 days | Name, purpose, target amount/date, frequency, optional initial planned amount/notes. Generate exact centavo schedule; adjust remainder so total matches target. Actual initial savings only if separately confirmed. |
| Savings Bingo | Configurable 3×3/5×5 tiles, e.g. ₱20/50/100/200/500 | Persist tile configuration and amounts, any order, partial funding, row/column/board completion based on real funded tiles; no gambling, paid rewards or leaderboards. |

Arithmetic progression total: `n * (2*a + (n-1)*d)/2`. Reverse is same sum. Fixed total `n*a`; envelope multiplier `m*n*(n+1)/2`. Round-up in integer minor units: `(increment - (expense % increment)) % increment` for eligible nonnegative amounts. Define percentage rounding and test boundary cases; do not suggest transfers based on anticipated income. Dynamic/event-driven methods do not promise a fixed total when future receipts/expenses are unknown.

### 365-day monthly commitment reference (start 2027-01-01)
Jan 496; Feb 1,274; Mar 2,325; Apr 3,165; May 4,216; Jun 4,995; Jul 6,107; Aug 7,068; Sep 7,755; Oct 8,959; Nov 9,585; Dec 10,850. Total ₱66,795, average ₱183/day, max ₱365. Compute from generated schedule and grouping by local calendar month, not hardcoded values. Clearly preview the increasing commitment, not just the attractive yearly total. All totals exclude interest.

## 6. Creation flow
1. **Explore challenges**: plain-language categories Start small, Save a little every day, Save every week, Save when money arrives, Save at your own pace, Make saving fun, Create your own. Cards show description, example, frequency, possible total (or variable), commitment level Easy to start/Consistent/Increasing commitment/Flexible. Avoid ranking people by amount.
2. **Make it your own**: name, purpose, relevant start/target dates, duration, frequency, amount, increment, percentage, board options and reminder preference. Only show applicable fields. Validate as user edits.
3. **Review your plan**: possible total, average, max, end date, first five contributions, monthly commitment where applicable, change/pause options; clear unknowns for event-driven methods.
4. **Start challenge**: explicit confirmation; create plan and stable opportunities, never actual savings records. Support custom dates rather than forcing January 1 or a payday.

## 7. UI and mobile design
Reuse actual Calm Sky tokens and components. Reference colors: primary #396A9A; deep blue #244D74; powder blue #DDEBF9; cloud white #F3F7FB; soft slate #52677C; midnight blue #243247; brand #315C87. Preserve semantic success/warning/error colors, logo, type, spacing and desktop functionality. Approved principle: progressive disclosure, not desktop compressed onto phone. Bottom nav unchanged: Home | Expenses | Savings | Insights | More. Keep filter bottom sheets on Expenses, Income, Savings. No unrelated redesign.

### Savings main screen (mobile wireframe)
```
Savings — Small steps make a difference.
[Total recorded savings ₱15,210 | selected period]
[+ Record savings]
Your challenges                         Explore
[365-Day Peso Challenge | Emergency fund]
[₱210 of ₱66,795 | progress | 20/365 funded]
[Today's suggested amount ₱21]
[Record contribution]  View challenge
[View all challenges] (if more than preview limit)
Savings history                         Filter records
[compact record rows, existing pagination]
[existing bottom navigation]
```
Illustrative synthetic values. Ledger total is period-scoped; challenge total lifetime-scoped. Show a small bounded number of active cards (suggest one or two; document choice). No giant calendars, duplicate charts or mandatory Grow setup. Existing saving CRUD/search/filter and pagination remain available for nonparticipants. Explore opens a mobile bottom sheet or dedicated route suited to viewport, using existing modal conventions.

### Challenge detail
```
< Back                                  More
365-Day Peso Challenge / Emergency fund
₱210 saved of ₱66,795   [progress]
20 / 365 opportunities funded
Today's suggested amount ₱21
[Record savings]
Save a different amount | Skip or reschedule
Your progress [Calendar | History]
Milestones (expandable)
Challenge details (expandable)
```
One primary action. Present relevant next opportunity, actual saved amount, planned total or variable target, and meaningful progress. Secondary details on demand. Support pause/resume, edit metadata/future plan, completion/archive, history. Show accurate labels even when skipped, paused or overdue.

### Contribution sheet
Reuse approved bottom-sheet style; show challenge, opportunity, suggested amount, editable actual amount, date and notes. Allow new ledger record or link eligible existing savings record; no repeated entry. Explicit confirmation, pending/loading and error states, disable repeated taps, idempotency and success feedback. Close without saving leaves data unchanged. Preserve focus and Android Back behavior.

### Trackers
Daily: selected-month date grid, accessible per-day details; weekly: compact paginated progression; envelope: compact grid with filters; bingo: persisted tiles and completed lines; custom target: progress bar; percentage: eligible source and contribution history; spare change: source suggestions; no-spend: check-in calendar and separate actual savings. Long schedules paginated by month/page, never 365 large cards on main screen. States: upcoming, available, partially funded, funded, skipped, rescheduled, paused. Use text/icons as well as color. Distinguish skipped from missed; allow backdated actual saving where valid and explicit.

## 8. Motivation and habits
### 8.1 Milestones
First contribution; first ₱100/500/1,000; 25/50/75% of target and target achieved (only where a monetary target exists); 7/30 actual saving days; challenge completion. Derive achievement truth from actual activity; store acknowledgement/event keys if necessary so reload, restore or navigation cannot repeatedly celebrate. Edits/deletes reconcile monetary progress and current eligibility; historical acknowledgement is distinct from current truth.
### 8.2 Flexible consistency
Days saved this month, total distinct saving days, completed check-ins, consecutive saving days where meaningful. A skipped day never erases recorded savings. Optional streaks, secondary to money progress. No pressure or public competition.
### 8.3 Growth visualization
Use a lightweight accessible SVG or existing component with stages Seed, Sprout, Growing, Flourishing, Completed. Tie growth to actual progress, not elapsed time. For variable-target challenges use transparent activity thresholds or omit percentage; avoid invented target. Respect reduced motion, no heavy animation framework.
### 8.4 Copy
Every peso counts. Small steps make a difference. Save what you can today. Another step toward your tomorrow. You can continue another day. Your progress is yours. Avoid failure labels, shame, compulsory streaks, comparing users or manipulative notifications. No leaderboards.

## 9. Adaptive Savings / Horizon
Reuse existing confirmed-funds, upcoming bills, protected reserves, actual ledger, scenario and reconciliation logic. Do not create a competing balance engine. Derive contextual guidance from current valid Horizon output, not expected income or an invented balance.

Example: ₱250 planned, ₱180 estimated flexible funds. Explain that commitments leave limited spending room; offer save a smaller amount, reschedule or skip. Distinguish sufficient estimated funds, limited, shortfall, unknown, unconfigured and reconciliation-required states. Unknown is not zero. Do not promise a contribution is safe/affordable, do not block recording money already genuinely saved, and never move funds automatically. Estimate depends on complete records and horizon dates.

Suggested amount can consider remaining target, planned amount, available room and other active challenges. Avoid independently allocating the same room to each challenge. Provide combined planned preview, deterministic priority ordering or user priorities; no auto-redistribution. Recompute after real savings, never silently deduct planned amounts from actual Horizon balance. Show expected-income scenarios separately and only if explicitly selected; default guidance excludes uncertain receipts. If existing Horizon is unavailable/stale, present neutral guidance and let users manually record. No AI dependency.

## 10. Rhythm integration
Payday can suggest configured payday schedule; Calendar supports daily/weekly/monthly independent of receipts; Flexible supports custom dates/checkpoints; Free Flow requires no active cutoff. Changing Rhythm never deletes plans, resets progress, duplicates contributions, rewrites history or silently changes dates. Challenge owns stable schedule; any adaptation explicit and prospective. Verify existing ledger can record savings with or without `cutoffId` using supported domain rules; do not invent synthetic salary or income.

## 11. Lifecycle and schedule editing
Draft (if needed), Active, Paused, Completed, Archived. Define separate opportunity statuses and actual funding derived from linked ledger entries. Pause/resume, skip, reschedule, partial and extra contribution, manual finish, archive, metadata edits and future schedule changes. Keep historical identities, original dates, amounts and actual records; show schedule/target impact before confirmation. No silent catch-up or increased future amounts, no missed savings treated as debt. Distinguish all opportunities resolved from target amount reached. Define completion per strategy: monetary target, fully funded tiles, or habit check-ins; allow explicit finish short of target and label accurately. Archiving never deletes ledger. Document whether missed dates remain open/rescheduled and how paused schedules behave; no implicit schedule changes. Edits to completed/archived records must reconcile reported actual progress.

## 12. Architecture and domain separation
Follow feature-oriented conventions; illustrative `src/features/savings-challenges/{components,pages,hooks,services,schemas,engines,templates,utils,tests,index.js}`. Catalog defines versioned configuration/defaults/descriptions/constraints. Deterministic engine schedules, totals, progress, milestones and summaries. Contribution service handles atomic creation/linking, idempotency and reconciliation. Adaptive service consumes existing Horizon/Rhythm outputs. Reminder service handles platform capability, scheduling and cancellation. UI calls domain services rather than performing financial arithmetic in page components. Do not change backend unnecessarily.

## 13. Persistence and money precision
Inspect schema/version and choose next additive Dexie migration. Conceptual stores (adapt to conventions):
- Challenge: id, templateType/version, name, purpose, status, currency, configuration, startDate, targetDate/targetAmount, created/updated/paused/completed/archived timestamps, schedule revision/priority if needed.
- Opportunity: id, challengeId, stable sequence/identity, originalScheduledDate, scheduledDate, plannedAmount, opportunityType, status/override, source identity if event-driven, timestamps.
- Allocation: id, challengeId, opportunityId, savingsRecordId (unique in initial model), timestamps; unique idempotency/request identity where needed.
- Optional milestone acknowledgement: challengeId, milestoneType/key, achieved/acknowledged time.
- Optional reminder preferences/managed notification identifiers.

Keep progress derived from ledger and associations; no second independent savings ledger or stored duplicate aggregate balance. Use integer centavos/minor units with exact conversion at legacy ledger boundaries; bound durations/counts, input sizes, currency, dates, positive/nonnegative values and overflow (safe integer arithmetic or established exact approach). Reject malformed configs/amounts; date-only calendar arithmetic across timezone, DST, leap and month-end; persist ordering and recurrence anchors. Stable schedule identity survives date changes. Use existing monetary/domain conventions and explicit rounding tests.

## 14. Financial integrity (release-blocking)
Authoritative source is existing savings ledger. Plan → user confirms actual money set aside → create OR link exactly one savings record → associate with exactly one challenge → derive progress → existing Horizon/Reports/Insights. One savings record cannot count toward multiple challenges, nor multiple opportunities in v1; multiple distinct records may fund one opportunity. No duplicate contribution from double tap, retry, refresh, repeated source suggestion or restore. Enforce uniqueness in persistence, not only UI. Atomic Dexie transaction spans required stores and existing validation; failure leaves no orphan records/links or incorrect opportunity state. Do not duplicate actual amounts in aggregate reports.

Partial contributions sum actual linked records; fully funded only when required amount reached or explicitly resolved under documented rules. Skipping is not full funding. Extra savings displayed accurately; visual percent may cap, actual money must not. Do not allocate excess silently. Record edit/delete must recalculate/reconcile associations, opportunity, milestones, completion and Horizon/Reports/Insights. Source income/expense edits update suggestion eligibility and planned values without rewriting genuinely saved ledger records. Apply existing withdrawal/reversal semantics only after inspection. Archiving preserves ledger; linking validates existence, eligibility, currency and uniqueness. Actual money movement, banking, deductions and automatic monetary transactions are out of scope.

## 15. Backup, restore and migrations
Include all Grow stores and preferences in existing JSON backup/versioning, import validation, reset and partial restore behavior. Additive upgrade preserves every existing record, cutoffs, Rhythm and Horizon. Legacy backups without Grow remain importable. New backup round-trip exact; import never generates money. Validate referential integrity, duplicate links, source identities, invalid configs, currency and malformed data; reject or explicitly reconcile invalid associations. Partial restores must remain atomic/consistent and explain reconciliation requirements; no silent broken progress. Reset follows current app safeguards. Do not revive deferred legacy savings goal CRUD. Document whether older APK can import newer backup; do not imply backwards compatibility without evidence. Preserve package ID and existing data.

## 16. Deterministic personalized suggestions and AI boundary
Rules: irregular/no income → configurable small fixed/flexible plans; weekly Rhythm → weekly template; configured payday → payday plan; short time preference → 30-day; unknown Horizon → all templates with neutral explanations; limited room → smaller optional amount or defer. Explain why, never classify by occupation or guarantee affordability. Existing Gemini/Horizon AI preserved but no new routes, flags, API calls, financial payload or cloud dependency. Keep cloud feature gates disabled in offline UAT. New AI feature requires separate approval/privacy review.

## 17. Reminders / native notifications
In-app reminders work offline. Native local notifications only if compatible existing infrastructure or minimal Capacitor dependency; explicit opt-in and permission prompt only when enabling. Time and schedule selection, cancellation when paused/archived/disabled, reconcile changed dates/settings, stable IDs, no duplicates, timezones/device date changes, denied permission fallback. No remote push. Discreet default lock-screen copy: “Sulyap — Ready for a little progress today?” No amount, purpose, financial balance or sensitive context by default. Avoid notifications for every missed contribution; use respectful bounded schedule. If native runtime unverified, say so, keep in-app behavior and document pending Android/iOS verification. No claims of permission or notification delivery without tests.

## 18. Home and navigation
Preserve compact mobile Home and urgent bill/shortfall priority. At most one optional relevant compact reminder: “A little progress today — Your next savings contribution is ready. [View challenge]”. Hide when irrelevant, support dismissal/disable; no competing hero, extra bottom nav, charts or list of all active plans. All Grow detail lives in Savings.

## 19. Reports and Insights
Actual linked Grow contributions already appear through normal savings ledger. Never add challenge total again. Optional challenge-specific lifetime view: amount saved, count, target progress, average actual, contribution calendar, planned vs actual, remaining target and completion summary. Distinguish period ledger totals vs lifetime challenge progress, actual vs planned vs hypothetical. No report clutter; reconcile with ledger and existing Horizon calculations.

## 20. Accessibility and responsive verification
Widths 320, 360, 390, 430, 768, 1440 CSS px. Check no horizontal overflow; touch targets preferably ≥44×44; readable text, contrast, non-color states; labels, keyboard/focus management, screen-reader progress, reduced motion; safe areas, Android Back, keyboard/form scrolling, long names and large peso amounts; empty/loading/error states. Preserve desktop full functionality. Validate actual mobile browser/device where available; DOM tests alone do not prove visual or device readiness.

## 21. Tests (mandatory, no weakening existing tests)
Establish baseline on recovered source; expected historical 1,211 tests (not a guarantee). Use existing test framework and conventions. Cover at least:
- Calculation: all fixed and progression totals in §5, arbitrary a/d, reverse, exact minor-unit arithmetic, custom remainder, round-up exact multiples, income percentage, zero/negative/invalid/overflow, stable envelope/bingo, no-spend without invented savings, variable totals.
- Dates: leap years, exactly 365 days across leap year, month-end anchors/February/year boundaries, midyear start, weekly/fortnightly/monthly/custom/payday, timezone changes, missed periods, pause/resume/skip/reschedule, Rhythm changes, completion.
- Integrity: create plan with zero actual records; one confirm one record; link existing zero new; idempotent repeated submits/retries; partial/multiple records per opportunity; unique record link; edits/deletes/archives; rollback; source changes; report/Horizon no double count; combined multiple challenge estimates; unknown funds and expected income excluded; no auto movement.
- Persistence: fresh install, migration, old/new backup import/export, malformed/duplicate/missing links, partial restore, reset, offline and restart.
- Interactions: explore/select/customize/review/create; record/link/partial, edit/delete; month navigation; envelope/bingo; no-spend; pause/resume/skip/reschedule/archive/finish; adaptive warning; reminders permission/fallback/dismissal; no challenge user; original filters, navigation, focus and accessibility.
- Large data: ≥365 opportunities, 100 envelopes, hundreds of ledger entries, multiple active and archived/completed plans, long labels and large amounts; keep main pages bounded.
- Full frontend `npm run test`, `npm run lint`, `npm run build`; run existing non-mutating dependency audit where possible. If backend changes necessary run full applicable Maven regression. Report actual commands/exit codes, counts, skipped/failures; no fake passing results. Investigate failures instead of removing coverage. Device/browser/native evidence reported separately.

## 22. Consolidated phases
0. Source recovery, inspect instructions/domain and establish baseline.
1. Catalog, deterministic engine, schema validation, schedule/progress tests.
2. Dexie migration, ledger transactions, reconciliation, backup, financial integrity tests.
3. Savings integration, library/setup/detail, contribution sheet, all trackers.
4. Milestones, consistency/growth, lifecycle, history and completion.
5. Adaptive Horizon and Rhythm guidance with multiple challenges.
6. In-app and optional native reminders, permissions/privacy and scheduling.
7. Full regressions, responsive/browser/accessibility/large-data/offline and restore checks; Android/iOS asset sync.
8. Docs, actual gallery, Android UAT or standalone handoff, final local checkpoint.
Work through every phase without stopping for routine approval. If a genuine blocker occurs, preserve validated work and explain exactly what remains. No scope creep or unrelated dependency upgrades.

## 23. Actual visual review deliverables
Prepare actual screenshots from running React app or interactive offline HTML gallery of the real bundled components using synthetic data only. Cover: no active challenges; library; 365 setup; monthly commitment preview; active daily; contribution sheet; envelope; bingo; target; adaptive warning; paused/completed/history; multiple active; busy ledger. Include small phone widths and desktop if possible. Clearly label actual screenshots vs interactive app vs illustration, never claim visual verification if browser missing. No personal financial records.

## 24. Native build/UAT handoff
Sync existing Capacitor Android and iOS assets, preserve package ID `com.vier.pesopilot.personal`, branding, OAuth callback, native privacy settings, cleartext restrictions and automatic backup restrictions. Verify actual required SDK/Gradle/JDK. Historical Windows success: Node 24.16.0, Android SDK 36, JDK 21.0.10 (Android Studio JBR). If toolchain available build debug UAT, verify package/signature, record SHA-256/path; no production credentials/flags. If not, provide self-contained standalone exact source + manifest/hash + Windows script, no Git prerequisite. Reuse verified script pattern `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Build-Android-UAT.ps1 -JdkHome "$env:ProgramFiles\Android\Android Studio\jbr"` with correct source hash and expected output. Do not redistribute private signing keys; same local debug key for in-place UAT update, backup first, never instruct uninstall on signing conflict without protecting records. Separate Android build vs actual device install; iOS compile requires appropriate macOS/Xcode; report sync and runtime separately. Native permission/notification, safe areas/status bar, keyboard, Android Back, persistence and backup restore are device acceptance gates.

## 25. Documentation
Update Source of Truth, Development Tracker, Decision Log, frontend architecture, domain/database, privacy/security as relevant, mobile/UAT and backup docs. Inspect actual docs; if older snapshot lacks latest changes, record provenance and reconcile rather than invent history. Dedicated Grow spec if helpful; no conflicting duplicate requirements. Document catalog formulas, schedule/lifecycle rules, migration, integrity, adaptive semantics, reminders, evidence, release blockers, approved scope expansion and no revival of legacy goals.

## 26. Isolation and security
No finance data sync to Supabase; no real data in screenshots/tests/logs; no secrets, credentials or signing material in archive/commits; no paid Gemini calls; no new cloud activation; no Render/Vercel production changes, deployment, merge to master, force push or Business V2 changes. Preserve unrelated monorepo work. Local checkpoint only unless separately authorized remote push. Keep old backend compatibility as separate gate if archive cannot verify it.

## 27. Definition of done
All 12 templates, creation/customization, exact schedules, actual contribution/link, ledger integrity, four Rhythms, Horizon guidance, partials/lifecycle, trackers, milestones/consistency, offline and backups/migration; approved mobile UI and filters; regression/lint/build; native asset sync; documentation and clean local checkpoint; isolation. Native runtime, full backend compatibility/live AI (not needed for offline Grow), device testing and release distribution are separate gates. Explicitly mark unverified/incomplete requirements; never call entire initiative release-ready if these are pending.

## 28. Final handoff report
A. Executive summary and actual completion; B. Feature matrix; C. Verified template totals; D. architecture/schema/migration/ledger; E. actual UI gallery and navigation; F. adaptive/Rhythm/multiple challenges; G. baseline/new/final tests, failures/skips, lint/build/audit, responsive and backup evidence; H. native compile/APK/signature/hash/iOS/notification status and device gates; I. actual branch/start HEAD/recovery provenance/final commit/scope/working tree/push/isolation; J. blockers, assumptions, compromises, decisions and next steps. Suggested final commit: `feat(sulyap): implement Grow savings challenges and adaptive saving experience`. Local commit only; report exact SHA if created. Do not claim Git checkpoint 23b5937 was recreated when only its archive was restored.

## 29. Final principle
Rhythm helps users manage today. Horizon helps users understand tomorrow. Grow helps users build toward tomorrow. Simplicity, financial accuracy, privacy, flexibility and Calm Sky throughout. Proceed with complete consolidated implementation once the source recovery gate passes.

**END OF SPECIFICATION — Sections 1–29 included.**
