# TenantOS Pre-Merge API & RBAC Readiness Matrix

Date: 2026-12-28
Inspected snapshots: Godson `b871f0c`, Siddharth `7579974`, Rojin `8d0c85f`, Nitesh `f8d0a64`.
Supersedes snapshot references in [FRONTEND_PHASE6_API_MATRIX.md](FRONTEND_PHASE6_API_MATRIX.md) while keeping Phase 6 live-run evidence as the latest live HTTP/MongoDB proof (no live backend was runnable in this offline environment).

## 1. Status Definitions

- **LIVE — VERIFIED**: Route mounted, contract confirmed, and previously verified live; frontend stays opt-in.
- **IMPLEMENTED — APPROVAL PENDING**: Exists on backend but not yet approved/registered in frontend or missing final sign-off.
- **DEMO / LOCAL ONLY**: Frontend uses local mock handlers only (`VITE_USE_MOCKS=true` + `VITE_ENABLE_DEMO_TOOLS=true` for prod builds).
- **PROPOSED — NOT IMPLEMENTED**: Design/contract documented only; no mounted HTTP route.
- **BLOCKED**: Defect, missing route, or missing policy/persistence approval prevents activation.

## 2. HTTP Endpoint Matrix (`/api/v1`)

| Method & Path | Backend Owner / Source | Frontend `endpoints.js` | Status | Notes / Blockers |
|---|---|---|---|---|
| `GET /health` | Godson `routes/index.js` | `live: true` (no UI caller) | LIVE — VERIFIED | Public liveness probe. |
| `GET /health/ready` | Godson `routes/index.js` | `live: true` (no UI caller) | LIVE — VERIFIED | Reports `ready` + `masterDatabase` / `tenantContainer`. |
| `GET /tenant` | Godson `tenant.routes.js` + Siddharth `tenantService` | `live: true` | LIVE — VERIFIED | Raw `Host` only; returns `{ slug, name, status }`. |
| `GET /tenant/context` | Godson `tenant.routes.js` | Unused (legacy) | IMPLEMENTED — APPROVAL PENDING | Hostname echo only; never proves tenant exists. |
| `GET /tenant/config` | Siddharth `tenant-handlers.js` (`start.js`) | Not registered | IMPLEMENTED — APPROVAL PENDING | Public branding + `frontendOrigin`; requires canonical `start.js`. |
| `PATCH /tenant/frontend-origin` | Godson `tenant.routes.js` + Siddharth `tenantService` + Rojin atomic update | Not registered | **BLOCKED** | Godson lacks `validateQuery`, `validation.js` drops explicit `null`, raw `Origin` equality not enforced, CSRF unapproved. |
| `POST /auth/login` | Godson `auth.routes.js` + Siddharth `authService` | `live: true` (opt-in) | LIVE — VERIFIED (open origin gate) | `auth.routes.js` still checks normalized `parseOrigin().origin` instead of raw string equality. |
| `GET /auth/me` | Godson `auth.routes.js` + `authenticate` | `live: true` (opt-in) | LIVE — VERIFIED | Bearer + current membership reread; returns flat `{ id, email, role }`. |
| `POST /auth/refresh` | Godson `auth.routes.js` + `authService` | `live: true` (opt-in) | LIVE — VERIFIED | Empty JSON body `{}` + `HttpOnly` `tenantos_refresh` cookie (`Path=/api/v1/auth`, `SameSite=Lax`, `Secure` in prod). |
| `POST /auth/logout` | Godson `auth.routes.js` + `authService` | `live: true` (opt-in) | LIVE — VERIFIED | Bearer + cookie clearance; returns `{ loggedOut: true }`. |
| `POST /auth/logout-all` | Godson `auth.routes.js` + Siddharth `authService` | Not registered | **BLOCKED** | Still bypasses `createSessionHandoff`, lacks `validateQuery`, lacks CSRF proof. |
| `POST /auth/register` | Godson `auth.routes.js` | Disabled | **BLOCKED** (intentionally disabled) | Public provisioning remains closed by contract. |
| `POST /auth/password-reset/*`, `/auth/email-verification/*` | Internal Siddharth recovery service only | Not registered | PROPOSED — NOT IMPLEMENTED | Do not mount until global invalidation, delivery & contract approved. |
| `GET /users`, `POST /users/invitations`, `PATCH /users/:id`, `DELETE /users/:id` | None mounted in `routes/index.js` | `live: false, mock: true` | DEMO / LOCAL ONLY | Requires M1 protected routes using `requirePermission`. |
| `GET /roles`, `POST /roles`, `PUT /roles/:id`, `DELETE /roles/:id`, `GET /permissions` | None mounted in `routes/index.js` | `live: false, mock: true` | DEMO / LOCAL ONLY | Day 2 demo semantics complete; live `AuthContext.can` fails closed. |
| `GET /dashboard/stats`, `GET /dashboard/activity` | None | `live: false, mock: true` | DEMO / LOCAL ONLY | No backend contract. |
| `PATCH /tenant/branding`, `GET/PATCH /tenant/feature-flags*` | Service unit logic only | `live: false, mock: true` | DEMO / LOCAL ONLY | No HTTP routes mounted. |
| `GET /billing/subscription`, `GET /billing/usage` | None | `live: false, mock: true` | DEMO / LOCAL ONLY | Week 4 proposals only. |
| `GET /audit-logs` | Rojin persistence only | Not registered | PROPOSED — NOT IMPLEMENTED | No HTTP route. |

## 3. Re-Verification of the 10 Known Godson Blockers (`b871f0c`)

Directly checked against `origin/Godson` source in the scratch assembly:

| # | Issue | Status at `b871f0c` | Exact Source Location |
|---|---|---|---|
| 1 | Global `cors()` runs before tenant routes | **STILL OPEN** | `backend/src/app.js` mounts `app.use(cors(...))` before `app.use(config.apiPrefix, routes)` |
| 2 | Raw `Origin` string equality not enforced | **STILL OPEN** | `backend/src/routes/auth.routes.js` & `backend/src/middleware/tenant-cors.middleware.js` compare `parseOrigin(origin).origin` |
| 3 | `logout-all` bypasses `createSessionHandoff` | **STILL OPEN** | `backend/src/routes/auth.routes.js` calls `authService.logoutAllSessions` then `clearRefreshCookie(res)` directly |
| 4 | `logout-all` lacks query validation | **STILL OPEN** | `backend/src/routes/auth.routes.js` mounts `validateLogoutAll` (body only), no `validateQuery` |
| 5 | `PATCH /tenant/frontend-origin` lacks query validation | **STILL OPEN** | `backend/src/routes/tenant.routes.js` mounts `validateBody(frontendOriginBodySchema)` only |
| 6 | Explicit `null` discarded by general validator | **STILL OPEN** | `backend/src/validators/validation.js` line 117 (`input[name] !== undefined && input[name] !== null`) |
| 7 | Alternate runtime drops `permissionService` / `roleService` | **STILL OPEN** | `backend/src/integration/tenant-registry.adapter.js` returns `{ tenantService, authService }` only |
| 8 | Public protected RBAC routes not mounted | **STILL OPEN** | `backend/src/routes/index.js` mounts `/tenant` and `/auth` only; `requirePermission` unused |
| 9 | Independent CSRF proof unapproved | **STILL OPEN** | Team decision pending (Origin equality only today) |
| 10 | Delegation ceilings & `member` compatibility | **STILL OPEN** | Shared policy decision pending (`member` has `[]` provisional grants) |

## 4. Three-Way RBAC Persistence Reconciliation

Verified programmatically across `origin/Rojin 8d0c85f`, `origin/Siddharth 7579974`, and `Nitesh f8d0a64`:

| Contract Item | Rojin `8d0c85f` | Siddharth `7579974` | Nitesh `f8d0a64` | Status |
|---|---|---|---|---|
| 20 canonical permission keys | `database/src/database/rbac-policy.js` | `backend/src/modules/rbac/policy.js` | `frontend/src/features/roles/rolePolicy.js` | **MATCH (PASS)** |
| 5 protected system roles & grants | `owner`/`admin`: 20, `manager`: 6, `viewer`: 4, `member`: 0 | Identical | Identical | **MATCH (PASS)** |
| `authModelDefinitions` (5 models once each) | `Membership`, `Session`, `Role`, `Permission`, `RolePermission` | Required by `runtimeRbacProvider` | N/A | **MATCH (PASS)** |
| Required exports (13 checked) | All present in `database/src/index.js` | Consumed in `repositories.js` / `start.js` | N/A | **MATCH (PASS)** |
| Repository factory methods | Role (6), Permission (4), RolePermission (3), Membership (6) | Exact match in `repositories.js` | Mapped in `rolePolicy` docs | **MATCH (PASS)** |
| Error codes (11 checked) | `rbac-storage.js` | `statuses` map in `repositories.js` | `rolePolicy.js` `messages` (8 UI codes) | **MATCH (PASS)** |
| Master connection & write fence | Optional `masterConnection` (falls back to `getMasterConnection()`); raw `_rbacWriteFence` inside transaction | Does not pass `masterConnection` | N/A | **COMPATIBLE** (requires replica-set/tx-capable MongoDB) |
| `Role.key` & `isSystem` immutability / reserved deleted keys | `immutable: true`, `rbac_role_key_unique`, logical `deletedAt` | Enforced in `role.service.js` | Enforced in demo `rolePolicy.js` | **IMPLEMENTED — LIVE TX TEST PENDING** |
| Provisional `member` compatibility | `member` seeded with `[]` | `[]` | `[]` + demo profile note | **APPROVAL PENDING** |
| Provisioning legacy index fix | `database/src/database/provisioning-indexes.js` (`9a4a90b`) | — | — | **IMPLEMENTED — LIVE UPGRADE RE-TEST PENDING** |
| Mounted HTTP RBAC endpoints | — | Service ready | Demo-only | **BLOCKED (Godson)** |

> **Important correction to Siddharth `docs/ORIGIN_RBAC_READINESS.md`:** That document (written against Rojin `585cfa2`) flagged RBAC persistence as missing and `RBAC_CONFIGURATION_ERROR` as blocking canonical startup. **Rojin `8d0c85f` subsequently landed all models, repositories, `authModelDefinitions`, and `initializeTenantRbac`.** A live replica-set MongoDB startup run is still required to confirm runtime readiness end-to-end.
