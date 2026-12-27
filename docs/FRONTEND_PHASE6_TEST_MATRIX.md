# TenantOS Frontend Phase 6 Test Matrix

## Branch and environment

| Item | Value |
|---|---|
| Frontend | `Nitesh` `a4b8c18` + uncommitted Phase 5 and Phase 6 changes |
| Godson inspected | `b871f0c08a78924d7d754b7cd48b3d1cd76a3c6d` |
| Siddharth inspected | `e5820ee9e2e563a279841b1f5788e6d07d2ef798` |
| Rojin inspected | `3baf52cc06a9c18243c6c34151fa9970dc6cf053` |
| Host Node / npm | v24.11.1 / 11.6.2 |
| Backend Node | v26.13.1 (`npx node@26.13.1`) |
| MongoDB | 6.0.14 disposable on `127.0.0.1:27018`, fresh data dir, `ttlMonitorSleepSecs=1` |
| Backend packages | express 5.3.0, mongoose 9.13.4, argon2 0.45.3, jsonwebtoken 9.0.3, express-rate-limit 8.7.6 |
| Browser automation | Playwright 1.66.0, Chromium 160.0.8195.19, Firefox/WebKit via Playwright 1.66.0 |
| Docker | Unavailable (daemon not running); local `mongod.exe` from cache used instead |

## Frontend checks

| Command | Result |
|---|---|
| `npm test` | PASS — 33 files, **367 tests** (was 366; +1 cross-tab logout regression) |
| `npm run build` | PASS — production restored; entry `index-DJcu9YFw.js` 298,969 B / 93,611 gzip; CSS 146,453 B / 25,206 gzip |
| `node reference-lab/audit-bundle.mjs` | PASS — total 589,207 B (entry JS 298,969 + CSS 146,453 parsed assets; CSS unchanged) |
| `node reference-lab/audit-app.mjs` | PASS — two tenants, five routes, four widths, filter and draft recovery (fixed strict selector `Unsaved changes`) |
| `node reference-lab/check-palette.mjs` | PASS — minimum contrast 7.0047 |
| `node reference-lab/check-engines.mjs` | PASS — Chromium/Firefox/WebKit × Acme/Globex |
| `node reference-lab/check-reflow.mjs` | PASS — 70 layouts |
| `node scripts/check-workflows.mjs` | PASS — launcher, Acme, Globex workflows |
| `node scripts/check-auth-contract.mjs` | PASS — intercepted auth contract (fixtures) |
| `node scripts/check-cookie-session.mjs` | PASS — real HTTP fixture through Vite (Chromium) |
| `node scripts/check-live-boundary.mjs` | PASS — production bundle, pending sign-in disabled |
| `node scripts/check-phase4-verification.mjs` | PASS — multi-tab fixture checks incl. cross-tab logout and no-Web-Locks fallback |
| `node scripts/check-phase5-verification.mjs` | PASS — Chromium, Firefox, WebKit (acme + globex) |
| `node scripts/check-gallery.mjs` | PASS — 114 offline images across 44 views |
| `npm run ui:screenshots` | PASS — 114 images / 44 views, refreshed after UI change |

Production build was restored after the mock screenshot build and re-audited.

## Combined backend (isolated assembly)

| Suite | Result | Notes |
|---|---|---|
| Backend `node --test` | 1,016 tests — **996 pass, 20 fail**, 0 skipped | See failure classification below |
| Database `node --test` | 537 tests — **532 pass, 0 fail, 5 skipped** | Real MongoDB integration ran; 5 skipped by suite guards |
| `integration/assignment-contract.js` | 1/1 PASS | Duplicate database assignment rejected |
| `integration/auth-repositories.js` | 2/2 PASS | Real repositories + simulated driver |
| `integration/frontend-auth-contract.js` | 1/1 PASS | Real frontend decoders (source copied into temp sibling) |
| `integration/team-contracts.js` | 11/11 PASS | Alternate registry now preserves `frontendOrigin` |
| `integration/rbac-middleware.js` | 1/1 PASS | M1 `authenticate`/`requirePermission` with M2 services |
| `integration/retention-live.js` | 2/2 PASS | Real TTL/rotation retention |
| `integration/provisioning-live.js` | **0/4 FAIL** | Legacy index conflict (`operationId_1`, code 85); fresh index init missing expected index |
| `integration/auth-live.js` | 14/21 pass — **6 subtest failures** + failed parent | Real Express + MongoDB |
| `integration/browser-live.js` | 1/1 PASS (147.8 s) | Real browser → Vite proxy → Express → MongoDB, Acme + Globex |

### Backend unit test failures (20)

| Count | Test | Cause | Owner |
|---|---|---|---|
| 14 | `tests/tenant-frontend-origin.test.js` PATCH cases | Stale Godson fixtures: old clearing/normalization expectations and old verified-slug resolver; service now rejects clearing and requires slug resolution. Probe shows owner/admin PATCH with exact Origin works (200), member 403, extra body 400, missing Origin 403, null 400 | Godson (tests) / Siddharth |
| 4 | `tests/error-propagation.test.js` development-mode cases | Combined error handler differs from development expectations | Godson / Siddharth |
| 1 | `tests/auth-runtime.integration.test.js` five-field middleware | Fixture regenerates session expiry on each read | Godson (fixture) |
| 1 | `tests/provisioning.test.js` operator approvals | `readApproval` returns "Invalid approval location" on Windows (file mode/ownership check) | Siddharth (harness platform) |

### `auth-live.js` real HTTP/MongoDB failures

1. PATCH extra targeting fields: 403 vs 400 — harness call omits Origin, so Origin denial runs first; probe with Origin returns 400.
2. `tenant origin PATCH` parent: same cause (403 vs 400).
3. Credentialed preflight permits only verified tenant origin: CLIENT_URL preflight got `Access-Control-Allow-Origin: https://tenantos.example` — global CORS leak (Godson `app.js`).
4. Login requires exact serialized Origin: trailing slash and `:443` Origins returned 200/401 path instead of 403 (Godson `parseOrigin`).
5. Logout-all rejects query targeting: `?userId=other` returned 200 and revoked (Godson `auth.routes.js`).
6. Logout-all cookie-clearance failure: returned 500 after committed revocation instead of 200 (Godson bypasses `createSessionHandoff`).

Passing live evidence includes login/me/logout, rotation/replay, refresh expiry, cookie failure semantics for refresh/logout, registry/Bearer binding, conditional rotation winner, logout-all service revocation + sibling survival, scoped handoff clear-failure, invalid/foreign credential rejection, persistence failure, and login-during-bulk race.

## Real browser-to-database evidence (new in Phase 6)

| Check | Result | Detail |
|---|---|---|
| `integration/browser-live.js` (existing harness, current frontend working tree) | PASS | Acme and Globex: tenant lookup, login, HttpOnly cookie attributes, flat profile, reload rotation, real one-minute renewal, server expiry bounded retry, concurrent wake single refresh, workspace switch/isolation, logout + cookie clearance + reload anonymous, suspended workspace. Chromium, no interception on test origins. |
| `scripts/check-phase6-multitab.mjs` (new frontend script) driven by temp `integration/multitab-live.js` | PASS in **Chromium, Firefox, WebKit** | 9 checks per engine: second-tab restore, no credential in storage, concurrent expiry across two tabs (2 real refreshes, 0 losing rotations), logout propagation from cold-restored tab, no credential data in BroadcastChannel message, reload stays anonymous, delayed old logout ignored, closed tab does not block coordination, workspace switch isolation, no-Web-Locks single-tab refresh. |

### Multi-tab defect found and fixed

- Before fix: logout in the tab that cold-restored the session (in-memory generation 0) did not sign out the tab that logged in (generation 1), because `AuthContext` compared per-tab generation counters across tabs (`data.sessionGeneration < currentGeneration`).
- Fix: accept a valid same-tenant logout message from any tab and rely on the send-time guard (`data.at < startedAt`) to ignore delayed old messages. Regression unit test added in `tests/phase35Audit.test.jsx` (367th test).
- Verified: multi-tab real-backend test now passes in all three engines; Phase 3.5/4 fixture checks still pass.

## Not tested / not available

- Production HTTPS `Secure` cookies, deployed CORS/preflight, real DNS/hosts, third-party cookie behaviour.
- Lost network response during refresh in a real browser (unit/token-generation and monotonic retry guards only).
- Screen-reader speech and physical-device accessibility.
- Logout-all, frontend-origin, RBAC administration, recovery and analytics in the browser (blocked/no routes; frontend not activated).
- Live notification feed, audit retrieval, billing (no API exists).
- Multi-tab tests were run in one browser instance per engine with isolated contexts; not across separate machines/browsers.
