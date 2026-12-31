# Combined Week 3 + Week 4 Sprint — Day 6 Team Handoff

Date: 2026-12-31  
From: **M3 — Nitesh** (`Nitesh` @ `26d501b` + Day 6 working-tree changes)

## Reviewed Teammate Branch Snapshots (Read-Only)
- **M1 — Godson:** `c180d9b98a8493529030f27569f5e044c731c463`
- **M2 — Siddharth:** `cc4a30f9b28af51d2af73fc4f6f54a497b0a875f`
- **M4 — Rojin:** `e944d00c5f9ec7801d7a6dbaeb043a7e4d0da7c5`

## Action Items for M1 — Godson
1. Implement missing `GET /api/v1/billing/subscription` and `GET /api/v1/billing/usage` routes.
2. Build `{ principal: { userId, tenantId, role } }` exclusively from verified `req.auth` for every billing operation.
3. Reconcile `POST /subscribe`, `POST /cancel`, `POST /portal` to empty-body `{}` calls returning direct M2 projections (`Subscription` / `{ url }` with no-cache on portal).
4. Reconcile `GET /invoices` to drop unapproved `status`/`limit`/`skip` query options and preserve `hasMore`.
5. Use shared `billing.validators.js` schemas (fixing inline schema omission of `EMAIL_PATTERN`), inject canonical M4 billing store & M2 service, and complete webhook raw-body + trusted completion capture.

## Action Items for M2 — Siddharth
1. Confirm published `Subscription`, `Usage`, and `InvoicePage` projections and signed minor-unit invoice semantics (`amountDue`/`amountPaid`).
2. Confirm supported currency exponent contract (frontend `formatMinorUnits` now honors `Intl.NumberFormat` `maximumFractionDigits` for zero-decimal currencies).
3. Update `backend/integration/billing-frontend.js` assertions to account for Day 5's internal `dataQuality` metadata and Day 6's normalized presentation fields (e.g., `seats: null`, `canceledAt: null`, `periodStart`, `intervalCount`, `metered`, `cancelAtPeriodEnd`, `lastSyncedAt: undefined` when `null`). Do not rely on strict `deepEqual` with raw un-normalized service output.
4. Reconcile webhook lease context with M4.

## Action Items for M4 — Rojin
1. Confirm billing model registry composition & initialized master billing persistence provider wiring with M1/M2.
2. Confirm webhook lease & receipt integration, immutable usage batches, retry identifiers, and any remaining invoice/payment-history repository gaps.

## Ready on M3 — Nitesh
- Complete frontend alignment for M2 `Subscription` (8 statuses, `intervalCount`, `metered`, `cancelAtPeriodEnd`, valid `null`), `Usage` (`metric: 'api_requests'`, `pending`/`syncing`/`retrying`/`failed`/`synced`, UTC boundary label), and `InvoicePage` (distinct `amountDue`/`amountPaid`, signed minor units, `hasMore`).
- Permission-aware navigation (`Sidebar` indicator fix + mid-tour revocation guard), fail-closed live RBAC, and `LIVE_BILLING_ENABLED = false`.
