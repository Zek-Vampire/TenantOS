# Combined Week 3 + Week 4 Sprint — Day 6 Billing Contract Alignment

Date: 2026-12-31  
Published M2 Snapshot: `origin/Siddharth` @ `cc4a30f9b28af51d2af73fc4f6f54a497b0a875f`  
Published M4 Snapshot: `origin/Rojin` @ `e944d00c5f9ec7801d7a6dbaeb043a7e4d0da7c5`  
Status: **Contract-aligned on frontend; live execution remains gated (`LIVE_BILLING_ENABLED = false`).**

## 1. Subscription DTO (`billingContract.js` & `metrics.js`)
- Supports all 8 M2 statuses: `active`, `trialing`, `incomplete`, `incomplete_expired`, `past_due`, `unpaid`, `paused`, `canceled` (`cancelled` maps to `canceled`).
- Validates `intervalCount` (positive safe integer `>= 1`), `metered` (`boolean | null`), `cancelAtPeriodEnd` (`boolean | null`), `periodStart` / `periodEnd` / `renewsOn` (strict ISO dates).
- `normalizeNullableSubscription(raw)` treats `null` as a valid empty subscription (*"No active subscription is recorded for this workspace."*), distinct from malformed payloads and transport failures.
- `formatBillingInterval(interval, intervalCount)` eliminates naive `"Dayly"` formatting (`Every day`, `Every 3 months`, `Every 2 weeks`).
- When `metered === true`, displays unit pricing (*"per unit"*) — never multiplies usage × unit price to fabricate totals/taxes/invoices.
- When `cancelAtPeriodEnd === true`, displays `"Scheduled cancellation"` while keeping actual `status` accurate (e.g. `Active`) and showing `periodEnd`.

## 2. Currency Minor Units (`src/utils/format.js`)
- `formatMinorUnits(amount, currency, locale, { allowNegative })` inspects `Intl.NumberFormat`'s `resolvedOptions().maximumFractionDigits`, formatting `USD` (`14900` → `$149.00`), `INR` (`14950` → `₹149.50`), and `JPY` (`500` → `¥500`) correctly, rejecting non-integer, malformed (`'INVALID'`, lowercase `'us'`), and negative values unless `allowNegative: true`.
- **Important limitation (no universal Stripe compatibility claim):** `Intl.NumberFormat` / CLDR fraction digits alone do **not** prove Stripe's expected minor-unit representation for every currency (Stripe documents provider-specific zero-decimal and special-case currency rules that can differ from CLDR). Unknown 3-letter ISO codes (e.g. `'ZZZ'`) may also format as literal codes in ICU rather than throwing.
- **Unresolved contract item for M2 (Siddharth):** publish an explicit allowlist of supported currencies and provider minor-unit exponents before activating live pricing/invoices.
- `formatCurrency` delegates with `allowNegative: false` for plan prices.
- `BillingHistory` passes `allowNegative: true` on M2 invoice `amountDue`/`amountPaid` because `origin/Siddharth:backend/src/modules/billing/accounts.js:146-152` checks `Number.isSafeInteger` without excluding negative signed adjustments.

## 3. Usage DTO & Sync Statuses
- `metric` allowlisted to `'api_requests'` only; arbitrary metric names omitted with `dataQuality.invalidMetric = true`.
- Published sync statuses supported: `pending`, `syncing`, `retrying`, `failed`, `synced` (plus legacy `error` alias and `unknown` fallback).
- Zero usage with empty `daily`/`endpoints` is valid and preserved. Missing quotas/seats remain unavailable (never inferred from plan name).
- ISO UTC `periodStart`/`periodEnd` boundaries are labelled `(UTC boundaries)` when ending with `Z`.
- No fabricated retry counts, next-retry times, percentages, batch totals, or Stripe event IDs.

## 4. InvoicePage Projection & Compatibility
- Dual compatibility tagged explicitly with `format: 'm2' | 'demo'`.
- M2 rows map `created`, display **`Amount due`** and **`Amount paid`** distinctly (preserving `0` and signed integers), and mark billing period and PDF/hosted document links `"Unavailable"`.
- `normalizeInvoicePageEnvelope` preserves `hasMore: boolean`. When `hasMore === true`, displays an explicit notice that additional invoices exist but pagination is not yet available through the approved contract (no invented Next Page request).
- **Compatibility note for M2 `backend/integration/billing-frontend.js`:** M2's script asserts strict `assert.deepEqual(cleanSubscription(sub), sub)` and `assert.deepEqual(cleanUsage(usage), { ...usage, includedRequests: undefined })`, written before Day 5 added `dataQuality` and Day 6 added explicit fields. M2's file was **not** modified; proposed compatibility update shared in `WEEK4_DAY6_TEAM_HANDOFF.md`.
