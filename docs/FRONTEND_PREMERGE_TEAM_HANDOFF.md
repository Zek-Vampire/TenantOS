# TenantOS Pre-Merge Team Handoff

Date: 2026-12-28
From: Member 3 — Nitesh (`Nitesh` @ `f8d0a64`)
To: Godson (`b871f0c`), Siddharth (`7579974`), Rojin (`8d0c85f`), Nitesh

No teammate approval is assumed unless documented in the referenced branch commits.

---

## 1. Godson (`origin/Godson` @ `b871f0c`)

### G-1 · Global CORS runs before tenant routes
- **Severity:** High (Security / Release Blocker)
- **File:** `backend/src/app.js`
- **Reproduction:** Send `OPTIONS /api/v1/auth/login` with `Origin: https://tenantos.example` (global `CLIENT_URL`).
- **Expected:** No `Access-Control-Allow-Origin` on tenant paths unless it matches the verified tenant `frontendOrigin`.
- **Actual:** `app.use(cors(...))` executes before `app.use(config.apiPrefix, routes)` and grants `CLIENT_URL`.
- **Required fix:** Exclude tenant-bound routes (including `OPTIONS`) from global `cors()`; resolve Host/registry first, then apply tenant-aware CORS with `Vary: Origin`.
- **Acceptance test:** `integration/auth-live.js` preflight test returns no `Access-Control-Allow-Origin` for mismatched global origin.

### G-2 · Raw serialized `Origin` equality not enforced
- **Severity:** High (Security / Release Blocker)
- **File:** `backend/src/routes/auth.routes.js`, `backend/src/middleware/tenant-cors.middleware.js`
- **Reproduction:** Send `POST /api/v1/auth/login` or `PATCH /api/v1/tenant/frontend-origin` with `Origin: https://acme.tenantos.example/` or explicit `:443`.
- **Expected:** HTTP `403` before credential/write execution.
- **Actual:** `parseOrigin(origin).origin === parseOrigin(frontendOrigin).origin` normalizes away trailing slash and default port.
- **Required fix:** Require exact raw string equality with the canonical stored `frontendOrigin`; reject missing, `null`, and noncanonical headers.
- **Acceptance test:** `integration/auth-live.js` noncanonical origin probes return `403`.

### G-3 · `POST /auth/logout-all` bypasses `createSessionHandoff` and lacks query validation
- **Severity:** High (Security / Contract Blocker)
- **File:** `backend/src/routes/auth.routes.js`, `backend/src/validators/auth.validators.js`
- **Reproduction:** Call `POST /api/v1/auth/logout-all?userId=other` or trigger cookie-clear failure after revocation.
- **Expected:** `400` on any targeting query param; `200 { success: true, data: { loggedOut: true } }` via `createSessionHandoff` even if cookie clearance fails.
- **Actual:** No `validateQuery` mounted; calls `authService.logoutAllSessions` then `clearRefreshCookie(res)` directly.
- **Required fix:** Mount empty-query validator before mutation and route through `createSessionHandoff` with `{ tenantId: req.tenant.id, ...req.auth }`.
- **Acceptance test:** `integration/auth-live.js` logout-all query and cookie-clear failure subtests pass.

### G-4 · `PATCH /tenant/frontend-origin` lacks query validation and validator drops explicit `null`
- **Severity:** High (Contract Blocker)
- **File:** `backend/src/routes/tenant.routes.js`, `backend/src/validators/validation.js` (line 117)
- **Reproduction:** Call `PATCH /api/v1/tenant/frontend-origin?tenantId=other` or send `{ "frontendOrigin": null }`.
- **Expected:** `400` for any targeting query; explicit `null` preserved through validation for origin removal (while omission/`""` returns `400`).
- **Actual:** No `validateQuery`; `validation.js` treats `input[name] === null` as absent (`!present`).
- **Required fix:** Add query rejection middleware and support nullable own properties for `frontendOrigin` without weakening other schemas.
- **Acceptance test:** Explicit `null` clears origin (200); omitted/`""`/query params return `400`.

### G-5 · Alternate runtime drops RBAC services & no RBAC HTTP routes mounted
- **Severity:** High (Blocks `U35` / Day 3)
- **File:** `backend/src/integration/tenant-registry.adapter.js`, `backend/src/routes/index.js`
- **Reproduction:** Inspect `buildApplicationContainer` return value and `routes/index.js`.
- **Expected:** Canonical `start.js` used (or alternate builder publishes `permissionService` and `roleService`); protected RBAC routes mounted with `requirePermission({ resource, action })` after Host resolution, `authenticate`, and `matchAuthenticatedTenant`.
- **Actual:** `buildApplicationContainer` returns `{ tenantService, authService }` only; `routes/index.js` mounts `/tenant` and `/auth` only.
- **Required fix:** Align runtime composition and mount agreed RBAC HTTP routes + current-user permission contract.
- **Acceptance test:** Live HTTP tests against isolated replica-set MongoDB pass stale Manager, revoked grant, suspended membership, wrong tenant, missing service, and `member` profile access checks.

### G-6 · Stale backend fixtures
- **Severity:** Medium
- **File:** `backend/tests/tenant-frontend-origin.test.js`, `backend/tests/auth-runtime.integration.test.js`
- **Required fix:** Update 9 `frontend-origin` assertions (explicit `null`, trusted slug resolver, normalized expectation) and use a stable expiry fixture date in `auth-runtime.integration.test.js` (per Siddharth `ORIGIN_RBAC_READINESS.md` Section 7).

---

## 2. Siddharth (`origin/Siddharth` @ `7579974`)

### S-1 · `RBAC_CONFIGURATION_ERROR` on canonical startup is RESOLVED — 3 live fixture regressions found
- **Severity:** High (Unblocks `U35` backend readiness; requires fixture updates)
- **Files:**
  - `backend/integration/browser-live.js` (line 59) — **LIVE FAIL: `ROLE_NOT_FOUND`**. Globex fixture calls `mRepo.create({ role: 'editor' })` without creating the `'editor'` custom role first (now enforced by Rojin `8d0c85f` `membership.repository.js:293`).
  - `backend/integration/frontend-origin-live.js` (line 15) — **LIVE FAIL: `RBAC_CONFIGURATION_ERROR`**. Calls `createDatabaseHooks({ ...db, normalizeFrontendOrigin }, { isTest: true, mongoUri, mongoDbName })` with no `modelDefinitions`, while Rojin `8d0c85f` exports RBAC factories so `runtimeRbacProvider()` fails closed.
  - `backend/integration/auth-repositories.js` (line 102) — **FAIL: `AUTH_REPOSITORY_FAILURE` vs expected `AUTH_CONFIGURATION_ERROR`**.
- **Verified live (MongoDB 6.0.14 RS + Node `v26.13.1`):**
  - Canonical production `buildContainer` **succeeded** and returned `authService, brandingService, permissionService, resolveTenantDatabase, roleService, tenantConfigService, tenantService`.
  - Isolated two-tenant seeding (`acme`, `globex`) created `20` permissions / `5` roles / `50` associations each; repeat seed returned `0/0/0`.
  - `permissionService.evaluate`: manager allow/deny, member deny, and cross-tenant deny all passed.
  - `auth-live.js`: **15/21 passed** (6 failures match the 5 open Godson HTTP defects).
- **Required action:** Update those 3 integration fixtures (`browser-live.js` create `'editor'` role before membership, `frontend-origin-live.js` pass `db.authModelDefinitions` or omit RBAC factories, reconcile `auth-repositories.js` expected code).

### S-2 · Confirm delegation ceilings, last-admin rule, and provisional `member` compatibility
- **Severity:** High (Shared Policy Blocker)
- **File:** `docs/RBAC_SERVICE_CONTRACT.md`, `backend/src/modules/rbac/policy.js`
- **Required action:** Finalize whether `member` remains `[]` or receives workspace-safe grants, document delegation limits preventing self-escalation by custom actors, and approve origin-removal recovery path.

### S-3 · Combined backend test alignment
- **Severity:** Medium
- **File:** `backend/tests/*`
- **Required action:** Re-verify the 10 remaining combined failures after Godson updates G-4 and G-6.

---

## 3. Rojin (`origin/Rojin` @ `8d0c85f`)

### R-1 · Live transaction-capable MongoDB requirement & `_rbacWriteFence` documentation
- **Severity:** Medium (Ops / Integration Contract)
- **File:** `database/src/repositories/rbac-storage.js`, `database/src/database/rbac-seed.js`
- **Context:** Our audit confirms full static alignment with Siddharth `7579974` and Nitesh `f8d0a64`. Writes use `createMasterTransactionRunner` and raw `_rbacWriteFence` on master `tenants` documents.
- **Required action:** Confirm in integration handoff that local/staging/CI MongoDB instances **must run as a replica set** (standalone `mongod` cannot run RBAC write transactions) and confirm `initializeTenantRbac` invocation timing during provisioning.

### R-2 · Re-verify legacy provisioning index upgrade on live MongoDB
- **Severity:** Medium
- **File:** `database/src/database/provisioning-indexes.js` (`9a4a90b`)
- **Required action:** Re-run `integration/provisioning-live.js` (previously 0/4 in Phase 6 against `3baf52c`) on both fresh init and legacy `operationId_1` / `idempotencyKey_1` databases.

---

## 4. Nitesh (`Nitesh` @ `f8d0a64` + this pre-merge pass)

### Completed in this pass
- Fixed and hardened `frontend/nginx.conf.example` (removed invalid `npm` token on line 6; added TLS/HSTS, `Host`-only forwarding, security headers, cache policies, dotfile deny).
- Verified 3-way RBAC policy match (Rojin `8d0c85f` ↔ Siddharth `7579974` ↔ Nitesh `f8d0a64`).
- Reconciled `progress.json` (`U27` and `U35` reasons updated accurately; `780/787`, `open: 0`, `invalid: []`).
- Verified `audit-records.mjs` (`787 692 []`), lockfile SPDX licenses (`195/195` + `2/2`, 0 missing), unit suite (`36/36` files, `387/387` tests), build (`598,594 B` assets restored), live boundary, auth contract, cookie session, Phase 4 cross-tab, Chromium Phase 5 & theme refinement.
- Created all 8 `FRONTEND_PREMERGE_*.md` docs including the NVDA/VoiceOver manual runbook.

### Remaining M3 tasks (pending external dependencies)
1. **Manual AT run (`U19`, `F07`, `F17`):** Run NVDA on Windows (and VoiceOver if macOS available) using [FRONTEND_PREMERGE_ACCESSIBILITY.md](FRONTEND_PREMERGE_ACCESSIBILITY.md).
2. **Deployment verification (`U27`):** Local `nginx:alpine` (`nginx/1.31.11`, `sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8`) passed `nginx -t` (exit 0) and 14/14 runtime checks after fixing spoofed `X-Forwarded-Host` passthrough (`proxy_set_header X-Forwarded-Host ""`). Still requires real staging/production deployment, CA wildcard TLS certs, live monitoring/alerting, and production rollback drill. Evidence: `docs/TenantOS-Kit/evidence/application/u27-nginx-local.json`.
3. **Live backend + multi-tab re-run (`U35` & Phase E):** Once Docker/MongoDB replica set + Godson fixes land, run `check-integrated-auth.mjs` and `check-phase6-multitab.mjs` (3 engines).
4. **Source provenance (`RG`):** Obtain accessible source revisions/licenses or lead sign-off for unreachable external design links.
5. **Do not start Day 3 live RBAC activation or Week 4 billing** until M1/M2 endpoints, CSRF proof, delegation limits, and `member` compatibility are formally approved.
