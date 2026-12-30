# Combined Week 3 + Week 4 Sprint — Day 5 Billing & Usage API Matrix

Date: 2026-12-30  
Reviewed teammate snapshots (read-only):
- **M1 — Godson:** `c180d9b98a8493529030f27569f5e044c731c463`
- **M2 — Siddharth:** `f9ca6e6a74f2b30959ed0701a57d9c4c6e885568`
- **M4 — Rojin:** `7bfb3b4f11ca0b54f607046f32892de733d12303`

| Method & Path | Permission | Origin / Evidence | Frontend Status | Notes / Blockers |
|---|---|---|---|---|
| `GET /api/v1/billing/subscription` | `billing.read` (expected) | **Not present** on `origin/Godson` (`c180d9b`) | Demo mock only (`live: false`) | Endpoint, response DTO, and runtime service missing |
| `GET /api/v1/billing/usage` | `billing.read` (expected) | **Not present** on `origin/Godson` (`c180d9b`) | Demo mock only (`live: false`) | Endpoint, response DTO, aggregation/timezone rules, and persistence missing |
| `GET /api/v1/billing/invoices` | `billing.read` | Candidate route in `backend/src/routes/billing.routes.js` | Demo mock only (`live: false`) | Envelope `{ success: true, data: { invoices: [...] } }` observed; nested invoice DTO & pagination contract unapproved; `billingService` not yet present on `origin/Siddharth` |
| `POST /api/v1/billing/subscribe` | `billing.update` | Candidate route in `billing.routes.js` | Gated (`LIVE_BILLING_ENABLED = false`) | Inline schema omits `EMAIL_PATTERN` from imported `billing.validators.js`; plan/price catalogue and redirect allowlists unapproved |
| `POST /api/v1/billing/cancel` | `billing.update` | Candidate route in `billing.routes.js` | Gated (`LIVE_BILLING_ENABLED = false`) | Requires `billingService(tenantId)` and cancellation policy |
| `POST /api/v1/billing/portal` | `billing.update` | Candidate route in `billing.routes.js` | Gated (`LIVE_BILLING_ENABLED = false`) | Requires approved HTTPS redirect allowlists & runtime service |
| `POST /api/v1/billing/usage` | `billing.update` | Candidate route in `billing.routes.js` | **Server-only** (`403 SERVER_ONLY_OPERATION` in adapter; no caller in `billingService`) | Usage-reporting **mutation**, NOT a read API. Browser must never meter requests or call this route |
| `POST /api/v1/billing/webhook` | Stripe signature | Candidate route in `billing.routes.js` | **Server-only** (no frontend caller) | Minimal switch handler; persistent event idempotency unconfirmed |

## Activation Prerequisites (All Required Before `live: true`)
1. Mounted HTTP route for exact method + path.
2. Approved request and response DTOs (including invoice fields, quota representation, `syncStatus`, period boundaries).
3. Runtime `billingService(tenantId)` wired into container (`origin/Godson` added `getTenantModels(tenantId)` in `c180d9b`, which is necessary infrastructure but not a billing service).
4. Database persistence for usage records, subscriptions, invoices, and webhook event idempotency.
5. Authoritative server-side `billing.read` / `billing.update` permissions (Day 3 live permission endpoint still gated).
6. Verified tenant isolation against integrated backend runtime.
7. Explicit team approval.

## Preserved Release Gates
`RG`, `U19`, `U27`, `U35`, `F07`, `F17`, `F26` remain **OPEN** (mock-only evidence cannot close them).
