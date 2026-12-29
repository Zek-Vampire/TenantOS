# Phase 2 — Tenant Connection Ownership and Adapter Compatibility Report

**Scope:** Phase 2 only. Adapter compatibility with the actual TenantOS master/tenant providers, single connection ownership, explicit RBAC initialization, Date/BSON conversion, and focused verification. No merge, commit, push, branch operation, frontend change, RBAC route/actor authorization, or Phase 3 work was done.

**Status:** Implementation complete; ready for review. Pre-existing backend runtime failures remain untouched as required.

---

## 1. Actual provider and lifecycle interfaces inspected

### Master provider (`database/src/database/master-database-provider.js`)

- Factory: `createMasterDatabaseProvider({ masterConnection })`.
- Requires a valid Mongoose master connection with `model()` and `models`.
- Returns model/repository properties only: `Tenant`, `TenantBranding`, `Identity`, `ProvisioningOperation`, `ProvisioningIdempotency`, `tenantRepository`, `tenantBrandingRepository`, `identityRepository`, `provisioningOperationRepository`, `provisioningIdempotencyRepository`, and `createSecurityPersistence()`.
- **There is no `master.connection` property.** Phase 2 does not add one.

### Master connection and transaction runner

- `connectMasterDatabase({ uri, dbName })` / `getMasterConnection()` / `closeMasterDatabase()` in `database/src/database/master-connection.js`.
- `createMasterTransactionRunner({ masterConnection })` in `database/src/database/master-transaction.js` validates `readyState === 1`, `db`, and `getClient()`, verifies replica-set/sharded topology and logical sessions, then provides `{ client, masterDb, session }`.
- `database/src/repositories/rbac-storage.js` uses this runner for fenced writes and accepts `masterConnection` explicitly. The adapter now passes the explicit application connection; no fallback to a module singleton is relied on by the adapter.

### Tenant provider and connection manager

- `createTenantConnectionManager({ uri, ... })` owns cached connections, pending connection promises, capacity, drain state, individual/global close, close deduplication, and failed-closure tracking.
- `createTenantDatabaseProvider({ connectionManager, modelRegistry })` exposes:
  - `getTenantModels(tenant)` (active tenants)
  - `getProvisioningTenantModels(tenant)` (provisioning tenants)
  - `closeTenant(tenantId)`
  - `stopAcceptingNewConnections()`
  - `closeAll()`
- `getTenantModels` returns the registered models, including `Role`, `Permission`, `RolePermission`, and `Membership` when the application registry includes `authModelDefinitions`.
- Application composition wraps the raw provider with a draining check and closes it through `provider.closeAll()` in `closeTenantConnections()`.

### Backend composition and shutdown

- `backend/src/tenant-integration.js` builds the master provider, tenant model registry, tenant connection manager, tenant database provider, auth storage, and RBAC runtime provider.
- `backend/src/modules/auth/storage-adapter.js` provides `resolveTenantAssignment`, which requires an active master tenant assignment and validates its database name.
- `backend/src/server.js` shutdown order is: stop accepting new tenant connections → drain HTTP → close tenant connections → close master database.
- `backend/src/provision-worker.js` owns its manager and master connection and closes the manager before the master connection.

---

## 2. Connection ownership architecture

| Resource | Owner | Adapter behavior |
|---|---|---|
| Master Mongoose connection | Application master lifecycle | Receives `masterConnection` explicitly; validates active connection shape; passes it to `createRbacStorage`; never creates/closes it. |
| Master repositories | Application master provider | Uses `master.tenantRepository.findById` through `resolveTenantAssignment`; never reads `master.connection`. |
| Tenant connections/pools | Application `createTenantConnectionManager` via `createTenantDatabaseProvider` | Resolves models from the application provider; never calls `mongoose.createConnection`, never caches connections, and never closes shared connections. |
| Tenant models | Application tenant model registry/provider | Validates that `Role`, `Permission`, `RolePermission`, and `Membership` are returned; does not register or own models. |
| RBAC initialization cache | Adapter instance | Caches only explicit initialization promises/results by tenant ID; not a connection or model cache. Evicts failures. |
| Shutdown | Existing backend/provision-worker lifecycle | Adapter has no `closeAll`, no return-repository `close()`, and no connection shutdown responsibility. `closeTenantConnections()` closes application-owned tenant connections; `closeDatabase()` closes the master. |

Tenant isolation remains enforced by:
- active assignment verification on each provider resolution (`resolveTenantAssignment`);
- tenant-scoped storage input checks;
- txn write fence/binding verification in `rbac-storage`;
- canonical `tenantId` attached to returned rows and input mismatch rejection at the adapter boundary.

---

## 3. Files changed

### Phase 2 production files

- `backend/src/modules/rbac/rojin-storage-adapter.js` — new production adapter (moved from review path).
- `backend/src/tenant-integration.js` — production composition constructs the adapter with the real master provider, explicit `masterConnection`, application tenant provider, and `database.createRbacStorage`; existing pre-existing user changes preserved.
- `backend/src/provision-worker.js` — constructs the adapter, supplies explicit provisioning initialization to registration, and relies on existing manager/master cleanup.
- `database/src/repositories/rbac-storage.js` — added `allowProvisioning` (default `false`), `autoSeed` (default `true`), and made explicit `initialize()` idempotent/single-flight through the existing per-client seed cache with failure eviction.
- `database/src/database/registration.js` — added optional `initializeRbac` lifecycle callback and conditional `initialize_rbac` step between membership failure safety and `activate_tenant`.
- `database/tests/database/registration.saga.test.js` — tests for RBAC step ordering, activation prevention, and retry.

### Review/test files updated

- `review/rbac-adapter/rojin-storage-adapter.js` — now re-exports the production adapter so adapter tests exercise the real production file.
- `review/rbac-adapter/rojin-storage-adapter.test.js` — rewritten focused isolated tests (conversion, errors, explicit initialization, retry, isolation, provisioning path, no connection ownership).
- `review/rbac-adapter/rojin-real-mongodb.integration.test.js` — rewritten to use actual `database/src` providers and replica-set lifecycle; no extracted snapshot.
- `review/rbac-adapter/phase-2-connection-compatibility-report.md` — this report.

### Pre-existing modifications preserved

The following pre-existing working-tree changes were not reverted or altered by Phase 2:
- `backend/src/middleware/tenant-cors.middleware.js`
- `backend/src/modules/auth/auth.service.js`
- `backend/src/modules/rbac/repositories.js`
- `backend/src/modules/tenant/tenant.service.js`
- `backend/src/tenant-integration.js` (original origin-validation hunk preserved alongside Phase 2 additions)
- `backend/tests/auth.test.js`
- `backend/tests/frontend-origin.test.js`
- `backend/tests/tenant-frontend-origin.test.js`

Phase 1 database integration files remain in the working tree as before.

---

## 4. Adapter compatibility and conversion fixes

### Master/tenant compatibility

- Adapter dependencies now require:
  - `master` with `tenantRepository.findById`;
  - `masterName`;
  - explicit active `masterConnection` (`readyState === 1`, `db`, `getClient()`);
  - application `provider` with `getTenantModels`;
  - `createRbacStorage`.
- Removed dependency on `mongoose.createConnection`, `mongoUri`, model factories, and adapter-owned model/connection caches.
- `createRbacStorage` receives the explicit `masterConnection` and application models.
- Error mapping at the adapter boundary wraps `initialize`, `read`, and `write` calls. Known domain codes keep their statuses; tenant mismatch aliases map to `TENANT_SCOPE_VIOLATION` (403); `REPOSITORY_FAILURE` maps to `DATABASE_OPERATION_FAILED` (503); configuration errors map to 500; unknown errors map to safe `AUTHORIZATION_SERVICE_ERROR` without driver details or raw messages.

### Date and BSON conversion

`toStringId()` now:
- preserves `Date` instances and timestamps (`deletedAt`, `createdAt`, `updatedAt` remain `Date` objects);
- converts ObjectIds to lowercase hex strings and accepts ObjectId/string inputs for round trips;
- preserves `null` and `undefined`;
- traverses nested plain objects and arrays recursively;
- preserves Buffers, BSON scalar values (`_bsontype` values other than ObjectId), RegExp, Maps/Sets, and other non-plain objects instead of reducing them to `{}`.

Tests cover soft-deleted roles, deleted timestamps, revision fields, ObjectId/string round trips, nested documents/arrays, null/undefined, Buffers, and Decimal128.

---

## 5. Initialization lifecycle

1. **Explicit methods:**
   - `adapter.initialize({ tenantId })` verifies an active tenant assignment, obtains models from `provider.getTenantModels`, creates tenant storage with `autoSeed: false`, calls `storage.initialize`, and verifies the seed result (`roles`, `permissions`, `associations`).
   - `adapter.initializeForProvisioning({ tenantId })` requires a `provisioning` tenant, uses `provider.getProvisioningTenantModels`, calls storage with `allowProvisioning: true`, and does not activate the tenant.

2. **Idempotence and concurrency:**
   - Adapter initialization is cached per tenant; concurrent calls on the same adapter share one promise; repeated calls return the cached result without another seed call.
   - Failed initialization evicts the cache entry so a later retry can succeed.
   - `rbac-storage.initialize()` now uses the existing per-client `ensureSeed` promise cache, so concurrent initialize calls against the same master client share one seed operation and failures are evicted by `ensureSeed`.

3. **No seed on ordinary resolution/evaluation:**
   - Ordinary provider resolution no longer calls `storage.initialize()`.
   - Adapter repositories use `autoSeed: false`, so `read`/`write` never start seed transactions even if initialization was not run in the current process. Direct database repositories retain `autoSeed: true` for Phase 1 compatibility.

4. **Provisioning ordering:**
   - New-tenant registration using the provision worker now follows `create_membership → initialize_rbac → activate_tenant`.
   - Initialization failure fails the `initialize_rbac` step, keeps the tenant in `provisioning`, prevents activation, and is retryable.
   - Existing registrations without an `initializeRbac` callback retain the prior five-step sequence for backward compatibility with existing Phase 1 tests.

---

## 6. Test commands and results

Temporary real MongoDB replica set: MongoDB 9.0.9 at `127.0.0.1:27019`, replica set `tenantos-rs`, initialized and used for both real test commands, then stopped and its temporary data/log files removed. No real MongoDB test was skipped.

| Check | Command | Result |
|---|---|---|
| Adapter isolated tests | `node --test review/rbac-adapter/rojin-storage-adapter.test.js` | **13 pass, 0 fail** |
| Database unit tests | `cd database && node --test tests/database/*.test.js` | **541 pass, 0 fail** |
| Real replica-set adapter/provider integration | `TENANTOS_TEST_MONGODB_RS_URI='mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true' node --test review/rbac-adapter/rojin-real-mongodb.integration.test.js` | **7 pass, 0 fail** (parent + 6 lifecycle subtests) |
| Real replica-set RBAC persistence regression | `TENANTOS_TEST_MONGODB_RS_URI='mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true' node --test database/tests/integration/rbac-persistence.integration.test.js` | **1 pass, 0 fail** |
| Tenant connection lifecycle tests | `cd database && node --test tests/database/tenant-connection-manager.lifecycle.test.js tests/database/tenant-connection-manager.test.js tests/database/tenant-database-provider.test.js tests/database/master-connection.test.js` | **49 pass, 0 fail** |
| Shutdown lifecycle tests | `node --test backend/tests/server.lifecycle.test.js` | **56 pass, 0 fail** |
| Safe backend RBAC/service regressions | `node --test backend/tests/rbac-runtime.test.js backend/tests/rbac.test.js backend/tests/permission.middleware.test.js backend/tests/authorization.middleware.test.js backend/integration/rbac-middleware.js backend/tests/tenant-integration.test.js backend/tests/services.test.js` | **124 total, 122 pass, 2 fail** — both pre-existing `rbac-runtime.test.js` failures at lines 79 and 88 |
| Diff whitespace check | `git diff --check` | exit 0 |

The two backend failures are the pre-existing deferred-validation failures in `backend/src/modules/rbac/repositories.js` (`production refuses absent, incomplete or malformed RBAC dependencies` and `tenant-only test configuration omits both services and partial wiring fails closed`). They were not changed per Phase 2 restriction.

Real integration tests verified:
- master provider has no `.connection` property and explicit `masterConnection` works;
- ordinary read before initialization does not seed;
- concurrent initialization seeds once (5 roles, 20 permissions, 50 associations);
- repeated evaluation does not seed or add connections;
- role/grant/membership writes and Date/ObjectId round trips;
- soft-deleted role `deletedAt` is a `Date`, revision increments correctly;
- tenant isolation;
- provisioning initialization seeds before activation;
- drain/global close closes application tenant connections and master connection once, and no adapter connection remains.

---

## 7. Remaining provisioning and security blockers

These are outside the strict Phase 2 adapter lifecycle change or require separate approval:

1. **Existing active tenants and old in-flight operations:** Active tenants provisioned before this lifecycle need an explicit `adapter.initialize({ tenantId })` migration/operator path. There is no CLI/API yet for existing-tenant RBAC initialization. Old in-progress provisioning operations created with the five-step list may also need recovery migration to include `initialize_rbac`.
2. **Provisioning-state binding policy:** `createRbacStorage({ allowProvisioning: true })` allows initialization binding for `status: 'provisioning'`. This is required to seed before activation, but it changes the previous active-only binding policy and should receive explicit security/architecture approval before production rollout.
3. **Existing-tenant member registration:** Inviting/adding a member to an already-active tenant does not initialize RBAC for that tenant; existing-tenant provisioning should use an already-initialized tenant or invoke explicit initialization when that path is approved.
4. **Native Rojin repository path:** The production composition uses the adapter when `database.createRbacStorage` is available, but the non-injected native repository factory path in `backend/src/modules/rbac/repositories.js` was intentionally left unchanged to preserve the pre-existing deferred-validation diff and the two known failures. Its master-connection handling remains a follow-up decision.
5. **RBAC routes/actor authorization and full HTTP B12 tests:** Not part of Phase 2 and not implemented.
6. **Pre-existing backend runtime failures:** The two failures at `backend/tests/rbac-runtime.test.js:79` and `:88` remain unresolved and require separate approval.

---

## 8. Git state

- Branch remains `main`; no commit, merge, push, rebase, reset, or branch switch was performed.
- `git diff --check`: clean (exit 0).
- Phase 2 added `backend/src/modules/rbac/rojin-storage-adapter.js` and updated the files listed above.
- Existing user modifications and Phase 1 working-tree RBAC files remain in place.
- Temporary replica-set process/files created for Phase 2 tests were stopped/removed.
