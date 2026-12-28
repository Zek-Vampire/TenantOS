# Day 4 final verification

> Historical results for the Day 4 snapshots only. The [current services handoff](DAY_5_SERVICES.md) supersedes the public identity and config examples. The shared post-merge adapter run remains blocked.

Verified 15 December 2026 on Siddharth with the existing unstaged Day 4 work. The official database provider and both repositories ran in the combined environment. All four targeted integration tests passed. **Four assertions in Godson's broader compatibility suite still fail over one error contract.** The standalone checkout lacks the sibling database package and Express server. No live MongoDB deployment was tested.

## Versions and scope

A read-only `git ls-remote --heads origin` returned these exact heads. They matched the available local objects. No fetch or branch change was needed.

| Branch | Commit used |
|---|---|
| Siddharth | `47e513a684e93ef6c74e749b9b1f552383be2e50` plus working tree |
| Rojin | `8cdf7ce33bb04807da1ca7a4ed64586c04f8fd71` |
| Godson | `a1f0e5b25fa46415712061c8ae18ae0a3c0c3d59` |
| Nitesh | `e0fbcd96081ff448c531b59ad34daffe6140c3b5` (contract inspection) |
| main | `65ccd6f3245dfcf25d7549b407cea82b73698b34` (comparison only) |

The previous database snapshot at `55a3ea8` was superseded. Commit `f1ec776` added the master provider and branding repository. Commit `8cdf7ce` exposed them through `database/src/index.js`. The provider, repositories and their tests below are from that newer head.

| Component | Status | Evidence |
|---|---|---|
| Tenant repository | Complete | Official findBySlug ran with Mongoose queries and simulated collection reads. |
| Branding repository | Complete | Official findByTenantId returned the five projected fields and null on absence. The temporary query was removed. |
| Package public exports | Complete | All 11 source exports verified. The package manifest still lacks a root main or exports mapping. |
| Node.js service composition | Complete | One master provider per tested app and a single createServices call per container, reused across requests. |
| Express integration | Partial | Actual loopback requests succeeded in the combined environment. Express is absent on Siddharth alone. |
| Tenant database resolution | Partial | Two model maps were bound to their expected simulated connections. Only a test route consumed the resolver. |
| Public tenant configuration | Partial | Custom and default branding passed HTTP checks. Client path agreement is pending. |
| Runtime compatibility | Partial | Both locked installs and production settings passed. Shared manifest and environment loading remain separate. |
| Error contract compatibility | Partial | 186 of 190 Express tests passed with Member 2's modules. Four assertions target one property. |
| Tenant isolation | Partial | Selection, concurrent reuse and assignment mismatch were tested. Uniqueness and live isolation are unverified. |
| Graceful shutdown | Partial | Three simulated connections closed after HTTP drain. Actual process signals and driver teardown remain unverified. |

Complete means the specific interface was exercised successfully within the stated test boundary.

## Verified wiring

```text
Express createServerLifecycle
  → database/src/index.js → connectMasterDatabase → getMasterConnection
  → createMasterDatabaseProvider({ masterConnection })
      ├─ tenantRepository.findBySlug(slug) → ObjectId guard
      └─ tenantBrandingRepository.findByTenantId(tenantId)
  → createServices({ tenantRepository, brandingRepository })
  → appRuntime.getTenantContainer() → guarded Express handlers
```

- `backend/src/database-bindings.js` now imports only the public source index. Its exports are `connectMasterDatabase`, `getMasterConnection`, `closeMasterDatabase`, `createMasterDatabaseProvider`, `createTenantConnectionManager`, `createTenantDatabaseProvider`, `createTenantModel`, `createTenantBrandingModel`, `createTenantModelRegistry`, `createTenantRepository` and `createTenantBrandingRepository`. Use the explicit source entry until the package root resolves.
- `backend/src/tenant-integration.js` consumes the provider's `{ Tenant, TenantBranding, tenantRepository, tenantBrandingRepository }`. Both models are master-bound. The tenant repository selects the private assignment and returns null or a record with string id, slug, name, status and optional _internal.database. Its String(_id) conversion can produce a nonempty invalid ID. The existing boundary therefore checks for a 24-character Mongo ObjectId string before trusting it. No second tenant query is issued.
- The official branding repository validates and trims a string ID, returns null for no row and otherwise returns `{ tenantId, branding }` containing displayName, primaryColor, secondaryColor, logoUrl and supportEmail. It is passed directly as `brandingRepository`. No local branding repository or model query remains. The service enforces matching ownership and validates branding. Only null selects defaults.
- `backend/src/services.js` builds one tenant service, one branding service and one public configuration service. Business services never import database models or Express. The CommonJS import graph loads without a cycle in the exercised paths. The injected lifecycle bypasses Godson's default container. His server still imports its defaults, so the combined test needs his package dependencies.
- Godson's `routes/index.js` applies `tenantResolution` after health routes. It sets frozen `req.tenantContext = { slug, hostname }` or null. The tenant router applies `requireTenant`. This stage creates none of `req.tenant`, `req.tenantDb` or `req.user`.
- `src/start.js` attaches `GET /api/v1/tenant/config` to that guarded router. `src/tenant-handlers.js` asks the shared config service for the hostname slug. A single active lookup drives the master branding read. Only `{ success: true, data: { slug, name, branding } }` is returned. No tenant pool is opened. Existing `/tenant` returns id, slug, name and status. Existing `/tenant/context` returns the hostname-derived context. Neither was changed.
- For resource routes, mount `resolveTenantDatabase` after those guards. It calls `getActiveTenant`, checks the private database name and rejects missing, malformed, master and system assignments. `getTenantModels(record)` uses the connection manager and registry. Only downstream handlers receive non-enumerable `req.tenant` (frozen id, slug, name, status) and `req.tenantDb` (model map). No authentication or req.user is supplied. Headers, query and body cannot replace the verified assignment. The hostname alone does not authorize a user.
- Express 5 forwards rejections to Godson's error middleware. The production path checks instance and brand, uses public messages and omits stacks. Never log raw causes, diagnostics, database metadata or request bodies.
- The listener starts independently of master initialization. The runtime becomes ready only after successful container creation. Failure leaves readiness false until restart. Member 2's bootstrap installs SIGINT/SIGTERM handlers because importing Godson's server does not run its CLI. His lifecycle drains HTTP with a 10-second timeout, then the shared cleanup promise attempts both provider.closeAll() and closeMasterDatabase() even if one fails. Individual eviction is available through closeTenant(id).

## Runtime and packages

Node 26.13.1, npm 11.20.0, Express 5.3.0 and Mongoose 9.13.4 were used. All backend packages are CommonJS. Only Siddharth pins Node 26.x. His package has no dependencies, starts src/start.js and watches tests in development. Godson starts src/server.js, uses nodemon and declares Express, cors, dotenv, express-rate-limit, helmet, morgan and mongoose. Rojin owns a separate Mongoose package with a minimatch override. All use node --test. Both team lockfiles installed independently. No dependencies or lockfiles were added to this branch.

| Variable | Shared loader and startup |
|---|---|
| NODE_ENV | Defaults to development. Test is supported. npm start requires production. |
| PORT | Decimal 1–65535. Defaults to 5000 outside production. Required for production. |
| CLIENT_URL | Defaults to http://tenantos.local:5173 outside production. Production requires an explicit HTTPS origin. |
| MONGO_URI | MongoDB or SRV URI shared by master and tenant manager. |
| MONGO_DB_NAME | Master name of 1–64 ASCII letters, digits, underscores or hyphens. Tenant names use the same syntax. |
| ROOT_DOMAIN, RESERVED_SUBDOMAINS | Remain under Member 1's hostname policy. Set deployment values explicitly. |

Both Mongo settings are mandatory in production and optional together otherwise. Neither is enumerable on the full config. Never print the config. Godson's env.js loads dotenv, requires CLIENT_URL, defaults PORT and accepts an absent Mongo pair. Member 2's loader reads process.env before server import. Supply production variables in the environment. Both URL checks can reject some multi-host seed lists. Validate deployment topology before rollout.

## Test evidence

Separate runs overlap. File counts from npm test and individual cases are different views of the same suites. Every row had zero skipped, cancelled and todo. No test-runner or install warnings were emitted.

| Directory and command | Count | Passed | Failed |
|---|---:|---:|---:|
| Siddharth backend, `npm test` | 7 files | 7 | 0 |
| Siddharth backend, `node --test --test-isolation=none` | 202 | 202 | 0 |
| Siddharth backend, `node tests/tenant-integration.test.js` | 14 | 14 | 0 |
| Rojin database, `npm test` | 8 files | 8 | 0 |
| Rojin database, `node --test --test-isolation=none` | 48 | 48 | 0 |
| Godson backend, `node --test` | 190 | 190 | 0 |
| Combined backend before correction, Godson tests, `node --test` | 190 | 186 | 4 |
| Combined backend after correction, `node --test integration/team-contracts.js` | 4 | 4 | 0 |
| Combined backend after correction, Godson tests, `node --test` | 190 | 186 | 4 |
| Combined backend, focused rerun below | 4 | 0 | 4 |

For reproduction use separate temporary directories outside the working tree. Materialize the listed Godson backend and Rojin database sources, tests, manifests and locks with read-only git show. In each run `npm ci --offline --ignore-scripts --no-audit --no-fund` with a populated npm cache. For the combined backend use a copy of Godson's backend beside the Rojin database. Add Siddharth's backend/src and backend/integration only to that copy, choosing Siddharth's versions at overlapping paths. Keep Godson's tests untouched. HTTP tests require loopback permission. The Express and combined commands above ran with the following environment. The combined test fixture sets production values inside its own process.

```bash
export NODE_ENV=test CLIENT_URL=http://tenantos.local:5173
node --test --test-name-pattern='F5: ServiceError serialization|F5: an internal message alone|repository query failure is reported|repository-thrown ServiceError with sensitive information' tests/error-contract.test.js tests/tenant.container.test.js tests/tenant.service.test.js
```

Configuration and syntax checks from Siddharth's backend passed in a fresh shell.

```bash
npm run check:config
NODE_ENV=production CLIENT_URL=https://client.example PORT=5000 MONGO_URI=mongodb://registry.example MONGO_DB_NAME=registry npm run check:config
find src tests integration -name '*.js' -print0 | xargs -0 -n1 node --check
```

1. **Unit and mock evidence.** Local fixtures check request overrides, malformed identity, inactive tenants, failure sanitization, once-only cleanup and cleanup failures. Database tests cover concurrent connection reuse, capacity, pending name mismatch and shutdown. Express tests cover routes, runtime and error forwarding.
2. **Simulated integration.** The combined tests use real HTTP on loopback, the official database index, master provider, Mongoose queries, registry, manager and model binding. Only driver connection operations and collection reads are simulated. They verify one master provider, custom/default branding, unknown and suspended responses, two distinct model connections, same-ID concurrent reuse, changed assignment rejection, startup failure readiness and three closes. The probe route and Example model exist only in the test.
3. **Schema checks.** A separate offline Mongoose probe accepted two tenant documents with different slugs and the same database. The only declared unique tenant index is slug. Branding validation rejected empty logoUrl and supportEmail. An initial validateSync probe emitted a Mongoose deprecation warning three times. Repeating with await document.validate() confirmed the results without warnings.
4. **Live MongoDB.** Zero tests. No live index inspection, independent databases, persistence, signal-driven driver shutdown or browser session was verified.

## Four failures, one error contract

Godson's isolated tests pass because his ServiceError calls super(internalMessage). Siddharth's tests require a public-safe message. These are genuine incompatible property contracts. No missing module, test environment issue or stale test was established. All four failures reproduced before and after the repository change.

| Godson test and assertion | Godson expected | Combined observed |
|---|---|---|
| `tests/error-contract.test.js:443` — F5: ServiceError serialization never includes internal text, cause or stack — safe.message | lookup failed for a missing record | Tenant not found |
| `tests/error-contract.test.js:454` — F5: an internal message alone never becomes the public message — error.message | internal only | Internal server error |
| `tests/tenant.container.test.js:246` — repository query failure is reported as TENANT_REPOSITORY_FAILURE — assert.rejects message property | Tenant repository lookup failed | Unable to look up tenant |
| `tests/tenant.service.test.js:458` — repository-thrown ServiceError with sensitive information is sanitized — err.message | Tenant repository lookup failed | Unable to look up tenant |

Member 2 restored the repository diagnostic in tenant.service.js. All three expected diagnostic strings are available on non-enumerable internalMessage. New local assertions verify the public message, diagnostic, cause and serialization separately. The first failing test already passes its JSON checks before the message assertion. The last stops before checking internalMessage. Existing tests were left intact. The shared brand, type check and safe fallbacks remain. Existing tenant lookup 4xx callers can still supply legacy public text through message for INVALID_TENANT_SLUG, TENANT_NOT_FOUND and TENANT_INACTIVE. Use only fixed client-safe text there.

## Decisions, defects and Day 5 handoff

**Counts** — Four failed assertions reflect one unresolved technical contract conflict. Three coordinated decisions are pending, including that conflict. The deployment blocker, defect findings and missing live evidence below are separate from those counts.

| Classification and owner | Files and current behavior | Required change |
|---|---|---|
| Decision 1, API contract, Godson and Siddharth | `backend/src/utils/service-error.js`, `modules/tenant/tenant.service.js` and the four assertions above disagree about message. | Agree on safe message, private internalMessage and explicit publicMessage. Once approved, Godson should check the diagnostic on internalMessage and independently assert safe message and JSON. Keep the brand check. |
| Decision 2, API contract, Godson and Nitesh | `backend/src/routes/tenant.routes.js` serves metadata at /tenant. `frontend/src/services/endpoints.js` maps config to /tenant and only lists tenant/context as live among tenant reads. `mock/mockHandlers.js` returns a richer mock. | Approve the additive /tenant/config response. Register it once in the owner router, remove the bootstrap registration at that point, and update the frontend mapping and live allowlist. Preserve existing route shapes. |
| Decision 3, ownership, Godson, Siddharth and Rojin | `backend/package.json`, lockfile, `src/server.js`, `src/start.js`, `config/env.js`, `config/runtime.js`, `modules/tenant/tenant.container.js` and duplicate database defaults have separate owners. | Adopt one backend manifest, retain HTTP dependencies, Node 26 and the injected lifecycle. Use a separate test-watch command. Load environment once, delegate shared settings to loadBackendConfig and retain hostname rules in Express. Retire duplicate master/model/repository defaults after switching imports. Preserve the direct slug guard in Rojin's repository. Regenerate the combined backend lock. |
| Branch integration blocker, team | Siddharth alone lacks `backend/src/server.js`, the HTTP dependencies and `database/src/index.js`. No production resource route or business model definition is installed here. | Assemble the approved sources in a coordinated integration checkout. Keep the database package separate, supply modelDefinitions and mount resolveTenantDatabase only on appropriate resource routes. Rojin can add main pointing at src/index.js to enable root resolution. |
| Code defect, Rojin | `database/src/models/tenant.model.js` lacks assignment uniqueness. The connection manager keys by ID and checks same-ID changes, so different IDs can still target one physical database. | Audit duplicates, validate canonical database names, exclude system/master names and enforce a unique partial index on assigned database strings during provisioning. Test two competing assignments. |
| Code defect, Rojin | `database/src/models/tenant-branding.model.js` requires nonempty logoUrl and supportEmail, whereas the service accepts empty strings. | Allow explicit empty optional strings and test a write/read round trip while retaining length and format validation. |
| Code defect, Godson | `backend/src/server.js` catches cleanup failures and returns success. `middleware/error.middleware.js` includes stacks in development. | Propagate a failed shutdown result and exit status. Keep stacks and diagnostics out of client responses in every mode and avoid printing raw request/config values. |
| Unverified behavior, team | MongoDB operations, deployed startup/shutdown and browser integration are simulated or absent. | Run two real databases with distinct records, verify reads and cross-tenant rejection, exercise startup outage and SIGTERM, then verify browser branding against the approved endpoint. |

Day 5 can begin with the official repository composition and simulated HTTP checks. Production rollout depends on the decisions and checks above. No authentication, billing or other Day 5 features were added.
