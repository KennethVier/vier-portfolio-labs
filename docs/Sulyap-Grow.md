# Sulyap Grow

Small steps toward a better tomorrow.

## Scope and provenance

This addendum covers Personal only. The [approved specification](Sulyap-Grow-Implementation-Spec.md) supersedes the original Savings MVP limits for Grow. The original documentation and gateway in this checkout predate the mobile frontend. The isolated branch began at fd2d5fc78e60c7b2d56390ae52813d6bf8763fad. Recovery commit e62696827cbd9a2b9dbff96fbe07dfcd8bba7a01 contains the 585 Personal files from the archive labelled 23b59377392cf1a9872f7a6ad91bc6bf92df2c9e. Its 586th file, the synthetic backend fixture, already matched. Both copies of the source ZIP hashed to 3c8a241460e2b3d0563f241e78ef6ead32d8cb4a926aa96dfd0541eaa2d7ecd4. Recovery replaced only the Personal subtree, including removal of the stale PesoPilot SVG. No claim of historical Git ancestry is made.

## Using Grow

Open Savings and choose Explore. Adjust a template, check the preview and choose Start challenge. The regular Savings total follows the current period or month. The active previews (one on compact screens, up to two on desktop) show lifetime progress. View all includes paused, finished and archived challenges. Use the tracker to choose a particular step. Record contribution lets you change the amount or link a previously unallocated record. Extra savings stays separate from individual steps. Edit or delete the underlying record in Savings history. Deleting removes the associated link. Ordinary ledger search, pagination and filter sheets remain available.

The main Savings and report calculations still use the original ledger. There is no withdrawal or negative transaction feature here. No-spend check-ins never move money. Only discretionary habits are offered. Use the purpose and notes to describe the intended habit. Essentials take priority.

## Calculation and schedule rules

The catalog and generator live in src/features/grow/engine.js. Schedule version 1 uses integer hundredths of the selected currency, positive amounts with at most two decimal places, a maximum plan of 100 billion minor units and up to 3,660 steps. A challenge retains its starting currency. Older untagged ledger records use the app's single currency convention. There is no FX conversion. Avoid changing the account currency to reinterpret existing balances.

* Daily, reverse, weekly and starter plans use n × (2a + (n − 1)d) / 2. Reverse changes order. Weekly starts on the first chosen weekday on or after the start. Day counts cross leap years normally. All schedule dates are civil dates using UTC calendar operations and local today.
* Fixed and payday use the generated count times the chosen amount. Use an end date or explicit count, or list custom dates in order. Month-end anchors clamp to the last available day. Two monthly dates use a first day up to 27 to avoid collisions. Payday offers the current Rhythm dates. Changing Rhythm later never moves existing steps.
* Envelope uses m × n × (n + 1) / 2. The smallest remaining step is suggested and any open tile can be selected. Bingo repeats the saved list in row order. Row and column recognition depends on full funding. Excess stays on the chosen tile.
* Custom targets reserve the optional first installment, divide remaining cents using integer floor and place the residual in the last installment. Every installment must be positive. Editing a future step changes the total by the displayed difference.
* Income uses actual recorded movements and basis points rounded half up. Change uses (unit − expense mod unit) mod unit. Zero suggestions disappear. Expected income, excluded or review movements and future dates are omitted when Horizon is available. Source edits recompute amounts and deletion removes the suggestion. A confirmed reduced amount resolves that suggestion. Actual linked savings survive source changes. A skipped suggestion may be reopened explicitly.
* No-spend uses separate check-ins. Monetary challenges reach the goal on cumulative actual savings. Boards need all tiles and no-spend needs all check-ins. Event plans have no promised total and finish manually. Manual finish and archive preserve history. A derived goal can reopen on ledger changes unless explicitly finished. Milestones are current facts without one-time popups, so navigation and restore cannot replay them.

Pausing preserves all dates. Skips do not reduce the target. Unfinished days remain open and never increase future amounts. A user can move an unfunded step, change future amounts, and edit details or reminders. Original dates and amounts remain derivable from the versioned template and immutable configuration. The ordinary tracking view prioritizes today then future steps, with older dates accessible through the tracker.

## Storage and restore

Dexie v3 adds challenges keyed by UUID with config, timestamps, revision and sparse step overrides, and allocations keyed by request UUID with unique saving and optional event indexes. The event key combines challenge and source ID. A read/write transaction verifies the plan revision, checks the ledger, invokes the ordinary Savings service or validates a link, inserts one allocation and advances the revision. An error rolls the transaction back. Distinct records can fund one step. Eligible savings have a positive minor-unit amount, an integer ID, no historical goal, and a date between challenge start and today. Link deletion is transactional. Amounts, progress, history, achieved milestones and streaks are derived.

JSON retains the PesoPilot v1 envelope with growVersion 1. Legacy full backups without Grow restore with empty Grow stores. Full restore replaces local records. Export first and keep the file private. Use the same or newer Grow build to restore because older apps may ignore new stores. Selective plan/link restore and selective ledger replacement with existing challenges are rejected to prevent ID reuse. Settings-only and other unrelated imports follow existing reconciliation rules. Reset clears all stores.

## Guidance and reminders

Horizon uses confirmed funds, reserves, reviewed movements and outstanding commitments through the current period end or the existing seven-day fallback. The combined preview covers open dated steps in the window plus one suggested step per undated board. No catch-up, expected receipts, deductions or per-challenge allocation of the same funds. Missing or uncertain balances require review. Users may record money already saved.

In challenge settings choose a local time and cadence. Clear the time to disable. Home shows at most one relevant reminder below urgent attention. Device scheduling requires a separate enable action on supported Capacitor builds. The local notifications plugin is the only added production dependency. It handles offline OS scheduling. Denial leaves in-app reminders available. The app reconciles a rolling seven-day window on changes, focus and minute ticks. One generic reminder per day uses the earliest eligible future time. Delivery can be delayed by the system. Reopen the app to renew the window. No exact alarm, push service or financial lock-screen text is required.

## Acceptance and handoff

Run npm ci, npm run test -- --maxWorkers=2, npm run lint, npm run build and npm exec -- cap sync in apps/pesopilot-web. For synthetic gallery checks run npm run dev and use scripts/growGallery.py with Python Playwright and local Chromium in a fresh browser context. The gallery is a screenshot viewer of the real app. No production records are required.

On Windows extract the standalone UAT package and run the included PowerShell script with JDK 21, Node 22+ and Android SDK 36. It builds a debug APK, checks the application ID and signature, and outputs SHA256.txt. Keep the existing debug key and export a backup before updating. Stop on signing conflict and preserve local data. Native acceptance requires a physical installation, safe areas, keyboard and Back behavior, offline restart, update migration, restore, permission denial, opt-in, cancellation and time-zone changes. iOS compilation needs macOS and Xcode. The older Spring gateway does not establish the mobile Horizon signal contract. Keep VITE_HORIZON_AI_ENABLED=false and leave cloud credentials unset.

## Initial implementation verification

Recovered baseline passed 1,211 tests in 118 files. Final run passed 1,251 in 121 files with no skips. All 27 engine tests passed separately under Asia/Manila and America/New_York. Lint, production build and Capacitor Android and iOS sync passed. The bundle has a large-chunk warning. The Chromium run created all twelve templates, exercised partial savings, linking, pause, month selection and no-spend, and measured the board at 320, 360, 390, 430, 768 and 1440 CSS pixels. No horizontal overflow was detected in the measured containers. These checks do not certify every screen or accessibility technology.

The initial audit identified seven affected packages, including cross-spawn in Windows tooling. See the acceptance update below. This checkout lacks Android SDK 36 and Xcode. Native runtime and Windows build remain unverified.

## Independent acceptance update

The acceptance run passed 1,272 tests in 122 files, including 21 new adversarial cases. Each of two time zones passed all 61 Grow tests. Both npm audits reported zero remaining advisories after targeted dependency updates and the move to Capacitor CLI 8.7.2. Build, lint and Android and iOS sync passed. Platform compilation, signing, installation, real notifications, hardware keyboards and assistive technology remain device acceptance items.

Reactive reads use readCurrentCutoff, leaving period changes to existing lifecycle operations. For amount goals, suggestions and combined estimates stop at the remaining target even after extra contributions. A step retains its full unfunded amount. Board growth uses funded amounts capped per tile, and every tile must be filled to complete. Unreviewable source movements are hidden when Horizon cannot load. Restore rejects future-dated linked savings and future habit check-ins. Check the local date before restoring. Inexact jobs keep their original time when delayed. Dismissal suppresses the day's competing reminders.
