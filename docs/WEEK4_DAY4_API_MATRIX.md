# Combined Week 3 + Week 4 Sprint — Day 4 Billing API Matrix

Date: 2026-12-30  
Status: **All candidate billing routes remain disabled (`live: false`, `LIVE_BILLING_ENABLED = false`).**

| Capability | Candidate Live Route (`origin/Godson` @ `2a40498`) | Demo Route (`endpoints.js`) | Required Permission | Status & Blockers |
|---|---|---|---|---|
| Subscription read | **MISSING** (`GET /api/v1/billing/subscription` not implemented) | `GET /billing/subscription` | `billing.read` | **BLOCKED** — Godson/Siddharth/Rojin implementation missing |
| Usage read | **MISSING** (`GET /api/v1/billing/usage` not implemented) | `GET /billing/usage` | `billing.read` | **BLOCKED** — Godson/Siddharth/Rojin implementation missing |
| Invoice list | `GET /api/v1/billing/invoices` (`status`, `limit`, `skip`) | `GET /billing/invoices` (demo fixture) | `billing.read` | **BLOCKED** — envelope `{ success: true, data: { invoices: [] } }` exists; individual invoice DTO unconfirmed |
| Subscribe checkout | `POST /api/v1/billing/subscribe` | None | `billing.update` | **BLOCKED** — tenant-aware service factory missing, allowed price IDs & redirect allowlists unconfirmed |
| Cancel subscription | `POST /api/v1/billing/cancel` | None | `billing.update` | **BLOCKED** — service & persistence missing |
| Customer portal | `POST /api/v1/billing/portal` | None | `billing.update` | **BLOCKED** — service & returnUrl allowlist validation unconfirmed |
| Report metered usage | `POST /api/v1/billing/usage` (`metric, quantity, periodStart, periodEnd, idempotencyKey`) | None | `billing.update` | **SERVER-ONLY** — never called from browser views (`gatedLiveBillingAdapter.reportUsage` throws `403 SERVER_ONLY_OPERATION`) |
| Stripe webhook | `POST /api/v1/billing/webhook` | None | Stripe signature | **SERVER-ONLY** — empty switch handler, no persistent event idempotency yet |

## Observed Backend Hygiene Notes (`origin/Godson` @ `2a40498`)
- `billing.routes.js` imports `validateSubscribe`, `validateReportUsage`, `validatePortal`, and `validateInvoiceListQuery` from `billing.validators.js` on line 14 but passes inline `validateBody({...})` without `EMAIL_PATTERN`.
- Zero billing/usage files exist on `origin/Siddharth` (`f9ca6e6`) or `origin/Rojin` (`7bfb3b4`).
