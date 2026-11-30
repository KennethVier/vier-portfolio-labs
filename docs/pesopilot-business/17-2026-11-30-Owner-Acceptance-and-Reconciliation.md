# Owner acceptance and isolated reconciliation — 2026-11-30 (Asia/Manila)

Owner confirmed Priority 5 and approved proceeding with isolated reconciliation. This supplements, rather than replaces, the historical Phase 1 acceptance review. Evidence is scoped to the tested revisions and environments; it is not production release authorization.

## Evidence reviewed

- PR #10 tested revision: `b3e1dec19432c95564e55eacc0193c0c8a47c654`. PR #12 prior head: `dd6d81e3ccc98157c89e174b261314a1f74e90c7`. Live Phase 0 source revision reconciled: `3aa07150ee571b9c62eda94479977e3d702df579`.
- Isolated security QA (`z5rsr9s2v`): sealed schema and roles verified, two evaluation identities, synthetic fixture readback and branch separation, nine explicit Staff HTTP 403 write denials with independent unchanged global/Admin readback. Exactly two synthetic Staff memberships removed; existing/fresh authenticated sessions denied protected records after pull; Admin and both evaluation identities preserved. No production seats.
- Development (`z5jxogiwe`): PR10 synthetic reference published once, visible to Admin and Staff; provider readback confirmed quantity 7, price 1234 centavos, unrelated catalog snapshots unchanged. Staff route restrictions confirmed; local-only sales and offline refresh confirmed by owner, subsequent Admin readback showed two local cash receipts totaling PHP 8.50, stock 3 to 1. Exact single business Staff membership removal verified after cancel/unchanged baseline, with all other memberships including the other branch grant, identities, catalog and branch records preserved; existing and fresh sessions showed access denied; local audit retained under Admin in original profile.
- Supabase staging (`zamlyidelptkxouikwcj`): recovery first and identical retry acknowledged; independent readback verified one identical synthetic reference record, quantity 7, price 1234 centavos. Recovery source SHA-256: `44ce8c6b023b73cc2551207b68b185d34cb22acc76b42de068ef334b86fa2c12`.
- Android physical tablet (Xiaomi Pad 8 Pro, Chrome USB-forwarded local origin): landscape shared reference shown synchronized, portrait audit and sales analytics show one PHP 4.25 local test sale, stock 3 to 2, no duplicate in observed readback. Owner confirmed Priority 5 on 30 November. Missing purchase cost appropriately displayed as incomplete rather than zero cost.
- Development usage screenshot: 87 sync units, 450.6 KB PostgreSQL storage, 0 blob bytes; quota not assigned; no paid subscription listed. Account audit: 4 evaluation, 0 production, 0 deactivated. These are point-in-time measurements, not production capacity or licensing approval.

## Limits

The isolated provider denial/revocation evidence does not establish independent development or production provider enforcement. Tablet acceptance is Android Chrome, not physical iPad/Safari; owner-reported disconnected refresh is not independent cold app-shell/offline cache verification. No paid production plan or quota validated. Operational branch recovery remains a separate gate. Existing historical acceptance matrix and evidence classifications remain intact; rerun relevant browser/provider acceptance on a changed candidate before release.

## Reconciliation

The Phase 0 Pricing and historical append-only cost-correction work is integrated into an isolated feature branch; PR10 staff restrictions preserved. Selling-price suggestions apply to future sales (including Set per-piece), not historical receipt amounts. Legacy cost corrections preserve original receipt evidence and project corrected cost in audit/history. Full Phase 1 integration validation: 1,446 tests in 133 files, lint, typecheck, build and dependency audit passed. No deployment, original draft head modification, database mutation, or production alias change is authorized by this review.
