# Combined Week 3 + Week 4 Sprint — Day 5 Usage & Data-Quality Contract

Date: 2026-12-30  
Status: **Provisional frontend allowlist contract; live execution gated (`LIVE_BILLING_ENABLED = false`).**

## 1. Strict `cleanUsage` Boundary (`frontend/src/features/billing/metrics.js`)
Unlike Day 4's spreading cleaner, Day 5 `cleanUsage(value)` returns **only allowlisted properties** and never leaks unknown or raw Stripe internals:
- `usedRequests`: non-negative safe integer or `undefined` (missing never becomes `0`).
- `includedRequests`: non-negative safe integer or `undefined` (preserves Day 4 quota distinction below).
- `seatsUsed`, `seatsIncluded`: non-negative safe integer or `undefined`.
- `periodStart`, `periodEnd`: strict ISO/calendar date via `isValidIsoDate` (rejects impossible dates such as `2026-02-31`, `2026-02-29`, `2026-13-01`); if `periodStart > periodEnd`, both are cleared and `dataQuality.reversedPeriod = true`.
- `lastSyncedAt`: strict `isValidIsoDate` string or `undefined` (never updated from the browser clock).
- `syncStatus`: allowlisted to `synced`, `syncing`, `pending`, `error`, or `unknown` (unrecognized values normalize to `unknown` with `dataQuality.invalidSyncStatus = true`).
- `daily`: bounded to `400` records, sorted ascending deterministically, validated by `analyzeDailyRecords`.
  - **Duplicate date buckets** are **never silently summed**; they collapse into one deterministic entry `{ date, requests: null, ambiguous: true, duplicateCount }` and are listed in `dataQuality.duplicateDailyDates`.
- `endpoints`: bounded to `200` records, normalized method uppercase + trimmed path.
  - **Duplicate endpoint keys (`METHOD path`)** are **never silently summed**; they collapse into `{ method, path, requests: null, ambiguous: true }` and are listed in `dataQuality.duplicateEndpoints`.
- `dataQuality` (internal frontend metadata, not a wire field): `duplicateDailyDates`, `duplicateEndpoints`, `invalidDailyCount`, `invalidEndpointCount`, `dailyTruncated`, `endpointsTruncated`, `reversedPeriod`, `invalidSyncStatus`, `dailyOverflow`, `dailyTotal` (computed with `safeSum`).

## 2. Quota Distinctions (Preserved from Day 4)
| Input `includedRequests` | `cleanUsage` Output | `BillingPage → cleanUsage → UsageMetrics` |
|---|---|---|
| `0` (Zero quota) | `0` | `percent(used, 0)` returns `null` → `"Quota unavailable."` / `"Quota unknown"` |
| `undefined` / `null` (Missing quota) | `undefined` | `"Quota unavailable."` / `"Quota unknown"` |
| `-1`, `12.5`, `NaN`, `'100'` (Invalid quota) | `undefined` | `"Quota unavailable."` / `"Quota unknown"` |
| `Infinity` (Unsupported unlimited quota) | `undefined` | `"Quota unavailable."` / `"Quota unknown"` (`tests/billingGating.test.jsx:106`). Direct prop injection bypassing `cleanUsage` hits `UsageMetrics.jsx`'s `limit === Infinity` branch (`tests/day4Billing.test.jsx:229`). No backend wire representation was invented. |

## 3. Freshness & Synchronization Semantics
- **In-memory `fetchedAt`:** recorded per `(tenantSlug, userId, usingMocks)` scope after a successful frontend fetch. Never persisted to `localStorage` and never overwrites `lastSyncedAt`.
- **Backend/demo `lastSyncedAt`:** clearly labelled `"backend sync"` vs `"demo fixture sync"`.
  - Future timestamp (`> 5 min` ahead): flagged as unverifiable freshness.
  - Age `> 24 hours`: flagged explicitly as a **local display heuristic**, not a backend SLA.
  - Missing/malformed: displayed as `"sync time unavailable"`.
- **Failed refresh:** retains same-scope previous data with explicit `"Refresh failed — showing last returned data."` alert; never presented as newly synced.

## 4. Reporting & CSV Export (`UsageReport.jsx`)
- Reversed date range (`from > to`): displays validation message, empties visible table, disables `Export CSV` (never silently swaps bounds).
- Returned daily records explicitly warn they may not cover the full billing period.
- Missing and ambiguous counts render `"Unavailable"` in the UI and export as empty string `""` in CSV (never `0`).
- Zero overage charges, taxes, credits, or prices are estimated client-side.

## 5. Subscription & Invoice Alignment
- `cleanSubscription` delegates to `normalizeSubscriptionDto`, dropping all unknown/raw Stripe fields.
- `normalizeInvoiceListEnvelope` rejects malformed envelopes and **duplicate invoice IDs** with `INVALID_BILLING_RESPONSE` (`BillingPage` displays an error alert, never a fake empty list).
