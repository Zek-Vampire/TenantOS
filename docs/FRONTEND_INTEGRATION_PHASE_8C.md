# Phase 8C — local full-stack authentication verification

**Week 2 acceptance — BLOCKED.** The browser-to-database workflow passed on both configured local origins. Independent backend checks still fail. These results cover an isolated development assembly only.

## Evidence and assembly

PASS — the working tree started clean on Nitesh. Four local references matched the requested revisions. Git archive exported them to a unique temporary directory outside the repository. No remote update or branch operation was needed.

| Component | Snapshot |
|---|---|
| Nitesh React | ffda492f33a98e752d733a1ca820240108ddd93f plus the new verification script |
| Godson Express | ce2a0a1b88fca2288932c51a479a66d59494611e |
| Siddharth services | 8555cfdcff13dfd4bb1335183101c0a87cd9f913 |
| Rojin database | c15d232961dab8ce20c70a2d7acd11d0ad890c47 |

Assembly followed Siddharth's MEMBER_2_HANDOFF and authentication integration notes. The starting backend was Godson's. The selected service source, tests, scripts, integration directory and package files came from Siddharth. Rojin's database was a sibling package. Nitesh's exported frontend ran separately. The Node version requirement came from the service manifest (26.x). Temporary Node 26.13.1 ran all four packages for integration. Host Node 24.11.1 ran the ordinary frontend checks. npm 11.6.2 installed dependencies with npm ci --prefer-offline --no-audit --no-fund in the temporary copies. PASS — no forced resolution or lock changes. Express 5.3.0, Mongoose 9.13.4, argon2 0.45.3, jsonwebtoken 9.0.3, React 18.3.1, Vite 5.4.21 and Playwright 1.66.0.

### File selection and conflicts

Paths below are backend-relative. G and S denote Godson and Siddharth.

| Path | Contributors and difference | Choice and outstanding issue |
|---|---|---|
| package.json, package-lock.json | G and S share runtime dependencies. Scripts and engine metadata differ | S pair keeps Node 26 and service startup. Team still needs one canonical manifest |
| .env.example | G and S document different settings | Retained G example, supplied both sets in process memory. No private files |
| src/config/runtime.js | G and S differ in export placement | S runtime loader imports G src/config/env.js. No duplicate dotenv setup |
| src/modules/auth/access.js | S adds complete JWT verification result checks | S service source unchanged |
| src/modules/auth/auth.service.js, errors.js, password.js | G snapshot and S differ in service validation, failure handling and password implementation | S matching service set. No custom JWT, password or error logic |
| src/utils/service-error.js | Different error implementation details | S shared brand for service failures. Broken tenant mapping remains disputed |
| src/app.js, server.js, middleware/, routes/, utils/origin-policy.js | G HTTP layer and lifecycle | Retained G routes, validation, cookies and middleware. Do not start server.js separately |
| src/start.js, database-bindings.js, tenant-integration.js, tenant-handlers.js | S composition adds runtime services and database factories | S start with development option injects hooks into G lifecycle. Registration left disabled |
| src/modules/tenant and src/integration/tenant-registry.adapter.js | Shared services and G HTTP adapter | Retained source paths. Interface test disagrees on malformed registry records |
| ../database/src and tests | G snapshot and Rojin package have different shutdown expectations | Rojin package selected. Failed-close retry conflicts with older assertion |

Temporary wiring only used a loopback listener default for tests calling listen without a host, a disposable startup and seed harness, and randomized database-name prefixes in the two database integration test files. These files were outside the working tree. No HTTP responses, server authentication rules or application business logic were replaced. The exported frontend used the new runner. No login Origin was inserted. An early runner with Vite env-file loading disabled also omitted the process flags. Explicit Vite definitions corrected that temporary runner issue. No frontend application defect was reproduced.

## Database and backend results

Docker engine availability — BLOCKED. The desktop Linux engine pipe was absent. Recovery — PASS. Downloaded official MongoDB Windows 8.0.12, verified its published SHA-256, extracted mongod alone and launched a dedicated fresh data directory on loopback port 27018. Verified the task-owned executable and readiness before database runs. Each browser run used a fresh random master and tenant namespace. No shared database or existing service was used.

| Verification | Status | Observed |
|---|---|---|
| Rojin database node --test | PASS | 194/194, zero skipped. Suite includes live MongoDB and unit tests. Only fixed integration database names were randomized |
| integration/assignment-contract.js | PASS | 1/1 on real MongoDB, duplicate private database assignment rejected |
| integration/auth-repositories.js | PASS | 2/2 real repositories and schemas with simulated driver operations |
| integration/team-contracts.js | FAIL | 8/9, simulated provider and team interfaces. Broken record returned TENANT_REPOSITORY_FAILURE 503 instead of INVALID_TENANT_RECORD 500 |
| tests/auth.routes.test.js | PASS | 77/77 isolated Express route tests |
| Godson alone, NODE_ENV=test | FAIL | 541/545 with its own sibling database dependencies installed. Four development-mode error expectations failed |
| Godson alone, development | PASS | 545/545. Earlier missing sibling mongoose dependency resolved by installing Godson's database lock in its snapshot |
| Combined backend, test | FAIL | 786/791. Same four expectations plus closeAll promise identity after failure |
| Combined backend, development | FAIL | 790/791. tests/tenant-connection-manager.test.js line 396 expects the previous rejected promise. The current manager permits a retry |
| integration/auth-live.js | FAIL | 5 passed, 5 failed including parent. Real MongoDB and Express. Four HTTP subtests depend on login calls lacking Origin. First expected 401 and received 403. Subsequent cookie assertions see zero cookies |
| Service isolation and rotation within auth-live | PASS | Registry and bearer tenant binding, role changes, single rotation winner, missing and expired sessions passed independently of the failed HTTP group |

Counts overlap. The combined results are not totals to add to the individual suites. The live harness was run unchanged with neither registration option. No successful browser check erases those failures.

## Browser-to-database evidence

Each run used React, the actual Vite dev proxy, Express, service composition and MongoDB. Playwright restricted requests to the test hosts. No successful responses were intercepted or generated. Vite mapped the browser hostname to the canonical tenant Host while preserving the browser-generated Origin.

| Verification | Status | Evidence |
|---|---|---|
| Tenant resolution | PASS | Both GET tenant responses returned 200, the matching slug and active status. Cold refresh without a cookie returned 401 |
| Login | PASS | Both POST login calls returned 200 and the protected account view appeared |
| Cookie | PASS | Host-specific HttpOnly, SameSite=Lax, path /api/v1/auth. Browser cookie changed on refresh. No credential included in logs |
| Current user | PASS | GET me returned 200 with only id, email and role. Acme displayed member, Globex editor. Neither showed a roles link |
| Restore | PASS | One refresh per reload, replacement access credential, current profile and restored account view |
| Expiration | PASS | Acme renewed at the real one-minute deadline. Globex held browser time fixed for 62 seconds while server time advanced. GET me 401, POST refresh 200, GET me 200 exactly once |
| Coordination | PASS | Advanced the page clock, then fired focus, pageshow and visibility events together. Each run produced one real refresh followed by one successful profile check |
| Tenant switching | PASS | Switching in either direction yielded the other login view without the previous user. Returning restored the original account. Only the selected tenant had a session in its run |
| Single configuration across sibling localhost hosts | FAIL | Sibling tenant lookup succeeded but POST refresh returned 403 in both directions. Positive runs used separate approved CLIENT_URL values, isolated master databases and separate browser contexts |
| Logout | PASS | Both empty-body bearer POSTs returned 200 with loggedOut true. Each database harness observed one session in the selected workspace and one revokedAt date, zero sessions in the sibling. Cookies disappeared, protected content closed and reload stayed anonymous without refresh |
| Rejections | PASS | Suspended workspace returned 403 with unavailable UI. Suspended membership returned login 401 with safe feedback and no cookie |
| Production HTTPS, Secure, deployed CORS, multi-tab races | NOT TESTED | Local HTTP development only |

Godson's AUTH_CONTRACT describes exact CLIENT_URL matching. Actual routes also supply ROOT_DOMAIN and a development flag to src/utils/origin-policy.js. Its hostname suffix check accepts the root and matching descendants, while its development exception covers bare localhost and loopback IP. A sibling *.localhost is outside tenantos.local. Exact configured *.localhost succeeded. This is a policy and documentation discrepancy. No Origin override or control bypass was used.

## Independent frontend gate

| Command in frontend | Status | Result |
|---|---|---|
| npm test | PASS | 279/279 in 19 files |
| npm run build | PASS | Regular production build before and after screenshot capture |
| npm run ui:screenshots | PASS | 49 images across 25 views and seven responsive sizes. Contact sheet reviewed |
| node scripts/check-gallery.mjs | PASS | Offline assets, manifest, filters and lightbox |
| node scripts/check-workflows.mjs | PASS | Demo launcher, invalid workspace, Acme and Globex workflows |
| node scripts/check-auth-contract.mjs | PASS | Intercepted HTTP fixture |
| node scripts/check-cookie-session.mjs | PASS | Chromium with synthetic loopback cookie server |
| node scripts/check-live-boundary.mjs | PASS | Default production sign-in disabled |
| node scripts/check-integrated-auth.mjs | PASS | Two real runs described above. Missing configuration returned BLOCKED, exit 2 as designed |
| git diff --check | PASS | No whitespace errors |

## Reproduction

1. Export the four exact objects using git archive to separate folders. Compare overlaps above. Copy G backend, overlay S src, tests, integration, scripts and package files, and place Rojin database beside backend. Use the exported frontend plus scripts/check-integrated-auth.mjs. Install locked packages separately. Use Node 26.x with Chromium available to Playwright.
2. Start a **new** local MongoDB 8 instance with an empty task-specific data directory bound only to 127.0.0.1 on 27018. Stop if occupied. Verify ownership before setting TENANTOS_TEST_MONGODB_URI to that dedicated endpoint. Randomize the database-name prefixes in the isolated database integration tests. Run node --test in database. Run the integration files listed above using node from backend. For combined node --test compare NODE_ENV=test and development using CLIENT_URL set to http://tenantos.local:5173. Restrict any default test listeners to loopback.
3. Follow the setup in integration/auth-live.js for a separate browser harness. Generate fresh independent 32-byte base64url values in memory for AUTH_JWT_SECRET and AUTH_REFRESH_TOKEN_PEPPER. Use a random MONGO_DB_NAME prefix, the dedicated MONGO_URI, NODE_ENV=development, ROOT_DOMAIN=tenantos.local, AUTH_ACCESS_TOKEN_TTL=1m and RATE_LIMIT_AUTH_MAX=100. Bind Express only to loopback. Set PORT=5197 and CLIENT_URL=http://acme.localhost:3197. Call src/start.js start({development:true}) without a registration policy and await lifecycle initialization.
4. Via the master Tenant model create active acme and globex and suspended paused with unique _internal.database names. Use the password service and identity repository for synthetic example.test accounts. Use the runtime container's resolveTenantDatabase and createMembershipRepository for member in Acme and editor in Globex. For the negative case use another synthetic identity with the same generated test password and set its Membership status to suspended in each isolated tenant. Do not enable public registration.
5. Supply TENANTOS_EMAIL and TENANTOS_PASSWORD through the child environment, optionally TENANTOS_INACTIVE_EMAIL. Keep these outside shell history and files. Run the following in frontend. The runner starts its own Vite instance, explicitly sets VITE_USE_MOCKS=false, VITE_ENABLE_DEMO_TOOLS=false, VITE_ENABLE_LIVE_AUTH=true, VITE_APP_BASE_DOMAIN=tenantos.local and VITE_API_BASE_URL=/api/v1. It derives VITE_DEV_API_TARGET only from the loopback backend port. The caller must verify the local backend uses a disposable database.

~~~powershell
$env:TENANTOS_LOCAL_TEST = 'disposable'
$env:TENANTOS_TENANT = 'acme'
$env:TENANTOS_PORT = '3197'
$env:TENANTOS_BACKEND_PORT = '5197'
node scripts/check-integrated-auth.mjs
~~~

6. Repeat with a fresh namespace, Globex, ports 3198 and 5198, CLIENT_URL=http://globex.localhost:3198 and TENANTOS_SLEEP_TEST=1 for the expired-server test. Exit 0 means PASS, 1 FAIL and 2 BLOCKED. Inspect Session counts and revokedAt using the harness before awaiting lifecycle shutdown. Stop only the dedicated MongoDB and remove only the unique temporary directory.

## Week 2 ownership

- **Godson — FAIL.** Align browser Origin policy and docs, confirm approved multi-tenant development routing, and make the four development error expectations deterministic across environments.
- **Siddharth — FAIL.** Align the existing HTTP login harness with the required Origin contract. Agree with Godson and Rojin on the broken-record 500 versus 503 mapping. Preserve the passing live service isolation checks.
- **Rojin — PASS for the database suite.** Resolve failed-close retry semantics jointly with Godson, whose older test expects identical promises. No standalone database defect established.
- **Nitesh — PASS for tested workflows.** Added the verification runner. No product change or regression fix was required. Repeat after team contract alignment. Production deployment remains unverified.

Cleanup — PASS. Browser, Vite and application lifecycles closed. Verified the dedicated database server PID before shutdown, observed exit 0 and verified removal of the unique temporary tree including data, binaries, dependencies and snapshots. No original teammate code or Git refs were changed.
