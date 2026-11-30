# PesoPilot Business V2 — production integration readiness

Owner requested integration with the existing live POS on 30 November 2026 (Asia/Manila). This branch is **not** a production cutover. It preserves the integrated acceptance candidate at `5463d621409f33d9dbf4136dedd9426e0e56a2e3` and adds fail-closed environment selection plus a private read-only backup preflight. Deployment, production configuration, provider writes, data migration and account/seat changes have not been performed.

## Verified target and rollback anchor

- Existing production URL: https://pesopilot-business-pilot.vercel.app/business
- Vercel project: `pesopilot-business-pilot`, `prj_A1glPZSLRVDlhF4XRwBZJlo0uEc4`
- READY production deployment: `dpl_A6v7nebWW4BSFfunZdgekYFBNKoj`, commit `3aa07150ee571b9c62eda94479977e3d702df579`, branch `test/pesopilot-ipad-preview`.
- Vercel environment-variable metadata returned zero visible and zero hidden production entries at inspection.
- Phase 0 business ledger lives in device/origin-specific IndexedDB (`pesopilot-business`). Git or Vercel cannot recover or copy that device's ledger. Do not clear storage, uninstall the app, restore over the live database, or move the production alias yet.
- Development `z5jxogiwe` and isolated security QA `z5rsr9s2v` remain unchanged. Neither is a production target. The earlier integrated acceptance and independent isolated security tests are evidence only for their actual scopes.

## Candidate configuration

`VITE_BUSINESS_ENV=production` and `VITE_BUSINESS_DEXIE_URL` must be set only for the verified production project/environment after the owner identifies and verifies the distinct production database. Do not set a dummy or development endpoint. These are public configuration, not operator secrets. A production-mode build rejects an absent, malformed, development or QA URL. Runtime production access is limited to the exact public production origin, selected URL and distinct realm `rlm-pesopilot-business-prod`. The production IndexedDB base name is distinct and bound to the database ID; the addon independently appends its host ID. The unchanged personal and Phase 0 ledger stores are not used as the cloud operational cache. Development continues with its current endpoint and realm on localhost or an explicitly configured separate protected preview origin (`VITE_BUSINESS_DEV_PREVIEW_ORIGIN`); the live project aliases cannot connect to development.

The build configuration is not an authorization boundary against arbitrary third-party clients. Provider permissions, restricted admission and realm/role enforcement must be verified independently.

## First gate — owner backup preflight (read-only)

On each actual selling device, open the existing live POS, ensure sales are settled, and use Settings / Backup → Download Business Backup. Keep the original locally and a separate protected copy. Transfer it privately to the owner-controlled Windows computer if needed. Do not upload the backup to chat, GitHub, Vercel or a cloud test database. Never use a development fixture or old export as a live source. Identify how many distinct live device ledgers need migration; a single atomic migration only supports one reviewed default branch/source.

From this branch's exact checkout, with Node 24 and locked dependencies installed:

```powershell
$backup = Read-Host 'Full path of the private Business backup JSON'
node .\scripts\cloud\production-backup-preflight.mjs $backup
```

The script validates all source history, computes aggregates, flags historical cost corrections, sample data, photo mapping and >1 MiB atomic migration size, and compares a pure in-memory branch projection against the source when eligible. No network, IndexedDB writes, database import, backup changes, or output of raw records. Do not share raw records; the final marker, counts and blocker codes are sufficient. A valid backup is not an authorization to migrate. If cost corrections exist the present branch import intentionally refuses to lose them; review and test a correction-preserving migration before any writes. Product photos in the legacy source are retained in a backup/envelope but require separate catalog mapping proof. Any ineligible, ambiguous or multiple-source input stops cutover.

## Remaining release gates (all must be resolved)

1. Verify the real live source and private backup(s), exact device/branch mapping, preservation of quantities, receipts, historical cost effects, photos and audit counts, and owner reconciliation. Freeze selling only during the scheduled final export/import window; revalidate the fresh backup.
2. Identify a dedicated empty production Dexie database; verify the account/seat/license status, restricted admission, sealed schema, role definitions, approved origin(s), first Admin, exact Staff/branch grants and capacity. Never reuse or copy DEV or QA data. No paid purchase or account conversion is implied. The current owner tooling pins development; do not edit its URL blindly. Prepare reviewed production provisioning tooling against the exact verified URL.
3. Verify production-target-equivalent provider security and revocation with synthetic fixtures, separate sessions, and independent readback. No mutation probes on real records. Validate operational branch recovery, idempotency, concurrency and the physical client offline cold-start (not just refresh with local development tooling). Preserve the Phase 0 selling flow and device-specific backup capability.
4. Rehearse migration against isolated synthetic or approved sanitized data; validate every legacy data-bearing feature and branch/role scope. The existing maintenance write route is development-only; do not expose it publicly. Prepare a narrowly scoped, owner-controlled production import with exact target, verified backup fingerprint, empty branch, write journal, confirmation, independent readback and no blind retry. Production migration/restore implementation is not yet accepted.
5. Stage a production-target build without changing the alias, confirm exact commit and production settings, test the build/appropriate isolated paths, review release checks and confirm the previous deployment is available. Have the owner ready for the scheduled freeze and final verification on the original selling devices.
6. Cut over only with all gates met, final fresh backup retained and production readback reconciled. Before opening POS to Staff, validate Admin/Staff sign-in and branch assignment, migration totals, price/cost, audit, stock and backups. After activation monitor sync errors, usage and receipts.

## Rollback boundaries

Before new V2 operational writes, preserve both copies and return to the exact prior Phase 0 deployment if the cutover fails. Restore no ledger and delete no provider rows as rollback. After any new V2 receipt or stock event, stop selling, retain/export both ledgers and reconcile new events before a deliberate rollback; a Vercel alias rollback alone cannot transfer transactions back to the original device ledger. Never operate both versions as competing live authorities.

## Local verification of this integration branch

- 155 Vitest files / 1,546 tests passed with two workers on Node 24, including actual-addon environment isolation and nonempty backup projection, malformed backup rejection, and historical correction preservation/blocker.
- ESLint and cloud TypeScript checks passed.
- Development-configured build passed; a production-mode build with a deliberately synthetic URL built without contacting a provider. Production build with the known development DB failed at config load, as did a simulated live Vercel build lacking production configuration. The Vercel build guard uses project/branch metadata when available; runtime origin checks remain independent.
- No live deployment, OTP, provider operations or real backup execution was performed. The physical device, operational recovery, licensing, production provider policy and final migration gates remain open.
