# RBAC runtime integration and verification

**Siddharth's production hooks now require RBAC storage. The current Rojin package cannot satisfy that requirement.** The default combined production startup cannot become ready yet. The test providers are confined to test and integration files.

## A. Initial state

The clean Siddharth branch matched origin/Siddharth at e5820ee9e2e563a279841b1f5788e6d07d2ef798. Local origin/Godson was b871f0c08a78924d7d754b7cd48b3d1cd76a3c6d. Local origin/Rojin was 3baf52cc06a9c18243c6c34151fa9970dc6cf053. No network refresh was performed. The installed Node 26.13.1 and npm 11.20.0 ran the existing dependencies, including Mongoose 9.13.4, Express 5.3.0, Argon2 0.45.3 and jsonwebtoken 9.0.3.

Policy, permission evaluation, role management and a tenant repository adapter already existed. The middleware test published a service object directly. The normal startup had no RBAC services.

## B. Architecture findings

The database package supplies a master provider and a tenant model registry. The shared tenant provider resolves models on each tenant connection. Rojin's package exports only Membership and Session in authModelDefinitions, lacks three RBAC repository factories and has no RBAC methods on the existing membership repository. Section 16 of its RBAC_DATABASE_DESIGN.md describes the approved design.

Previously createDatabaseHooks built authentication storage and called buildContainer without RBAC. In src/services.js the existing createServices factory only creates the two services when given rbacRepositoryProvider. The frozen wrapper also omitted both results. Godson's requirePermission requires appRuntime.getTenantContainer().permissionService. Its separate standalone server builder uses a different auth registry and publishes only tenant and optional authentication services.

## C. Implementation

All code paths below are relative to backend.

| File | Change and reason |
|---|---|
| src/start.js | Passes a trusted optional rbacRepositoryProvider from server startup into the existing lifecycle hooks. The CLI uses package factories by default. |
| src/tenant-integration.js | Accepts that provider as the sixth hook argument. Composes the existing services and publishes both on the frozen container. Keeps repositories private, rejects new resolutions on drain and preserves typed configuration errors. |
| src/modules/auth/storage-adapter.js | Extracts resolveTenantAssignment so injected RBAC providers reuse the same active registry lookup, ID match and database name restrictions as authentication. |
| src/modules/rbac/repositories.js | Adds runtimeRbacProvider to check factories, model definitions and trusted lookup dependencies before readiness. Reuses createRbacRepositoryProvider for the package path. |
| tests/fixtures/rbac-runtime.js and tests/rbac-runtime.test.js | Exercise both composition paths, tenant isolation, stale principals, invalid storage, shutdown and startup policy with two controlled tenants. |
| integration/rbac-middleware.js | Retains the authenticated service test and adds an actual hook-built container test with Godson's middleware. |
| tests/auth-storage.test.js and integration/team-contracts.js | Production-mode fixtures unrelated to RBAC explicitly supply assert.fail so unexpected RBAC access fails. The startup contract checks the entire expanded container key set. These fixtures do not verify RBAC persistence. |
| docs at repository root | NODE_RUNTIME.md and RBAC_SERVICE_CONTRACT.md state readiness policy. RBAC_CROSS_BRANCH_HANDOFFS.md records dependency and HTTP contracts. |

Production requires auth and RBAC. Development and tests may omit RBAC entirely. Detectable partial configuration fails closed. An injected provider must be callable. Its result and the package's tenant-specific methods and projections are verified on use, since startup cannot inspect all tenant databases. No new environment variable, pool, seed, permission grant or HTTP endpoint was added.

The process container is a trusted server API. Its services cannot authenticate a bare tenant ID. The HTTP boundary must derive scope from the verified host and matching authenticated principal. The runtime resolves that ID against the active master assignment on each operation. Neither service accepts a caller-selected database, model or connection. The tests check a mismatched authenticated tenant before any model access. Controllers must never forward an unfiltered request body as service arguments.

## D. Tests

Commands ran from backend. The first three rows use the Siddharth checkout. The remainder use a private assembly following the [ledger](INTEGRATION_TEST_LEDGER.md), with Godson backend, Rojin database and Siddharth's current backend source, tests, scripts, integration and manifests overlaid. Existing installed dependencies were copied into the temporary packages. The combined commands used CLIENT_URL=http://tenantos.local:5173 for each process. Results overlap. No cases were skipped or cancelled in the completed suites.

| Command | Passed | Failed |
|---|---:|---:|
| node --test --test-isolation=none tests/rbac*.test.js | 29 | 0 |
| node --test --test-isolation=none tests/auth*.test.js | 59 | 0 |
| node --test --test-isolation=none tests/*.test.js | 319 | 0 |
| node integration/rbac-middleware.js | 2 | 0 |
| node integration/team-contracts.js | 11 | 0 |
| node integration/auth-repositories.js | 2 | 0 |
| npm test | 1,007 | 15 |

The full command exited 1. All 15 failing names match the preceding 1,001/15 run. Six new runtime cases passed. Fourteen failures are in tests/tenant-frontend-origin.test.js and one is the five-field authentication middleware fixture in tests/auth-runtime.integration.test.js. No teammate assertions were changed.

A separate offline check used the actual Rojin exports, a disconnected Mongoose master connection and production configuration with no injected provider. hooks.buildContainer threw RBAC_CONFIGURATION_ERROR as expected. No dedicated TENANTOS_TEST_MONGODB_URI was configured. No live MongoDB, index, seed, transaction or mounted role API verification was performed. The existing production auth-live script also needs working production composition before it can run.

## E. Rojin handoff

The [repository interface and required tests](RBAC_CROSS_BRANCH_HANDOFFS.md#rojin--repository-and-seeding-requirements) specify all four factories, method arguments, projections and indexes. The [service contract](RBAC_SERVICE_CONTRACT.md) defines the permission matrix, version rules and error mapping. Supply tenant-local Role, Permission and RolePermission, extend Membership without altering auth receipts, and verify assignments versus deletion, concurrent revisions, rollback, isolation, owner protection and repeat seeding on transaction-capable MongoDB.

## F. Godson handoff

Follow the [runtime and route handoff](RBAC_CROSS_BRANCH_HANDOFFS.md#godson--runtime-and-routes). Canonical startup supplies permissionService.evaluate({ principal, resource, action }) and roleService. Only the verified userId, tenantId and role enter principal. Check the boolean allowed result and deny on errors. Route authorization must precede management operations. Use canonical hooks or update the alternate authenticated builder. The registry-only builder has no authority to serve protected requests.

## G. Remaining merge blockers

1. The database implementation, isolation tests and compatible Member seed are outstanding. Production readiness is blocked until persistence is available.
2. Godson must integrate the alternate startup path or retire it for protected traffic, mount protected endpoints, settle delegation restrictions and verify HTTP access through startup against live tenant databases.
3. Resolve the existing 15 failures and rerun the combined and live suites. Earlier live concerns around Origin, preflight, logout-all and provisioning upgrades remain outside this change.
