# Combined Week 3 + Week 4 Sprint — Day 5 Team Handoff

Date: 2026-12-30  
From: **M3 — Nitesh** (`Nitesh` branch, on top of `ac3b839`)

## Reviewed Branch Snapshots (Read-Only)
- **M1 — Godson:** `c180d9b98a8493529030f27569f5e044c731c463` — added `getTenantModels(tenantId)` to container paths (reported 906 backend tests passing; not independently re-run here).
- **M2 — Siddharth:** `f9ca6e6a74f2b30959ed0701a57d9c4c6e885568` — RBAC checks and role-update edge cases; no billing/Stripe/usage service files present in branch tree.
- **M4 — Rojin:** `7bfb3b4f11ca0b54f607046f32892de733d12303` — RBAC persistence and concurrency tests (reported 569 database tests passing); no usage-record or billing-record persistence files present in branch tree.

## Action Items for M1 — Godson
1. Confirm and mount approved **`GET /api/v1/billing/subscription`** and **`GET /api/v1/billing/usage`** read endpoints.
2. Standardize response and error envelopes across billing reads/writes (and wire imported `billing.validators.js` schemas so `EMAIL_PATTERN` is enforced on `/subscribe`).
3. Confirm query validation and pagination contract (`status`, `limit`, `skip`, total count / cursor) for `GET /api/v1/billing/invoices`.
4. Confirm tenant resolution + `billing.read` / `billing.update` middleware and `billingService(tenantId)` container integration.
5. Note: `POST /api/v1/billing/usage` remains server-side only; frontend will never invoke it.

## Action Items for M2 — Siddharth
1. Deliver the tenant-aware **`billingService(tenantId)`** factory expected by `billing.routes.js`.
2. Finalize subscription, usage, and invoice DTO schemas (field names, nullability, currency/amount units, status enums).
3. Define usage metric definitions, billing-period boundaries and timezone, and daily aggregation rules (including duplicate-bucket resolution).
4. Confirm `syncStatus` enum and authoritative `lastSyncedAt` semantics on Stripe failure/retry.
5. Clarify contract meanings for **zero**, **missing**, and **unlimited** quotas (do not rely on JSON-unserializable `Infinity`).
6. Confirm whether endpoint usage counts represent billable usage or informational telemetry.

## Action Items for M4 — Rojin
1. Implement tenant-scoped **usage-record** and **billing-record** (subscription, invoice, webhook event) persistence models.
2. Ensure duplicate-record prevention / idempotency keys for usage ingestion and Stripe webhook events.
3. Define tenant-specific aggregation queries, period/timestamp storage (UTC ISO), indexes, and Stripe customer/subscription ownership isolation.

## Ready on M3 — Nitesh
- Strict allowlist usage/subscription/invoice normalizers, impossible-date and duplicate-bucket guards, safe-integer overflow protection.
- Independent panel lifecycle (`subscription`, `usage`, `invoices`) with per-panel retry, stale-refresh alerts, in-memory `fetchedAt`, immediate `401`/`403` clearing, and `(tenant, account, mode)` scope fencing.
- Zero browser-side usage metering, zero live Stripe calls, and all unapproved routes safely gated (`LIVE_BILLING_ENABLED = false`).
