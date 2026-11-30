# Integrated V2 development acceptance — 2026-11-30 (Asia/Manila)

**Status: PASS for the bounded development acceptance scenario. Not a production release approval.**

Tested application commit: `5463d621409f33d9dbf4136dedd9426e0e56a2e3` (feature/pesopilot-business-v2-reconcile-alignment).
Provider: development database `z5jxogiwe`, localhost:5173, two separate authenticated browser profiles. Existing active development Admin and Staff were used; Staff had one accepted business and one accepted branch membership. Evaluation identities: 4; production seats: 0. No identity, grant, branch, schema, origin, license, staging, or production changes were made during the run. The only authorized data mutations were one uniquely labeled synthetic product, its pricing changes, one three-unit stock delivery and two one-unit cash sales.

## Evidence

The owner supplied terminal output and browser screenshots at each checkpoint. The acceptance runner used a read-only operator API, sealed schema/role exports, exact grant and branch validation, and hashes of unrelated catalog, ledger, and provider records. Seven runner safety tests passed locally. Both the assistant environment and owner's Windows checkout reported 1,535 passing app tests across 152 files, lint, cloud typecheck and build; the assistant's dependency audit reported zero vulnerabilities.

| Stage | Evidence | Status |
| --- | --- | --- |
| Prepare | V2_PREPARE_PASSED; CATALOG_INITIALIZED; EXACT_STAFF_BRANCH_VERIFIED; REGISTRY_COUNT=4; PRODUCTION_SEATS=0 | PASS |
| Baseline | V2_BASELINE_UNCHANGED; Staff POS/branch navigation and Admin management navigation observed; owner confirmed four direct routes denied for Staff (pricing, products, branches, legacy-pricing) | PASS (UI route authorization, not provider mutation probes) |
| Created | V2_CREATED_PROVIDER_VERIFIED; UI zero-price validation error; Admin saved PHP 12.34 / PHP 5.00 purchase cost; Staff saw new product at zero stock | PASS |
| First | V2_FIRST_PROVIDER_VERIFIED; exact three-unit delivery and one PHP 12.34 cash sale; stock 2 and provider verified cost snapshot PHP 5.00 | PASS |
| Repriced | V2_REPRICED_PROVIDER_VERIFIED; Admin price PHP 15.67 / cost PHP 6.50; Staff POS price updated, stock still 2; earlier receipt digest and PHP 7.34 first-sale gross profit unchanged | PASS |
| Final | V2_FINAL_PROVIDER_VERIFIED; second sale at updated price/cost; exact two sale events and one stock delivery; total sales 2801 centavos, COGS 1150, gross profit 1651; synthetic stock 1 | PASS (sync and accounting) |
| Repeat | V2_REPEAT_PROVIDER_VERIFIED; refreshed Admin and Staff daily audits identical; same totals and no extra ledger event; unrelated records unchanged | PASS |

Synthetic product label: `QA TEST ONLY - V2 122aa3fe15c4`. Retain as labeled development-only evidence; no cleanup or replay authorized.

## Accounting reconciliation

| Transaction | Quantity | Sales (PHP) | COGS (PHP) | Gross profit (PHP) |
| --- | ---: | ---: | ---: | ---: |
| First | 1 | 12.34 | 5.00 | 7.34 |
| Second | 1 | 15.67 | 6.50 | 9.17 |
| Total | 2 | 28.01 | 11.50 | 16.51 |

Three synthetic units received; two sold; one remains. The branch-level audit shows four units available and two remaining because a pre-existing security-verification fixture contributes one unit. The provider verifier checked the exact synthetic product and preserved all unrelated records and earlier receipt digests. Both browser audit screenshots show PHP 28.01 overall/cash sales, PHP 11.50 COGS, PHP 16.51 gross profit and two transactions.

## Remaining gates and limitations

- The owner carried out the requested offline/reconnect scenario and supplied the final provider and browser results. The provided images establish the resulting sale and reconciliation, not independently recorded connectivity/timing. Cold app-shell startup/reload without network and offline revocation are not established by this run.
- The isolated QA provider authorization and revocation results in the prior acceptance record remain limited to that database and configuration. This run did not perform Staff protected mutation probes or fresh revocation testing against the integrated candidate's provider. UI denial alone does not establish server authorization. Cross-branch isolation and simultaneous inventory/remote pricing races were not newly exercised.
- Set/tawad and migration safeguards are covered by automated regression, but this bounded browser smoke used a single custom product and no override. Physical Android evidence was from the earlier candidate; iPad/Safari, integrated tablet browser acceptance, operational branch recovery, and production migration/backup/rollback rehearsals remain separate.
- Production licensing/capacity, provider configuration and release approval remain open. Keep the Phase 0 production app and its IndexedDB data intact. No deployment or production alias changes, no original draft PRs merged/modified, and no change to the pinned accepted application commit.
- This report supplements `17-2026-11-30-Owner-Acceptance-and-Reconciliation.md`. It is stored separately on a documentation-only branch based on the exact accepted commit so the acceptance runner's pinned feature branch remains untouched.
