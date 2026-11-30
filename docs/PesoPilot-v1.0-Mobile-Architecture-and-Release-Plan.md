# PesoPilot Personal V1 — Mobile Architecture & Release Plan

Status: Mobile foundation and first design refresh implemented; native binary/device acceptance pending
Date: 2026-11-30
Scope: Personal V1 only. Owner selected Android **and** iOS. Existing web release at
`fd2d5fc78e60c7b2d56390ae52813d6bf8763fad` is the baseline. No Business V2 changes.

## 1. Design decisions

- Extend `apps/pesopilot-web` with Capacitor 8, generating real Android and iOS native
  projects. One React/Vite source of truth, existing routes, services, repositories,
  Dexie schema, calculations, and Spring Boot/Gemini API. Do not fork business logic.
- App/bundle ID and OAuth scheme: `com.vier.pesopilot.personal`. Native web assets
  are bundled from `dist`; no remote server URL, no live-reload URL in releases.
- Existing finance data is device/origin-local. No automatic cross-device sync,
  cloud database persistence, new financial features, or schema migration.
  Native and web install storage is separate; transfer via explicit JSON backup and
  validated IMPORT confirmation. A backup containing financial data is sensitive
  plaintext; the owner chooses its destination.
- Core financial app starts with no account/network. Gemini requires online access,
  optional Google sign-in and per-request consent exactly as on the web.
- Do not change production hosting, owner allowlist, API key, DB password, gateway
  quotas or billing plan as part of the mobile foundation.
- Full visual redesign is a separate follow-up milestone after mobile parity:
  mobile-first navigation, dashboard hierarchy, faster expense entry, readable
  charts, consistent forms, accessible typography and desktop adaptation. No
  calculation or feature scope changes. Confirm design direction before wholesale
  visual changes.

## 2. Foundation scope

- Capacitor configuration, Android Gradle and iOS Xcode/SPM source projects,
  generated app icons/splash assets based on the current PesoPilot mark.
- Platform OAuth adapter: use system browser for existing Supabase Google
  OAuth PKCE, exact callback scheme/host/path, authorization code exchange,
  warm/cold launch handling and duplicate suppression. No token-in-URL flow,
  provider token collection, printed secrets, or embedded Google login.
- Native backup export via app-private cache and native share sheet, best-effort
  cleanup after share; existing backup shape and validation untouched. Android
  FileProvider scoped to that export cache. Android automatic backup and transfer
  disabled by manifest and extraction rules. iOS Documents sharing not enabled;
  OS-level backup/data protection behavior and secure session storage require
  device-level evaluation before release; do not claim absence of OS backups.
- Safe-area layout support, bottom navigation, and first visual refresh are now
  implemented. See [Mobile-first UI refresh](PesoPilot-v1.0-Mobile-UI-Refresh.md).

## 3. Build / configuration

From the repo root:
```sh
cd apps/pesopilot-web
npm ci
npm run lint
npm run test
npm run mobile:sync
npm run mobile:android    # Android Studio
# On macOS with the supported Xcode toolchain:
npm run mobile:ios
```

Use Node version compatible with Capacitor 8. Android requires JDK 21, Android
SDK platform/target 36 and compatible build tools; generated Gradle wrapper is
version-controlled. iOS requires a supported macOS/Xcode environment and Apple
signing for installation on devices. Debug builds are for testing, not store
release. Do not enroll in paid plans or publish apps without owner authorization.

For local-only build, optional VITE settings can be empty. To test online Gemini,
set only the frontend public configuration in gitignored `.env.local`:

```dotenv
VITE_API_BASE_URL=https://pesopilot-service.onrender.com
VITE_SUPABASE_URL=https://tuhxxptutymzxkrthdre.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your_existing_public_publishable_key
```

Native OAuth / API deployment prerequisites (not modified during foundation):
- In **Personal V1** Supabase Auth redirect allowlist, add exactly
  `com.vier.pesopilot.personal://auth/callback`. Keep existing web redirects.
  Production web OAuth uses the existing Supabase callback in Google Cloud.
- Spring Boot CORS uses a comma-separated FRONTEND_ORIGIN. Verify Android/iOS
  runtime origins on physical devices before adding exact native origins
  `https://localhost` and `capacitor://localhost` alongside
  `https://peso-pilot-three.vercel.app`. Do not add wildcard CORS, bypass
  authentication, or permit cleartext. JWT owner subject remains the security boundary.
- Native build config contains only public publishable credentials and endpoint.
  Never include Gemini API key, database credentials, gateway token, signing
  keys, or any real financial data. No signing material in Git.
- Custom scheme is app-specific but not OS-domain-verified; PKCE prevents another
  app exchanging an intercepted authorization code without the verifier. Before
  broad distribution, review verified app/universal links and platform-backed
  secure session storage, and verify correct callback isolation on real devices.
- Existing production monthly/daily/rate/concurrency limits remain unchanged.
  Avoid additional paid test requests unless the owner explicitly requests them.

## 4. Acceptance gates

Foundation:
- [x] Existing web functionality and schema unchanged; complete web regression suite.
- [x] Mocked native OAuth callback admission and code exchange tests.
- [x] Mocked native backup sharing, cleanup and web fallback tests.
- [x] Web bundle builds and copies to both native target projects.
- [x] npm audit reported zero advisories.
- [ ] Build and install actual Android APK; run instrumented/device checks.
- [ ] Build and install actual iOS app on simulator/device; validate Xcode project,
  native app privacy manifest, signing and distribution.
- [ ] Confirm first-launch and relaunch in airplane mode; multiple route navigation,
  CRUD income/expenses/savings/cutoffs, reports, notifications, financial calculations;
  persist data across kill/restart and app upgrade. Verify Android back button,
  mobile keyboard and portrait/landscape safe areas.
- [ ] Validate export -> user-chosen Files location -> import across web/Android/iOS
  with synthetic records; test cancel, invalid file, transaction rollback, reset
  confirmation, and cleanup. No accidental changes to existing records.
- [ ] Native OAuth cancel/sign out/expiry/refresh/warm/cold callback; exact owner-only
  access, consent, denied other account, cloud AI graceful offline degradation.
  Use existing backend and budget; confirm mobile CORS and no background calls.
- [ ] Check Android OS backup exclusion and iOS data/session privacy, release build
  assets and credentials. Review platform store requirements before publication.
- [x] Initial mobile-first visual refresh, desktop adaptation and browser QA.
- [ ] Owner design acceptance, native UI QA and accessibility.
- [ ] Owner approval before merging to master, live deployment, signed app store
  distribution, or new charges. No Business V2 files/worktrees affected.

## 5. References

- https://capacitorjs.com/docs/getting-started
- https://capacitorjs.com/docs/getting-started/environment-setup
- https://supabase.com/docs/guides/auth/native-mobile-deep-linking
- https://capacitorjs.com/docs/apis/share
- https://capacitorjs.com/docs/apis/filesystem
