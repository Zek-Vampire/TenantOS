# Combined Week 3 + Week 4 Sprint — Member 3 Day 6 Report

**Member:** M3 — Nitesh  
**Branch:** `Nitesh`  
**Starting Commit:** `26d501b6f0c7b178cceba0fbf9cc257f64798b1a` (Day 5 baseline)  
**Date:** 2026-12-31  
**Frontend Status:** **Independently complete** — M2 DTO alignment, sync status presentation, invoice due/paid & `hasMore`, permission-aware nav/tour/indicator fixes, tests, cross-browser checks, gallery refresh, and docs complete.  
**Combined Backend Integration Status:** **BLOCKED** pending M1 route reconciliation, M2/M4 composition, and live granular permissions (`LIVE_BILLING_ENABLED = false`).

## 1. Teammate Branch Snapshots Reviewed (Read-Only)
- **M1 — Godson:** `c180d9b98a8493529030f27569f5e044c731c463` — tenant model container access (`GET /subscription` & `GET /usage` still missing).
- **M2 — Siddharth:** `cc4a30f9b28af51d2af73fc4f6f54a497b0a875f` — published Stripe billing, usage tracking, and automatic sync retries (`Subscription`, `Usage`, `InvoicePage` projections).
- **M4 — Rojin:** `e944d00c5f9ec7801d7a6dbaeb043a7e4d0da7c5` — tenant-scoped billing persistence (`billing-store.js`, repositories, models).

## 2. Key Day 6 Changes
- **`src/utils/format.js`:** added `formatMinorUnits` honoring `Intl.NumberFormat` `maximumFractionDigits` (prevents 100× mispricing on zero-decimal currencies like `JPY`) and optional `allowNegative` for signed M2 invoice adjustments.
- **`src/features/billing/billingContract.js`:**
  - All 8 M2 subscription statuses (`active`, `trialing`, `incomplete`, `incomplete_expired`, `past_due`, `unpaid`, `paused`, `canceled`).
  - Added `formatBillingInterval(interval, intervalCount)` (`Every day`, `Every 3 months`, `Every 2 weeks` — eliminates `"Dayly"`).
  - Added `normalizeNullableSubscription`, `intervalCount`, `metered`, `cancelAtPeriodEnd`, `periodStart`.
  - Dual invoice compatibility (`format: 'm2' | 'demo'`), distinct signed `amountDue` / `amountPaid`, and `normalizeInvoicePageEnvelope` preserving `hasMore`.
- **`src/features/billing/metrics.js`:** allowlisted `metric: 'api_requests'`, added `'retrying'` and `'failed'` to `ALLOWED_SYNC_STATUSES`, passed new M2 subscription fields through `cleanSubscription`.
- **`src/features/billing/components/UsageMetrics.jsx`:** distinct accessible badges & honest non-fabricated copy for `pending`, `syncing`, `retrying`, `failed`, `synced`, and `unknown`; UTC boundary label; keeps returned usage visible on backend sync failure.
- **`src/features/billing/components/BillingHistory.jsx`:** M2 columns (`Created`, `Amount due`, `Amount paid`, `Unavailable` period/doc), signed minor-unit formatting, and `hasMore` notice without invented Next Page controls. Preserves legacy demo fixture columns cleanly.
- **`src/features/billing/pages/BillingPage.jsx`:** renders valid `null` subscription distinctly from errors, scheduled cancellation banner (`cancelAtPeriodEnd`), metered unit price label, and `hasMore`.
- **`src/features/dashboard/pages/DashboardPage.jsx`:** scoped `useApiResource` to `[slug, userKey, mode, sessionGeneration, canReadBilling]` and aligned `plan-strip` with shared M2 helpers.
- **`src/components/Sidebar.jsx`:** added `visibleNavKey` to sliding indicator `useLayoutEffect` deps so mid-session permission changes reposition/hide the indicator cleanly.
- **`src/features/assist/AssistContext.jsx`:** stops/filters unauthorized guided-tour steps immediately if `can` or `user` changes mid-tour (`[can, user]` — caught and fixed by new mid-tour revocation regression test).
- **Tests & scripts:**
  - `frontend/tests/day6IntegrationReadiness.test.jsx` (`19` tests: adds `USD`/`INR`/`JPY`/zero/signed/malformed currency checks, mid-tour revocation, and `QuickJump` handler revalidation).
  - `frontend/scripts/capture-scroll-motion.mjs`: replaced fixed `700ms` sleep with deterministic `getAnimations()` settling and added nonzero `process.exitCode = 1` on any engine failure (**WebKit `27.2` now `PASS`, `29/29 visible`, `opacityZero: 0`**).
  - `frontend/scripts/check-day6-readiness.mjs`: scrolls through full `/billing` page and verifies `darkHidden === 0` before capturing settled `04-billing-dark.png`.
  - `frontend/scripts/capture-day6-fixtures.mjs`: captures `6` styled controlled M2 contract-fixture PNGs (`05`–`10`) via in-memory Vite middleware without modifying `frontend/src/` or `dist/`.

## 3. Bundle Comparison vs Day 5 Baseline
| Metric | Day 5 | Day 6 | Delta |
|---|---:|---:|---:|
| Test files | `41` | `42` | `+1` |
| Passing tests | `434` | `453` | `+19` (`0` warnings, exit `0`) |
| Build modules | `143` | `143` | `0` |
| Total assets | `662,714 B` | `668,393 B` | `+5,679 B` (`+0.86%`) |
| Entry JS raw / gzip | `318,708 B` / `100,209 B` | `318,941 B` / `100,287 B` | `+233 B` / `+78 B` |
| CSS raw / gzip | `157,647 B` / `26,684 B` | `157,647 B` / `26,684 B` | `0 B` / `0 B` |

Zero new dependencies, zero Stripe SDKs, zero CSS growth.

## 4. Remaining Blockers & Release Gates
- M1 HTTP route alignment (`GET /subscription`, `GET /usage`, verified principal builder, empty-body mutations, direct projections, no-query `/invoices`), M2 `billing-frontend.js` assertion update, **explicit M2 currency allowlist & minor-unit exponent contract** (no universal Stripe currency compatibility claimed), M4/M2 webhook lease & invoice history alignment, and live granular RBAC permissions remain **BLOCKED** (`LIVE_BILLING_ENABLED = false`).
- Open release gates preserved: `RG`, `U19`, `U27`, `U35`, `F07`, `F17`, `F26`.
- Manual NVDA/VoiceOver testing not performed.
