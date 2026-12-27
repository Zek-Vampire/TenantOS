# TenantOS Frontend Phase 6 API Matrix

Inspected snapshots: Godson `b871f0c`, Siddharth `e5820ee`, Rojin `3baf52c`, Nitesh `a4b8c18` + uncommitted Phase 5/6 working tree. Evidence comes from the isolated assembly in `%TEMP%/tenantos-phase6/assembly` (Godson HTTP + Siddharth services/composition + Rojin database + disposable MongoDB 6.0.14).

Status values: **LIVE VERIFIED**, **LIVE APPROVAL PENDING**, **DEMO ONLY**, **BLOCKED**, **NOT IMPLEMENTED**, **NOT TESTED**.

## Operations

| # | Method and path | Route / service | Persistence | Request / response | Auth / authz / tenant | Origin & CSRF | Frontend | Evidence | Status |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `GET /api/v1/health` | `routes/index.js` inline | none | 200 `{success:true,message}` | public, any host | none | registry live, no UI caller | probe: 200 | LIVE VERIFIED |
| 2 | `GET /api/v1/health/ready` | `routes/index.js` + `app-runtime.getReadiness` | master/container state | 200/503 `{success,data:{ready,dependencies}}` | public, any host | none | registry live, no UI caller | probe after start: 200 | LIVE VERIFIED |
| 3 | `GET /api/v1/tenant` | `tenant.routes.js` + `registryTenantResolution` + Siddharth `tenantService.getActiveTenant` | master tenant registry | 200 `data:{slug,name,status}` | public; tenant from raw `Host` only | `tenantAwareCors` | `TenantContext` live, strict shape validator | probe: 200 active, 404 unknown, 403 suspended; browser-live both tenants; `tenant.registry` tests | LIVE VERIFIED |
| 4 | `GET /api/v1/tenant/context` | `tenant.routes.js` inline | none | 200 hostname echo | public; host-derived | global CORS | not called by frontend | probe: 200 | LIVE VERIFIED (legacy, unused) |
| 5 | `GET /api/v1/tenant/config` | Siddharth `tenant-handlers.publicConfig` mounted by `start.js` | master branding + tenant origin | 200 public branding + `frontendOrigin` | public; Host-derived | `tenantAwareCors` | no frontend consumer | not browser-tested this phase | LIVE APPROVAL PENDING |
| 6 | `PATCH /api/v1/tenant/frontend-origin` | `tenant.routes.js` + Siddharth `createTenantIntegration` + `tenantService.updateFrontendOrigin` | master active-tenant write (Rojin atomic write protection) | body exactly `{frontendOrigin}`; 200 `data:{tenant:{slug,name,status,frontendOrigin}}` | Bearer + `matchAuthenticatedTenant` + `requireRole(owner, admin)` | tenant `frontendOrigin` equality; query not validated; CSRF unapproved | not registered; feature unavailable | probe and `auth-live`: owner/admin 200, member 403, extra body 400, null 400, missing Origin 403; **query `?tenantId=x` 200**, **noncanonical Origin `/` 200**; stale `tenant-frontend-origin` tests fail | BLOCKED |
| 7 | `POST /api/v1/auth/login` | `auth.routes.js` + Siddharth `authService.login` | master identity + tenant membership + session | `{email,password}`; 200 `data:{accessToken,tokenType:'Bearer',expiresIn,user:{id,email,role}}` | public; Host tenant; credentials only | exact serialized tenant `frontendOrigin`; no independent CSRF | `auth.service.js` opt-in live; verified in real browser | `auth-live` login/me/logout subtests pass; browser-live Acme+Globex; probe 200; **noncanonical `/` and `:443` Origins also 200 (defect)** | LIVE VERIFIED (with open origin gate) |
| 8 | `GET /api/v1/auth/me` | `auth.routes.js` + `authenticate` + `authService.getCurrentUser` | master identity + tenant membership + session | 200 `data:{id,email,role}` | Bearer; current membership and role; Host tenant | exact Origin not required (safe GET) | live adapter; verified in browser | browser-live profile checks pass; `auth-live` pass | LIVE VERIFIED |
| 9 | `POST /api/v1/auth/refresh` | `auth.routes.js` + `authService.refreshSession` | tenant session CAS rotation | body `{}` + HttpOnly cookie; 200 `data:{accessToken,tokenType,expiresIn}` | refresh cookie only; Host tenant | exact serialized tenant `frontendOrigin` | live adapter; cookie rotation verified | browser-live reload/expiry/concurrency pass; multitab pass; `auth-live` rotation/replay pass | LIVE VERIFIED |
| 10 | `POST /api/v1/auth/logout` | `auth.routes.js` + `authenticate` + `authService.logoutSession` | tenant session revocation | empty body + Bearer + cookie; 200 `data:{loggedOut:true}` | Bearer; current session; Host tenant | exact serialized tenant `frontendOrigin` | live adapter; confirmed server sign-out | browser-live logout/clearance pass; multitab logout propagation pass | LIVE VERIFIED |
| 11 | `POST /api/v1/auth/logout-all` | `auth.routes.js` + `authService.logoutAllSessions` | tenant session bulk revocation | empty body; 200 `data:{loggedOut:true}` | Bearer; tenant match | exact Origin; **targeting query accepted**; **bypasses `createSessionHandoff`** | not registered in endpoint registry; no UI | `auth-live`: query `?userId=other` returns **200** (expected 400); clear-failure returns **500** after committed revocation (expected 200); service-level handoff passes | BLOCKED |
| 12 | `POST /api/v1/auth/register` | `auth.routes.js` + provisioning gate | none (gate rejects before write) | `{email,password}` | public route, provisioning disabled | tenant Origin required | disabled by contract | `auth-live` registration gate passes (403 without Origin, 500 `AUTH_CONFIGURATION_ERROR` with Origin, zero writes) | BLOCKED (intentionally disabled) |
| 13 | `POST /api/v1/auth/password-reset/request`, `/confirm`, `/email-verification/request`, `/confirm` | none mounted; internal recovery service only | design targets (recovery store) | proposed only | — | — | disabled; no fake success | not tested as HTTP | NOT IMPLEMENTED (BLOCKED) |
| 14 | Member listing, invitations, membership status/removal, role assignment, role management, permission retrieval | no HTTP routes in Godson `routes/index.js`; Siddharth RBAC service + Godson `requirePermission` middleware exist | RBAC repositories designed (Rojin docs) | — | — | — | demo-only administration; live permissions fail closed | `rbac-policy`/`rbac` tests and `integration/rbac-middleware.js` pass (1/1) | NOT IMPLEMENTED (DEMO ONLY) |
| 15 | Audit log retrieval | none | audit persistence exists in database | — | — | — | none | — | NOT IMPLEMENTED |
| 16 | Notification retrieval / realtime feed | none | none | — | — | — | local browser notices only | — | NOT IMPLEMENTED (DEMO/LOCAL) |
| 17 | Analytics history / dashboard stats / dashboard activity | none | none | — | — | — | demo-only data | — | NOT IMPLEMENTED (DEMO ONLY) |
| 18 | `PATCH /api/v1/tenant/branding`, `GET/PATCH /api/v1/tenant/feature-flags*` | none | branding persistence exists in master | — | — | — | demo-only with local preview | backend service unit tests only | NOT IMPLEMENTED (DEMO ONLY) |
| 19 | Subscription, usage (`/billing/subscription`, `/billing/usage`) | none | none | — | — | — | demo-only | — | NOT IMPLEMENTED (DEMO ONLY) |
| 20 | Users, roles, permissions endpoints (`/users*`, `/roles*`, `/permissions`) | none | RBAC designed | — | — | — | demo-only | — | NOT IMPLEMENTED |
| 21 | Operator provisioning worker (CLI, not HTTP) | `provision-worker.js` | master/tenant provisioning collections | file-based approvals | operator only | n/a | n/a | `integration/provisioning-live.js` **0/4 pass** | BLOCKED |

## Cross-cutting findings

| Gate | Source | Observed | Owner |
|---|---|---|---|
| Global CORS grant on tenant preflight | `backend/src/app.js` global `cors()` runs before tenant routing | `OPTIONS /api/v1/auth/login` with `Origin: https://tenantos.example` returned **204** with `Access-Control-Allow-Origin: https://tenantos.example` (CLIENT_URL) | Godson |
| Noncanonical Origin accepted | `auth.routes.js` `parseOrigin` normalizes via `new URL()` | Login with `https://acme.tenantos.example/` and `:443` returned **200**; expected 403 | Godson |
| Logout-all targeting query | `auth.routes.js` has no query validator | `?userId=other` returned **200** and revoked the caller | Godson |
| Logout-all bypasses handoff | `auth.routes.js` calls service then `clearRefreshCookie` directly | Clear failure → **500** after committed revocation; handoff helper returns `{loggedOut:true,cookieCleared:false}` | Godson |
| PATCH query validation | `tenant.routes.js` validates body only | `?tenantId=x` accepted (200). Body targeting rejected (400). Noncanonical Origin accepted (200) | Godson |
| Independent CSRF proof | pending team decision | No CSRF token/header implemented; Origin equality is the only proof | Godson + Nitesh |
| Atomic active-tenant write / suspension race | Rojin 025d65b atomic write exists; suspension race still open per Siddharth handoff | Not fixed this phase | Rojin |
| Legacy provisioning index conflict | Rojin database `provisioning-operation.model.js` | `provisioning-live` fails: existing `operationId_1` conflicts with new unique name (code 85); fresh index init missing expected index | Rojin (reconcile) / Godson (harness) |
| Alternate registry projection | Godson `integration/tenant-registry.adapter.js` | `integration/team-contracts.js` 11/11 pass — `frontendOrigin` preserved | Fixed at Godson b871f0c |
| Public registration gate | `auth-live` registration gate subtest | Pass: no writes, generic error | Preserved |
