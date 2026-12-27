# TenantOS Frontend Phase 6 Team Handoff

## Inspected SHAs

- Nitesh: `a4b8c189121dd937f1ce1fcd72df292a8e3173bf` (branch head; Phase 5/6 work uncommitted locally)
- Godson: `b871f0c08a78924d7d754b7cd48b3d1cd76a3c6d`
- Siddharth: `e5820ee9e2e563a279841b1f5788e6d07d2ef798`
- Rojin: `3baf52cc06a9c18243c6c34151fa9970dc6cf053`
- main: `65ccd6f3245dfcf25d7549b407cea82b73698b34`

All backend evidence below is from an isolated assembly in `%TEMP%/tenantos-phase6/assembly` (Godson HTTP + Siddharth services/composition + Rojin database, disposable MongoDB 6.0.14, Node 26.13.1). No teammate branch or source file was changed.

## Release status: BLOCKED

None of the new operations were activated. The five existing live auth/tenant operations were reverified, but release gates remain open.

## Godson — Express HTTP layer

| Issue | File | Required fix | Reproduction / acceptance test |
|---|---|---|---|
| Global CORS grants before tenant validation | `backend/src/app.js` | Skip global `cors()` for tenant-bound paths (incl. OPTIONS); resolve Host/registry first; tenant-aware exact Origin with credentials and `Vary` | `integration/auth-live.js` → "credentialed preflight permits only the current verified tenant origin". Probe: `OPTIONS /api/v1/auth/login` with `Origin: https://tenantos.example` must return no `Access-Control-Allow-Origin` |
| Noncanonical Origin accepted | `backend/src/routes/auth.routes.js` `validateTenantOrigin` (and `tenant.routes.js` / `tenant-cors.middleware.js`) | Compare raw Origin string exactly with the canonical registered origin; reject trailing slash, default port, `null`, missing | `integration/auth-live.js` → "login requires an exact serialized Origin before credential validation" (expect 403/403). Probe currently returns 200 for `/` and `:443` |
| Logout-all accepts targeting queries | `backend/src/routes/auth.routes.js`, `backend/src/validators/auth.validators.js` | Add `validateLogoutAllQuery` rejecting unknown query keys before handler | `integration/auth-live.js` → "logout-all rejects query targeting before revocation" (expect 400, no cookie, session still valid) |
| Logout-all bypasses session handoff | `backend/src/routes/auth.routes.js` | Use `createSessionHandoff(authService, setRefreshCookie, clearRefreshCookie)` and `handoff.logoutAll(req.tenant.id, req.auth)`; return 200 `data:{loggedOut:true}` even if cookie clear fails, record internal signal, never retry revocation | `integration/auth-live.js` → "logout-all HTTP must preserve confirmed success on cookie clearance failure" (expect 200, `me` 401) |
| PATCH frontend-origin query not validated | `backend/src/routes/tenant.routes.js` | Reject unknown query keys on PATCH before mutation | Probe: `PATCH /api/v1/tenant/frontend-origin?tenantId=x` currently 200; expect 400 |
| Original raw-Origin equality on PATCH | `backend/src/middleware/tenant-cors.middleware.js` `validateTenantOrigin` | Same raw-equality rule as auth | Probe: noncanonical Origin on PATCH currently 200; expect 403 |
| Stale PATCH tests | `backend/tests/tenant-frontend-origin.test.js` | Update clearing/normalization expectations and supply verified ID/slug resolution; 14 failures in combined run | `node --test tests/tenant-frontend-origin.test.js` |
| Development error-propagation expectations | `backend/tests/error-propagation.test.js` or shared error middleware | Reconcile combined error handler behaviour with the four development-mode assertions | `node --test tests/error-propagation.test.js` |
| Auth runtime fixture regenerates expiry | `backend/tests/auth-runtime.integration.test.js` | Reuse a fixed expiry date in the fixture | Single failing middleware test |
| Alternate registry projection | `backend/src/integration/tenant-registry.adapter.js` | **Verified fixed** at `b871f0c` | `integration/team-contracts.js` 11/11 pass |
| CSRF proof | team decision | Agree an independent CSRF proof and rate limits before activating logout-all/frontend-origin | Pending approval |

## Siddharth — services / auth / RBAC

| Issue | File | Required fix |
|---|---|---|
| `tenant-frontend-origin` contract reconciliation | `backend/src/tenant-integration.js`, tests | Clearing is intentionally rejected; align fixtures/tests with Godson. Service-side checks pass in probe |
| Provisioning approval test on Windows | `backend/src/provision-worker.js` `readApproval`, `tests/provisioning.test.js` | File ownership/mode check rejects on Windows; guard POSIX assertions or document platform fork |
| Recovery HTTP routes | internal only | Keep unwired until approved; no public contract exists |
| RBAC HTTP surface | `backend/src/modules/rbac/*` | Service + Godson `requirePermission` pass isolated test (`integration/rbac-middleware.js`). No routes mounted; keep frontend administration demo-only until contracts are approved |
| Global password-reset invalidation | `AUTH_RECOVERY_INTEGRATION.md` | Still gated; no frontend activation |

## Rojin — database

| Issue | File | Required fix | Reproduction / acceptance |
|---|---|---|---|
| Legacy provisioning index conflict | `database/src/models/provisioning-operation.model.js` | Reconcile legacy `operationId_1` / `idempotencyKey_1` with new unique index names; support clean init and upgrade without dropping uniqueness | `integration/provisioning-live.js` currently 0/4: "Index already exists with a different name: operationId_1"; fresh init observed only `_id_` |
| Atomic active-tenant writes / suspension race | database tenure model/repository | Confirm atomic guard for `frontendOrigin` updates and suspension races (per `PERSISTENCE_CONTRACTS.md`) | Required before frontend-origin activation |
| Session retention | `RETENTION_ROLLOUT.md` | Existing retention-live passes; keep production TTL activation out of scope | `integration/retention-live.js` 2/2 |
| Database suite | — | 537 tests: 532 pass, 0 fail, 5 skipped on real MongoDB 6.0.14 | `node --test` from database package |

## Nitesh — React frontend

Done in Phase 6:

- Re-verified live auth adapters against the combined backend (browser-live Acme + Globex pass).
- Added `scripts/check-phase6-multitab.mjs` and fixed cross-tab logout propagation in `src/contexts/AuthContext.jsx` (per-tab generation counters were compared across tabs). Regression test added.
- Lazy-loaded the notification centre (`src/components/Topbar.jsx`) to reduce initial bundle; measured entry JS gzip −1,081 B.
- Fixed strict-mode selector in `reference-lab/audit-app.mjs`.
- Refreshed screenshots; restored production build.
- Did not activate logout-all, frontend-origin, RBAC administration, recovery, analytics, billing or notifications.

Pending for later approval (not started):

- Register logout-all only after Godson fixes query/handoff/CORS/raw-Origin gates and CSRF is approved; add confirmation workflow and same-origin sign-out notification without credentials.
- Register frontend-origin settings only after Godson query/raw-Origin/CSRF and Rojin atomic write evidence; add readback and recovery UX.
- Live admin/RBAC UI only after approved HTTP contracts exist.
- Live analytics/billing/notifications only after approved contracts exist.

## Reproduction recipe (isolated, no repo changes)

1. `git clone https://github.com/Zek-Vampire/TenantOS.git` into a temp dir; add worktrees for `origin/Godson`, `origin/Siddharth`, `origin/Rojin`.
2. Copy Godson `backend` and Rojin `database` to an assembly dir; overlay Siddharth's `src/start.js`, `services.js`, `tenant-integration.js`, `tenant-handlers.js`, `tenant-browser.js`, `provision-worker.js`, `database-bindings.js`, `config/runtime.js`, `utils/service-error.js`, `modules/auth/*`, `modules/rbac`, `modules/tenant/tenant.service.js`, `modules/tenant/frontend-origin.js`, `package*.json`, `integration/`, `scripts/`, `tests/`, `.env.example`.
3. `npm ci` in `backend` and `database` with host npm (engine warning only). Use `npx node@26.13.1` for backend runs.
4. Start disposable `mongod --port 27018 --bind_ip 127.0.0.1 --setParameter ttlMonitorSleepSecs=1 --dbpath <temp>`.
5. Run from `assembly/backend` with `env -u PORT NODE_ENV=test TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018 CLIENT_URL=http://tenantos.local:5173`:
   - `node --test`
   - `node integration/auth-live.js`
   - `node integration/team-contracts.js`
   - `TENANTOS_FRONTEND=<path-to-frontend> node integration/browser-live.js`
   - `TENANTOS_BROWSER=<chromium|firefox|webkit> TENANTOS_FRONTEND=<path> node integration/multitab-live.js` (temp harness; mirrors `browser-live.js` seeding and spawns `scripts/check-phase6-multitab.mjs`)
6. Frontend checks from `frontend/`: `npm test`, `npm run build`, then the scripts listed in `FRONTEND_PHASE6_TEST_MATRIX.md`. Restore the production build after mock-based checks with `npm run build`.

No `.env` files with secrets are required. All data is synthetic (`@example.test`, random DB prefixes, disposable MongoDB).
