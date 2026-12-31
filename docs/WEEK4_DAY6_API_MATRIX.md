# Combined Week 3 + Week 4 Sprint — Day 6 API Contract Matrix

Date: 2026-12-31

| Endpoint | Frontend Demo | Current M1 (`c180d9b`) | Published M2 (`cc4a30f`) | Reconciled Proposed HTTP | Integrated Verified |
|---|---|---|---|---|---|
| `GET /api/v1/billing/subscription` | Mock (`live: false`) | **Missing** | `getSubscription({ principal })` → `Subscription \| null` | `200 { success: true, data: Subscription \| null }` (`billing.read`) | **No** |
| `GET /api/v1/billing/usage` | Mock (`live: false`) | **Missing** | `getUsage({ principal })` → `Usage` | `200 { success: true, data: Usage }` (`billing.read`) | **No** |
| `GET /api/v1/billing/invoices` | Mock (`live: false`) | Accepts `status/limit/skip`, returns `{ invoices }` | `listInvoices({ principal })` → `{ invoices, hasMore }` (no query) | `200 { success: true, data: InvoicePage }` (`billing.read`, no query until pagination agreed) | **No** |
| `POST /api/v1/billing/subscribe` | Gated | Body `{ email, priceId, successUrl, cancelUrl, name? }`, returns wrapper | `subscribe({ principal })`, empty body, returns `Subscription` | `201 { success: true, data: Subscription }` (`billing.update`, body `{}`) | **No** |
| `POST /api/v1/billing/cancel` | Gated | Body `{}`, returns `{ subscription }` | `cancelSubscription({ principal })`, returns `Subscription` | `200 { success: true, data: Subscription }` (`billing.update`, body `{}`) | **No** |
| `POST /api/v1/billing/portal` | Gated | Body `{ returnUrl }`, returns `{ url }` | `openPortal({ principal })`, empty body, returns `{ url }` | `200 { success: true, data: { url } }` (`billing.update`, body `{}`, no-cache) | **No** |
| `POST /api/v1/billing/usage` | **Forbidden** (`403 SERVER_ONLY_OPERATION`) | Body `{ metric, quantity, periodStart, periodEnd, idempotencyKey }` | Processes one due batch (`{ status }`), empty body | **Server-only** — never called by browser | **No** |
| `POST /api/v1/billing/webhook` | **Server-only** | Minimal switch handler | Raw-body Stripe webhook verification | **Server-only** | **No** |

## Activation Prerequisites (All Required Before `LIVE_BILLING_ENABLED = true`)
1. Shared HTTP contract agreement across M1/M2/M3/M4.
2. Mounted & verified M1 routes including both `GET /subscription` and `GET /usage`.
3. M2 runtime composition wired into container with verified `req.auth` principal builder.
4. M4 initialized billing persistence & webhook lease receipt integration.
5. Authoritative backend permission evaluator & live permission endpoint (Day 3 gate).
6. Approved disposable test environment & real tenant-isolation verification.
7. Explicit team sign-off.
