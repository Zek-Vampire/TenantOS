# Frontend origin and RBAC integration review

## 1. Initial repository state

Siddharth started clean. HEAD and origin/Siddharth were 99b82bfe9f4ffe55267e25686038ab4a248db52f. Local origin/Rojin was 585cfa21d4bcca6f3475adb6c690c8c165f442e4 and origin/Godson was b871f0c08a78924d7d754b7cd48b3d1cd76a3c6d. No remote refresh. The changes below are confined to Siddharth's backend and documentation.

## 2. Frontend-origin removal

Previously the service and adapter required a string receipt. In backend/src/modules/tenant/tenant.service.js and backend/src/tenant-integration.js, a plain input must now own frontendOrigin. Missing, undefined, blank, inherited, accessor, malformed and extra targeting fields fail closed. A valid string uses the injected database normalizer and existing production HTTPS or explicit development loopback policy. The adapter checks that the response matches the requested change.

Only public null translates to an own frontendOrigin property set to JavaScript undefined in the repository call. No URL normalization runs on removal. The verified ID resolves to a private master slug when needed. Both operations check the active slug-to-ID binding before calling the same repository. Its atomic filter matches the ID, active status and exact assignment from its own lookup. A concurrent change after that lookup prevents the write. The filter does not compare against an earlier client snapshot.

A null repository result means no match (404). Invalid receipts, unexpected origins, wrong IDs, mismatched slugs and inactive records cannot yield success. Only slug, name, status and the confirmed normalized string or explicit null leave the mutation boundary. Ordinary public reads may omit an absent origin.

## 3. Frontend-origin verification

The new backend/tests/frontend-origin.test.js covers explicit translation, validation, lifecycle checks, private fields, trusted resolution, normalized values and malformed receipts. tenant-browser.test.js and tenant.service.test.js now return full post-write fixture projections. The original assertions remain. The live HTTP test in integration/auth-live.js now supplies the current Origin, exercises omission and checks null as success under the approved contract.

The two new scripts integration/frontend-origin.js and integration/frontend-origin-live.js cover the real M4 repository with simulated queries and real MongoDB respectively. The live test used test-mode database hooks and interleaved real suspension and reassignment writes immediately before executing the original conditional query. Both races left the origin unchanged. Normal removal physically removed the BSON field, denied the previous browser origin and left the second tenant unchanged. This test does not mount Express. Commands and totals are in section 7.

## 4. RBAC runtime audit

src/start.js passes the trusted optional provider to createDatabaseHooks in src/tenant-integration.js. runtimeRbacProvider checks static capabilities before buildContainer publishes the frozen services from src/services.js. Without injection the package path uses trusted master lookup, tenant models and four repository factories. Injected providers also require an active master assignment. The provider stays private. Production rejects missing dependencies. Development and test can omit RBAC entirely. Repository methods and receipts are checked on use.

Previously a shutdown could begin during an awaited registry or membership read and a later call could still reach storage. src/modules/rbac/repositories.js now checks drain state after registry lookup for injected providers and before bound operations on both paths. tests/rbac-runtime.test.js interleaves shutdown without timers. Already executing database operations are not cancelled.

The 20 permission keys, five protected system roles and grant matrix are unchanged. Evaluation checks local membership, role activity, grants and permission records, then rechecks revision and membership. Management uses the existing revision and expected-role guards. The services are trusted server APIs. Godson must bind the authenticated tenant to the verified Host before invoking them. The two middleware tests cover stale role, denial, tenant mismatch, storage error and missing service with controlled persistence. Neither proves MongoDB RBAC support.

## 5. Rojin database handoff

The [persistence handoff](RBAC_CROSS_BRANCH_HANDOFFS.md) lists the precise factory inputs, operations, projections, errors, indexes, transaction fencing, seed and live test requirements. At 585cfa2 the only changes since 3baf52c were the tenant repository and its tests. The package still registers Membership and Session. There are no Role, Permission or RolePermission models or factories, no three RBAC membership methods, no combined RBAC registry or provider and no approved seed implementation. The database design is documented. Its RBAC behavior is unverified.

## 6. Godson HTTP handoff

The [PATCH contract and regression cases](NODE_SERVICE_CONTRACTS.md) cover the schema and HTTP envelope. In src/validators/validation.js null is currently discarded. Make frontendOrigin required and nullable specifically in src/routes/tenant.routes.js and preserve it in validated output. The adapter must receive the verified ID and explicit value. A successful removal returns HTTP 200 with data.tenant.frontendOrigin equal to null. Keep exact Owner/Admin, Host, token, current Origin and tenant matching checks.

The [middleware handoff](RBAC_CROSS_BRANCH_HANDOFFS.md) covers permissionService.evaluate({ principal, resource, action }), roleService, errors and the alternate application builder. The Express registry wrapper retains frontendOrigin on read but lacks the verified slug resolver and full write forwarding. It also needs the combined RBAC registry and service publication or delegation to the canonical startup. No role or permission API is mounted.

## 7. Complete results

Node 26.13.1 from backend/.nvmrc and npm 11.20.0 used the installed dependencies. The private assembly followed the [ledger](INTEGRATION_TEST_LEDGER.md) with Godson backend, Rojin database, and Siddharth's working backend source, tests, scripts, integration and package files overlaid. Each package used its own copy of existing dependencies. Counts overlap. All rows had zero skipped and zero cancelled.

| Directory | Command | Pass | Fail |
|---|---|---:|---:|
| Local backend | node --test --test-isolation=none tests/frontend-origin.test.js tests/tenant*.test.js | 110 | 0 |
| Local backend | node --test --test-isolation=none tests/rbac*.test.js | 30 | 0 |
| Local backend | node --test --test-isolation=none tests/auth*.test.js | 59 | 0 |
| Local backend | node --test --test-isolation=none tests/*.test.js | 326 | 0 |
| Combined backend | node integration/frontend-origin.js | 2 | 0 |
| Combined backend | CLIENT_URL=http://tenantos.local:5173 node integration/rbac-middleware.js | 2 | 0 |
| Combined backend | CLIENT_URL=http://tenantos.local:5173 node integration/team-contracts.js | 11 | 0 |
| Combined backend | CLIENT_URL=http://tenantos.local:5173 node integration/auth-repositories.js | 2 | 0 |
| Combined backend | CLIENT_URL=http://tenantos.local:5173 npm test | 1,019 | 10 |
| Database | node --test tests/database/*.js | 517 | 0 |
| Database with MongoDB | npm test | 539 | 0 |
| Combined backend with MongoDB | node integration/frontend-origin-live.js | 1 | 0 |
| Combined backend with MongoDB | node integration/auth-live.js --frontend-origin | 0 | 1 |

The live checks used three disposable MongoDB 8.0 containers bound to loopback. TENANTOS_TEST_MONGODB_URI used port 27018. TENANTOS_TEST_MONGODB_RS_URI used 27019 with replicaSet=tenantos-rs and directConnection=true. TENANTOS_TEST_MONGODB_TTL_URI used 27020 with the TTL monitor initially disabled. All three used a one-second TTL monitor interval and were stopped after testing. The separate 69-case compatibility count from Rojin's commit lacks an identified command and was not independently reproduced as a distinct suite.

The production HTTP probe failed at **live hybrid authentication through canonical startup**. Startup reported RBAC_CONFIGURATION_ERROR and stayed unready before any HTTP assertion. This is separate from the 1,029 combined tests. No test provider was inserted into the live startup.

### Combined failures

The full npm test exited 1. All ten failure names occur in both prior runs (1,001/15 and 1,007/15). No new failures. Five previous malformed-origin cases now return 400 before slug resolution. They cover scheme, path, query, credentials and non-URL input.

| Exact name | Expected | Actual |
|---|---|---|
| existing authentication middleware works with the composed authService and keeps the five-field contract | no error | 401 |
| PATCH frontend-origin: owner returns updated public tenant data | 200 | 403 |
| PATCH frontend-origin: admin is allowed | 200 | 403 |
| PATCH frontend-origin: optional origin omitted clears the value | 200 | 400 |
| PATCH frontend-origin: empty string origin clears the value | 200 | 400 |
| PATCH frontend-origin: normalizes an origin with a trailing slash | 200 | 403 |
| PATCH frontend-origin: rejects port zero | 400 | 403 |
| PATCH frontend-origin: uses the verified tenant id, not a body-supplied id | 200 | 403 |
| PATCH frontend-origin: missing body clears origin | 200 | 400 |
| PATCH frontend-origin: empty body clears origin | 200 | 400 |

Godson's tests/auth-runtime.integration.test.js recomputes session expiry across reads. In tests/tenant-frontend-origin.test.js four clearing assertions conflict with the approved explicit-null contract. Five requests encounter a missing trusted slug resolver. The fake also references obsolete validators. Normalize the trailing slash out of the expected response. The HTTP port-zero example cannot isolate a port rule from the production HTTPS requirement. The canonical database model accepts HTTPS port zero. A general prohibition remains a separate policy decision.

## 8. Remaining merge blockers

- **Siddharth** — No outstanding service implementation failure found. Repeat the production HTTP and persistence checks after dependencies land.
- **Godson** — Preserve explicit null, align the alternate builder, update the affected fixtures and mount and test permission-protected routes.
- **Rojin** — Deliver and verify tenant-local RBAC persistence, including atomic revisions, assignment integrity, seeding and isolation.
- **Shared** — Confirm Member compatibility, delegation limits and a trusted recovery path after origin removal. Repeat the combined suite and production startup before release.

## 9. Verdict

**Ready for integration review, but external dependencies remain.** Real MongoDB origin updates and removals passed. Production readiness, HTTP removal and persistent RBAC remain blocked.
