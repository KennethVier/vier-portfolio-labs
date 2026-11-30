# PesoPilot Personal V1 — Mobile-first UI refresh

**Status:** Implemented on the isolated mobile development branch; review and device acceptance pending.
**Scope:** PesoPilot Personal V1 only. No changes to the Business POS, financial
rules, ledger schema, financial data synchronization, provider adapters, auth,
consent, database quotas, prices, hosting, or production release.

## Direction: Calm Sky — clarity and control

Owner selected Calm Sky on 2026-11-30. The reviewed blue palette replaces
Forest Teal on the mobile development branch. Layout, data, workflows and
semantic success/warning/critical colors remain unchanged.

The supported mobile and desktop application uses one React design system.
The original dense financial workstation is refreshed for everyday touch use,
while retaining the same reliable calculations and local-first model. The
self-hosted Inter, IBM Plex Sans, JetBrains Mono, and Material Symbols fonts
are retained. The approved Sulyap brand uses a neutral Calm Sky horizon mark.

This document amends the original visual reference on the mobile branch, not
the behavior or financial authority of the existing Source of Truth. The
production baseline remains unchanged until a reviewed release.

| Token | Value | Purpose |
| --- | --- | --- |
| Background | #F3F7FB | Quiet neutral canvas |
| Surface | #FFFFFF | White cards and controls |
| Text | #243247 | Primary text |
| Muted text | #52677C | Supporting text |
| Outline | #5C7287 | Accessible secondary labels |
| Primary | #396A9A | Muted blue action and active state |
| Primary fixed | #DDEBF9 | Soft active-state background |
| Balance hero | #244D74 to #3C6587 | Current cutoff cash balance |
| Success | #19764E | Positive semantic indicators |
| Warning | #91520B | Caution and budgets |
| Critical | #B72E3B | Errors and negative conditions |
| Card radius | 16–20px | Rounded panels |
| Mobile navigation | 5 tabs | Home, Expenses, Savings, Insights, More |

The complete semantic palette remains in `src/styles/theme.css`, so the shared
components update consistently. Use text and icons as well as color for status.
No unrequested dark-mode behavior or remote asset/font dependency was introduced.

## Sulyap — visible personal-app identity

Owner selected **Sulyap** (a glimpse) on 2026-11-30. The Personal V1
app's display name, browser title, home/sidebar wordmark, help/welcome/settings
copy, native launcher labels, favicon, Apple touch icon, and Android/iOS
launch and icon assets now use Sulyap. The neutral horizon mark has no
currency or wallet symbolism; the visible sidebar subtitle is "Personal
workspace". It is a discreet name and icon, not an app lock or encryption.

- Keep `com.vier.pesopilot.personal`, the OAuth callback scheme and native
  origins, Dexie database name/version, persisted storage keys, backup format
  (`app: "PesoPilot"`, filenames and cache directories), AI headers, provider
  configuration, APIs and service/project identifiers exactly as before.
  Existing backup validation and import compatibility remain intact.
- Design source: `public/images/sulyap-mark.svg`; regenerate the native
  icon and splash PNGs and Apple touch icon using
  `python scripts/generateSulyapAssets.py` (design-time Python, Pillow,
  Inkscape only). No application dependency changes.
- Name availability and platform store acceptance are not yet checked.
  This is a development-branch identity trial; actual device update and
  existing-data continuity must be verified before release.

## Screen changes

- Overview: dedicated remaining cash hero using the existing canonical value,
  actual income/expenses/savings totals, salary-cutoff state, quick actions,
  existing risk messages, spending chart, recent records, recommendations,
  allocation table, and cutoff details. No invented balance, trend, or financial
  health score.
- Expenses: explicit page heading, two-column mobile KPI layout, rounded
  filters, category icon cards, touch-friendly forms, existing pagination and
  search. Keep create/edit/delete confirmations and validated records.
- Insights: shared readable cards, improved Gemini presentation; optional consent
  and account checks are untouched. No generation triggered by visual refresh.
- Shared shell: desktop grouped navigation, fixed mobile bottom tabs, More drawer
  containing every existing primary route, notifications, help and safe areas.
  Existing direct routes remain unchanged.
- Shared controls: larger touch targets, responsive feedback/dialog layouts,
  focus indicators, 16px mobile inputs, reduced-motion support and readable
  numeric labels. Native device and assistive technology checks remain pending.

## Evidence

- Full original regression suite and four new responsive-navigation tests:
  1,126 tests across 109 files passed.
- Chromium browser smoke with ephemeral generated QA records and external
  network blocked: 11 primary routes at 320px, 390px and 1440px, no page-level
  horizontal overflow or script errors; mobile More drawer/navigation, expense
  add/edit/delete and search passed. No real user records or external API calls.
- Web production bundle and Android/iOS Capacitor asset sync passed. Android APK
  and Xcode native compilation, real-device storage, keyboard, OAuth and Gemini
  end-to-end tests remain pending.
- Sulyap branding checkpoint: 1,127 tests across 109 files; lint, web
  production build and both native source syncs passed. Five routes at 390px
  and 1440px confirmed the Sulyap title, approved Calm Sky theme and
  navigation, with no document overflow, browser script errors or external
  requests. Static checks confirmed unchanged DB/backup/auth/API identifiers,
  valid launcher labels and readable PNG assets.
- Visual preview is based on actual rendered app screens with synthetic data.

## Release gates

1. Owner review of the proposed design and any revisions.
2. Real Android/iOS installation and offline/online acceptance per the mobile
   architecture plan. Verify touch, notch/home indicator, system keyboard,
   app back behavior, native backup sharing and Google OAuth.
3. PR review and approval before integration into master or production deployment.
