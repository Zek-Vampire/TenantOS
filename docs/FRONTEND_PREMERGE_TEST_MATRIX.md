# TenantOS Pre-Merge Verification & Test Matrix

Date: 2026-12-28
Host: Windows, Node `v24.11.1`, npm `11.6.2`, Docker CLI `29.4.0` (daemon stopped), no `mongod`, no `nginx`, no `NVDA`.

## 1. Executed Checks (Updated with Live Continuation Run)

| Check / Command | Context | Result | Notes |
|---|---|---|---|
| `npm test` (Vitest 2.1.9) | `frontend/` | **PASS (exit 0)** | **36/36 files, 387/387 tests passed, 0 failed, 0 skipped** (clean exit, no sandbox EPERM). |
| `npm run build` | `frontend/` | **PASS (exit 0)** | Normal production build restored, 0 CSS warnings. |
| `node reference-lab/audit-bundle.mjs` | `frontend/` | **PASS (exit 0)** | `598,594 B` assets (`index-3swynyL3.css` `147,314 B` / `25,030 B` gzip; `index-BoKUkKZR.js` `303,316 B` / `95,315 B` gzip). |
| `git diff --check` | Repo root | **PASS (exit 0)** | No whitespace errors across `frontend/nginx.conf.example` and `docs/TenantOS-Kit/progress.json`. |
| `node scripts/check-workflows.mjs` | `frontend/` (temp mock build) | **PASS (exit 0)** | Launcher, invalid workspace, Acme and Globex workflows passed. |
| `node scripts/check-phase5-verification.mjs` | `frontend/` (temp mock build) | **PASS (exit 0)** | **All 6 combinations passed:** Chromium, Firefox, WebKit × Acme & Globex. |
| `node scripts/check-theme-refinement.mjs` | `frontend/` (temp mock build) | **PASS (exit 0)** | **All 3 engines passed:** Chromium, Firefox, WebKit. |
| `node scripts/check-live-boundary.mjs` | `frontend/` (prod build) | **PASS (exit 0)** | Synthetic tenant verified; pending sign-in disabled; zero auth/protected calls. |
| `node scripts/check-auth-contract.mjs` | `frontend/` | **PASS (exit 0)** | Login, retry, profile, denial, expiry, logout, workspace errors passed. |
| `node scripts/check-cookie-session.mjs` | `frontend/` | **PASS (exit 0)** | Chromium cookie rotation, reload, retry, expiry, tenant isolation, logout passed. |
| `node scripts/check-phase4-verification.mjs` | `frontend/` | **PASS (exit 0)** | Simultaneous expiry refresh (2 tabs), tab close, cross-tab logout, no-Web-Locks fallback passed. |
| **Live integrated backend — `check-integrated-auth.mjs`** | Chromium → Vite → Express → **MongoDB 6.0.14 RS** (Node `v26.13.1`) | **PASS (exit 0)** | Tenant, login + HttpOnly cookie attrs, profile/role, reload + rotation, real 1-min renewal, concurrent wake shared 1 refresh, workspace isolation, logout/clearance/reload, suspended workspace all passed. |
| **Live integrated backend — `check-phase6-multitab.mjs`** | **Chromium, Firefox, WebKit** → Express → **MongoDB 6.0.14 RS** (Node `v26.13.1`) | **PASS 3/3 engines (exit 0)** | All 9 multi-tab checks passed on every engine (second-tab restore, no storage leakage, concurrent expiry 2×200, logout broadcast w/o credentials, reload stays anonymous, delayed logout ignored, closed tab non-blocking, workspace isolation, no-Web-Locks fallback). |
| **Live canonical RBAC startup + seed + evaluate probe** | Assembly + **MongoDB 6.0.14 RS** (Node `v26.13.1`) | **PASS (exit 0)** | `buildContainer` succeeded with `permissionService` & `roleService` (**`RBAC_CONFIGURATION_ERROR` resolved**); isolated `acme` & `globex` first seeds created `20/5/50` each, repeat seed `0/0/0`; manager allow/deny, member deny, cross-tenant deny all passed. |
| `integration/rbac-middleware.js` | Assembly (Node `v26.13.1`) | **2/2 PASS (exit 0)** | Middleware + production hook container fail-closed check passed. |
| `integration/team-contracts.js` | Assembly (Node `v26.13.1`) | **11/11 PASS (exit 0)** | Provider/adapter/lifecycle/shutdown contracts passed. |
| `integration/frontend-origin.js` | Assembly (Node `v26.13.1`) | **2/2 PASS (exit 0)** | M2/M4 origin set/unset & atomic predicates passed. |
| `integration/auth-live.js` | Assembly + **MongoDB 6.0.14 RS** (Node `v26.13.1`) | **15/21 PASS (6 FAIL)** | Canonical startup succeeded; 5 subtest failures match the open Godson HTTP defects (plus 1 parent subtest). |
| `integration/auth-repositories.js` | Assembly (Node `v26.13.1`) | **1/2 PASS (1 FAIL)** | Line 102 threw `AUTH_REPOSITORY_FAILURE` instead of expected `AUTH_CONFIGURATION_ERROR`. |
| `integration/frontend-origin-live.js` | Assembly + **MongoDB 6.0.14 RS** (Node `v26.13.1`) | **0/1 FAIL** | Fails closed with `RBAC_CONFIGURATION_ERROR` (test omits `authModelDefinitions` while Rojin `8d0c85f` exports RBAC factories). |
| `integration/browser-live.js` | Assembly + **MongoDB 6.0.14 RS** (Node `v26.13.1`) | **0/1 FAIL** | Fails with `ROLE_NOT_FOUND` (Globex fixture creates `'editor'` membership without creating `'editor'` custom role first). |
| Lockfile SPDX license audit | `frontend/` & `reference-lab/` | **PASS** | `195/195` + `2/2` declared, 0 missing. |
| Gallery manifest & PNG count check | Read-only | **PASS** | 44 pages, `failures: []`, 114 PNGs (`desktop 43`, `tablet 35`, `mobile 36`). |
| **Local `nginx:alpine` — `nginx -t` & 14-check runtime suite (`U27`)** | `nginx/1.31.11` (`sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8`) + self-signed cert + stub API | **PASS (exit 0, 14/14)** | Caught & fixed spoofed `X-Forwarded-Host` passthrough (`proxy_set_header X-Forwarded-Host ""`). HTTP→HTTPS 301, ACME, TLS 1.2/1.3, deep links, single immutable `Cache-Control`, dotfile 403, Host preservation, Cookie/Auth passthrough, 500/502, local rollback reload passed. Cleaned up. Evidence: `u27-nginx-local.json`. |
| `node reference-lab/audit-records.mjs` | Root/frontend | **PASS (exit 0)** | `787 692 []` (0 duplicate PNG hashes). |
| `node docs/TenantOS-Kit/queue.mjs . --strict` | Repo root | **Exit 1 (expected)** | `{ verified: 780, total: 787, open: 0, blocked: [RG, U19, U27, U35, F07, F17, F26], invalid: [] }`. |

## 2. Still Not Executed (User Action / External Infrastructure Blocked)

| Check | Reason Not Run |
|---|---|
| Staging / production deployment, CA TLS certs, live monitoring/alerting, production rollback (`U27`) | Local `nginx:alpine` validation passed, but no deployed host exists yet. |
| Manual NVDA / VoiceOver speech capture | NVDA is not installed on this Windows host; macOS VoiceOver unavailable. |
| Live protected RBAC HTTP routes (`U35`) | Godson `b871f0c` mounts no RBAC HTTP routes using `requirePermission`. |

## 3. Production Bundle Comparison (`dist/assets/`)

| Asset | `f8d0a64` Baseline | Pre-Merge Build | Delta |
|---|---:|---:|---:|
| `index-*.js` | 303,316 B (95,315 B gzip) | 303,316 B (95,315 B gzip) | **0 B** |
| `index-*.css` | 147,314 B (25,030 B gzip) | 147,314 B (25,030 B gzip) | **0 B** |
| `NotificationCentre-*.js` | 4,556 B (1,640 B gzip) | 4,556 B (1,640 B gzip) | **0 B** |
| Total `dist/assets/` | 598,594 B | 598,594 B | **0 B** |
| Total `dist/` (excl. maps, incl. `index.html` + `_redirects`) | — | 600,468 B | — |

No frontend source or dependency was changed; the normal production build was restored after the temporary mock-build checks.
