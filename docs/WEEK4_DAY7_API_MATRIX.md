# Combined Week 3 + Week 4 Sprint — Final Day 7 API Readiness Matrix

Date: 2027-01-01  
Branch snapshots inspected (read-only):
- **M1 — Godson:** `c180d9b98a8493529030f27569f5e044c731c463`
- **M2 — Siddharth:** `e04f935346733b242b7e333ae3109d9034f04a03`
- **M4 — Rojin:** `141c27799d04aecf97ace015e12fec4dc063a2d4`
- **M3 — Nitesh:** `2a74f43f969ecd045d5fc5525cdd375b36ecba6f`

## 1. Tenant, Identity & Authentication Operations
| Method & Path | Owner | Auth / Permission | Tenant Isolation | Frontend Adapter Status | Live Readiness | Remaining Blocker |
|---|---|---|---|---|---|---|
| `GET /api/v1/health` | M1 | Public | None | `live: true` (`endpoints.js`) | Ready | None (no UI caller required) |
| `GET /api/v1/health/ready` | M1 | Public | None | `live: true` (`endpoints.js`) | Ready | None |
| `GET /api/v1/tenant` | M1 | Public | Host header → master registry | `live: true`, `mock: true` | Verified (prior premerge + boundary check) | Production TLS/domain deploy (`U27`) |
| `GET /api/v1/tenant/context` | M1 | Public | Host echo only (never trusted) | Never called | Deprecated echo | None |
| `POST /api/v1/auth/login` | M1/M2 | Public | Verified tenant | `live: true` (opt-in `VITE_ENABLE_LIVE_AUTH`) | Prior integrated auth pass (`a792969`) | Re-run on assembled 4-branch env + Godson HTTP fixes |
| `GET /api/v1/auth/me` | M1/M2 | Auth | Principal tenant === Host tenant | `live: true` (opt-in) | Prior integrated auth pass | Missing authoritative granular permission list |
| `POST /api/v1/auth/refresh` | M1/M2 | HttpOnly cookie | Cookie + tenant | `live: true` (opt-in) | Prior multi-tab pass (3 engines) | Re-run on assembled 4-branch env |
| `POST /api/v1/auth/logout` | M1/M2 | Cookie/Auth | Principal tenant | `live: true` (opt-in) | Prior integrated auth pass | Re-run on assembled 4-branch env |
| `POST /api/v1/auth/logout-all` | M1/M2 | Auth | Principal tenant | Gated | Blocked | Target restrictions / security sign-off |
| `POST /api/v1/auth/register` | M1/M2 | Public | Verified tenant | Disabled | Gated | Registration gate policy |
| `PATCH /api/v1/tenant/frontend-origin` | M1 | Auth + `Owner`/`Admin` + `tenant_settings.update` | `matchAuthenticatedTenant` | Not called by browser | Blocked | `frontend-origin-live.js` test-mode config & CORS approval |

## 2. RBAC, Roles, Permissions & Memberships
| Method & Path | Owner | M1 Route Status (`c180d9b`) | Permission | Frontend Adapter | Live Readiness | Remaining Blocker |
|---|---|---|---|---|---|---|
| `GET /api/v1/tenant/roles` | M1/M2/M4 | Mounted | `roles.read` | Demo mock (`live: false`) | **BLOCKED** | No live HTTP test against canonical seed; DTO alignment |
| `GET /api/v1/tenant/roles/:roleId` | M1/M2/M4 | Mounted | `roles.read` | Demo mock (`live: false`) | **BLOCKED** | Role ID vs key contract |
| `POST /api/v1/tenant/roles` | M1/M2/M4 | Mounted | `roles.create` | Demo mock (`live: false`) | **BLOCKED** | Cross-branch verification |
| `PATCH /api/v1/tenant/roles/:roleId` | M1/M2/M4 | Mounted | `roles.update` | Demo mock (`live: false`) | **BLOCKED** | `expectedRevision` string vs number |
| `DELETE /api/v1/tenant/roles/:roleId` | M1/M2/M4 | Mounted | `roles.delete` | Demo mock (`live: false`) | **BLOCKED** | `expectedRevision` query string coercion |
| `GET /api/v1/tenant/permissions` | M1/M2 | Mounted | `roles.read` | Demo mock (`live: false`) | **BLOCKED** | Returns `{ key, resource, action }` without `permissionIds` |
| `GET /api/v1/tenant/roles/:roleId/permissions` | M1/M2/M4 | Mounted | `roles.read` | Demo mock (`live: false`) | **BLOCKED** | Prior shadowing check in service variant |
| `POST /api/v1/tenant/roles/:roleId/permissions` | M1/M2/M4 | Mounted | `roles.assign` | Demo mock (`live: false`) | **BLOCKED** | Requires `permissionIds`, missing from catalogue GET |
| `DELETE /api/v1/tenant/roles/:roleId/permissions` | — | **Missing** | — | Gated | **BLOCKED** | No approved HTTP permission-removal route |
| `GET /api/v1/tenant/memberships` | M1/M2/M4 | Mounted | `users.read` | Demo mock (`live: false`) | **BLOCKED** | No email/displayName in membership projection |
| `PATCH /api/v1/tenant/memberships/:userId` | M1/M2/M4 | Mounted | `users.update` | Demo mock (`live: false`) | **BLOCKED** | `role` vs `roleKey`; `expectedRevision` string vs number (M1 vs M2/M4) |
| Current-user granular permissions GET | — | **Missing** | — | Fails closed | **BLOCKED** | No approved authoritative endpoint for browser permission checks |

## 3. Billing, Usage & Stripe Operations (`LIVE_BILLING_ENABLED = false`)
| Method & Path | Owner | M1 Route (`c180d9b`) | M2 Service (`e04f935`) | M4 Persistence (`141c277`) | Frontend Status | Live Readiness | Remaining Blocker |
|---|---|---|---|---|---|---|---|
| `GET /api/v1/billing/subscription` | M1/M2/M4 | **Missing** | `getSubscription({ principal })` → `Subscription \| null` | Account repo + store | Mock (`live: false`); Day 6 aligned | **BLOCKED** | Route missing on M1; container wiring |
| `GET /api/v1/billing/usage` | M1/M2/M4 | **Missing** | `getUsage({ principal })` → `Usage` | Usage repo + `usage_pending_order` index | Mock (`live: false`); Day 6 aligned | **BLOCKED** | Route missing on M1; container wiring |
| `GET /api/v1/billing/invoices` | M1/M2 | Legacy `status/limit/skip`, `{ invoices }` | `listInvoices({ principal })` → `{ invoices, hasMore }` | Direct Stripe read | Mock (`live: false`); dual demo/M2 | **BLOCKED** | Remove unapproved query params; preserve `hasMore`; currency exponent contract |
| `POST /api/v1/billing/subscribe` | M1/M2/M4 | Legacy body `{ email, priceId, successUrl, cancelUrl, name? }` | Empty body `{}` → `Subscription` | Account reservation | Gated (`LIVE_BILLING_ENABLED=false`) | **BLOCKED** | Empty-body contract & inline validator schema mismatch |
| `POST /api/v1/billing/cancel` | M1/M2/M4 | Body `{}`, wrapper `{ subscription }` | Empty body `{}` → `Subscription` | Account update | Gated | **BLOCKED** | Direct projection + verified principal |
| `POST /api/v1/billing/portal` | M1/M2 | Body `{ returnUrl }`, `{ url }` | Empty body `{}` → `{ url }` | Provider call | Gated | **BLOCKED** | Remove `returnUrl`, add no-cache header |
| `POST /api/v1/billing/usage` | M1/M2/M4 | Legacy client fields (`metric`, `quantity`, etc.) | Processes one due batch (`{ status }`) | Claim/complete/reject + index | **Forbidden** (`server-only`) | **BLOCKED** | Never called by browser; remove client-supplied fields |
| `POST /api/v1/billing/webhook` | M1/M2/M4 | Verifies signature only; **never calls `processWebhookEvent`** | `constructEvent` + `processWebhookEvent` (fenced claims/leases) | Master claims + tenant receipts | **Server-only** (no caller) | **BLOCKED** | M1 fails M2 `billing-http.js` test; real MongoDB recovery untested |

## 4. Non-Blocking Note on `U35` Documentation Reconciliation
Older `docs/TenantOS-Kit/NEXT.md` (written against Godson `b871f0c` on 2026-12-28) stated *"Godson mounts no protected RBAC HTTP routes"*. That statement is **superseded** as of `c180d9b`: `origin/Godson:backend/src/routes/tenant.routes.js` now mounts protected role, permission, and membership routes. However, **`U35` remains `BLOCKED`** because live server-side authorization verification against the canonical seeded contracts and resolved HTTP/service mismatches has not been executed.
