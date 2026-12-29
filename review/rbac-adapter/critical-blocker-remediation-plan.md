# TenantOS RBAC Critical Blocker Remediation Plan

Date: 2026-12-28  
Source report: `review/rbac-adapter/application-integration-readiness.md`  
Mode: inspection and planning only. No application source was modified. No application integration was implemented.

## Baseline checked for this plan

- Branch: `main`
- HEAD: `deff7cd6c90ee746e5b802ed3cf9eea1b1368a27`
- Rojin commit: `8d0c85fe69bda1e985ea8f3cb2bfb7ea3fc7511c`
- Merge base of `main` and `8d0c85f`: `585cfa21d4bcca6f3475adb6c690c8c165f442e4`
- `8d0c85f` is **not** an ancestor of `main`. It exists only on `Rojin` / `origin/Rojin`.
- `git diff --name-status 585cfa2..main -- database/src` is empty. `main` has no changes under `database/src` since the merge base. The database-source part of `8d0c85f` should therefore apply cleanly, but the actual merge must still be tested in a controlled branch.
- Current `database/src/index.js` exports none of these RBAC functions:
  `createRoleModel`, `createPermissionModel`, `createRolePermissionModel`, `createRoleRepository`, `createPermissionRepository`, `createRolePermissionRepository`, `createRbacStorage`, `initializeTenantRbac`.
- Current `database.authModelDefinitions` contains only `Membership` and `Session`.
- Current working tree already has these pre-existing modifications:
  - `backend/src/middleware/tenant-cors.middleware.js`
  - `backend/src/modules/auth/auth.service.js`
  - `backend/src/modules/rbac/repositories.js`
  - `backend/src/modules/tenant/tenant.service.js`
  - `backend/src/tenant-integration.js`
  - `backend/tests/auth.test.js`
  - `backend/tests/frontend-origin.test.js`
  - `backend/tests/tenant-frontend-origin.test.js`
  - untracked `review/`
- Focused test command run:
  `cd backend && node --test tests/rbac.test.js tests/rbac-runtime.test.js tests/permission.middleware.test.js tests/authorization.middleware.test.js integration/rbac-middleware.js`
- Result observed: **94 total, 92 pass, 2 fail** in `backend/tests/rbac-runtime.test.js`.
- The two failing tests:
  1. `production refuses absent, incomplete or malformed RBAC dependencies`
  2. `tenant-only test configuration omits both services and partial wiring fails closed`

The pre-existing `backend/src/modules/rbac/repositories.js` change must not be reverted or modified without approval.

---

# 1. Required analysis

## 1.1 Database package integration

### Current state

Commit `8d0c85f` adds 13 database files/changes. Current `main` lacks all of these under `database/src`:

- `database/src/database/rbac-policy.js` (new)
- `database/src/database/rbac-seed.js` (new)
- `database/src/index.js` (modified: imports/exports and `authModelDefinitions`)
- `database/src/models/membership.model.js` (modified)
- `database/src/models/permission.model.js` (new)
- `database/src/models/role-permission.model.js` (new)
- `database/src/models/role.model.js` (new)
- `database/src/models/tenant-auth-model-registry.js` (modified)
- `database/src/repositories/membership.repository.js` (modified: RBAC methods added)
- `database/src/repositories/permission.repository.js` (new)
- `database/src/repositories/rbac-storage.js` (new)
- `database/src/repositories/role-permission.repository.js` (new)
- `database/src/repositories/role.repository.js` (new)

The commit's `database/src/index.js` exports the RBAC model factories and repositories, includes `Role`, `Permission`, and `RolePermission` in `authModelDefinitions`, exports `initializeTenantRbac`, and keeps `createMasterTransactionRunner`.

### Compatibility finding

`database/src` on `main` equals the merge base `585cfa2`, so there are no current `main` edits to conflict with the database-source changes in `8d0c85f`. The merge is still not done, and the current application package cannot construct RBAC services.

The current `backend/src/modules/rbac/repositories.js` native path calls:

- `database.createRoleRepository({ tenantId, Role })`
- `database.createPermissionRepository({ tenantId, Permission })`
- `database.createRolePermissionRepository({ tenantId, RolePermission, Role, Permission })`
- `database.createMembershipRepository({ tenantId, Membership })`

All four factories are absent from current `main`. The current `runtimeRbacProvider` therefore has no complete persistence path.

### Recommended approach

1. Merge or port the complete `8d0c85f` database-source delta into `main` under approval.
2. Do not use `review/rbac-adapter/rojin-8d0c85f/` as a production dependency path. Move the committed package files into `database/src` through the normal merge/cherry-pick process.
3. Verify `database/src/index.js` and `database/src/models/tenant-auth-model-registry.js` both include all five models: `Membership`, `Session`, `Role`, `Permission`, `RolePermission`.
4. Verify `createRbacStorage` and `initializeTenantRbac` are exported if the adapter or provisioning path will use them.
5. Keep `database/src` merge separate from `backend` integration. Prove database tests on a clean merge before wiring backend code.

## 1.2 Master provider compatibility

### Actual provider interface

`database/src/database/master-database-provider.js` accepts `{ masterConnection }` but returns no connection property. Its actual returned fields are:

- `Tenant`
- `TenantBranding`
- `Identity`
- `ProvisioningOperation`
- `ProvisioningIdempotency`
- `tenantRepository`
- `tenantBrandingRepository`
- `identityRepository`
- `provisioningOperationRepository`
- `provisioningIdempotencyRepository`
- `createSecurityPersistence(options)`

There is **no `master.connection` property**.

### Adapter assumption

`review/rbac-adapter/rojin-storage-adapter.js` line 307 passes:

```js
masterConnection: master.connection
```

This is undefined when the adapter receives the real application master provider.

Rojin `rbac-storage.js` then does:

```js
const current = masterConnection || getMasterConnection();
```

The fallback uses the `master-connection.js` singleton in the same module copy that `rbac-storage.js` was loaded from. The review adapter loads its own extracted copy of `rbac-storage.js` and `master-connection.js`. The application connects the production `database/src/database/master-connection.js` singleton. Those are different module instances. The review adapter therefore cannot rely on the fallback singleton.

### Recommended interface

Do not invent a `connection` property on the master provider.

Change the adapter dependency contract to accept an explicit required `masterConnection` argument, for example:

```js
createRojinRbacProvider({
  master,                 // real master provider with tenantRepository.findById
  masterConnection,       // real mongoose connection from createContainer({ masterConnection })
  masterName,
  tenantProvider,         // application tenant provider for models, see section 1.3
  createRbacStorage,
  createRoleModel,
  createPermissionModel,
  createRolePermissionModel,
  createMembershipModel,
})
```

`backend/src/tenant-integration.js` already receives the real `masterConnection` in `createContainer({ masterConnection })`. Pass that exact handle into provider construction. Do not open a new master connection and do not use `getMasterConnection()` as a hidden fallback in the adapter.

For the native repository path, `backend/src/modules/rbac/repositories.js` should also pass `masterConnection` into the database repository factories, or prove that the production singleton is the only allowed source. Explicit injection is safer for tests and multi-instance lifecycle.

## 1.3 Tenant connection ownership

### Current application lifecycle

- `backend/src/tenant-integration.js` creates one `TenantConnectionManager` and one `TenantDatabaseProvider` in `createContainer()`.
- `provider.getTenantModels(record)` uses the manager cache and the model registry.
- The manager owns:
  - connection cache per tenant
  - pending-connection deduplication
  - `maxCachedConnections` capacity limit
  - `stopAcceptingNewConnections()` drain behavior
  - `closeTenantConnection(tenantId)`
  - `closeAllTenantConnections()`
- `closeTenantConnections()` in `tenant-integration.js` calls `provider.closeAll()` and drains the provider.
- `server.js` shutdown stops new tenant connections first, waits for HTTP drain, closes tenant connections, then closes master.

### Adapter ownership problem

The review adapter currently:

- creates its own connections with `mongoose.createConnection(mongoUri, { dbName, ... })`
- keeps a separate `tenantModelCache` inside the provider instance
- ignores the application manager's capacity, pending cache, drain state, and close tracking
- exposes `close()` on returned repositories only
- `runtimeRbacProvider`'s `bind()` does not expose or call `repos.close()`
- on shutdown, the application closes only its own tenant provider; adapter connections remain open

The adapter also calls `storage.initialize({ tenantId })` on **every** provider resolution (line 310). That runs a transaction and tenant `_rbacWriteFence` write on every RBAC call, even when storage is already seeded.

### Recommended ownership change

Make the application tenant provider the only owner of tenant connections.

1. Remove from the adapter:
   - `mongoose.createConnection(...)`
   - `mongoUri` requirement
   - `tenantModelCache`
   - adapter-owned `closeAll` / `close`
2. Inject the application `provider` (or a narrow `{ getTenantModels }` object) into the adapter.
3. In adapter `getTenantModels(tenantId)`:
   - call `resolveTenantAssignment({ master, masterName }, tenantId)` to get the active registry record
   - call the injected application provider's `getTenantModels(tenant)` with that record
   - use the returned `{ Role, Permission, RolePermission, Membership }` models
4. Pass the application `masterConnection` explicitly to `createRbacStorage`.
5. Do not call `storage.initialize({ tenantId })` on every request. Use the storage's lazy `ensureSeed()` path inside `read()` / `write()`, or initialize once per tenant/provider with a shared in-flight promise and cache eviction on failure. `rbac-storage.js` already has module-level `initializedSeeds` caching keyed by client and tenant database; use that instead of a transaction per request.
6. Remove or make adapter repository `close()` unnecessary. Application shutdown already closes `provider.closeAll()`.
7. Keep the adapter provider function as a per-tenant repository builder only. If a per-process provider object is needed for lifecycle, expose methods only on a separate object; do not rely on `repos.close()`.

## 1.4 Adapter data conversion

### Defects in current `toStringId`

`review/rbac-adapter/rojin-storage-adapter.js` lines 96-112 checks:

- ObjectId-like values by `.hex` or constructor name
- arrays
- any other object by `Object.entries(value)`

A JavaScript `Date` has no enumerable own entries. `Object.entries(new Date())` returns `[]`. The function therefore returns `{}` for every Date field.

Affected fields:

- `deletedAt` on soft-deleted roles
- `createdAt` and `updatedAt` on roles and other documents
- any future Date field returned from MongoDB

### Service impact

`backend/src/modules/rbac/records.js` `role(row)` requires:

```js
row.deletedAt != null && (!(row.deletedAt instanceof Date) || !Number.isFinite(+row.deletedAt) || row.isActive)
```

When `deletedAt` becomes `{}`:

- `roleService.delete()` returns `DATABASE_OPERATION_FAILED` (503) instead of a successful soft delete.
- `roleService.findById()` / `findByKey()` on a soft-deleted role fails validation instead of returning `ROLE_NOT_FOUND`.
- The isolated adapter test only asserts `deleted.data.deletedAt` is truthy, so it misses the type error.

### Recommended conversion rules

Replace `toStringId` with an explicit type-preserving converter:

1. `null` and `undefined`: return unchanged.
2. Primitives: return unchanged.
3. `Date`: return the same valid Date (or a cloned Date with same time); never recurse into Date.
4. `ObjectId` / BSON value: return canonical hex string using `toHexString()` when available, otherwise `toString()`.
5. Array: map recursively.
6. Plain object only (`Object.getPrototypeOf(value) === Object.prototype` or `null`): create a new plain object and recurse into own enumerable entries.
7. Other object types (Mongoose document, Buffer, Decimal, RegExp): return unchanged or handle explicitly; do not flatten them into `{}`.

Also verify:

- `toObjectId` uses the same accepted ID format as the services. Current adapter accepts lowercase 24-hex only. `roleService` compares returned `_id` with the requested `roleId` using exact string equality. Keep one documented format (lowercase 24-hex) or normalize input and returned ID together. Do not silently accept uppercase unless service comparison is updated.
- `ensureTenantId` must not add `tenantId` to `null`, primitives, or arrays incorrectly. Current behavior spreads object rows and arrays; keep null/undefined untouched.
- A soft-deleted role returned from `delete` must have `deletedAt` as a `Date`, `isActive:false`, and incremented `revision`.
- `findById` / `findByKey` on a soft-deleted role must return the role row to `roleService`, which then returns `ROLE_NOT_FOUND` because of the valid Date `deletedAt`.

## 1.5 RBAC runtime failures

### Observed failing tests

`backend/tests/rbac-runtime.test.js`:

- Lines 69-83: `production refuses absent, incomplete or malformed RBAC dependencies`
  - expects container build to throw `RBAC_CONFIGURATION_ERROR` when:
    - `authModelDefinitions` is shortened to 2
    - a duplicate model definition is added
    - `createRoleRepository`, `createPermissionRepository`, or `createRolePermissionRepository` is removed
    - no provider is injected
- Lines 85-97: `tenant-only test configuration omits both services and partial wiring fails closed`
  - expects container build to throw for partial/malformed RBAC wiring when `isTest` is set and models are missing
  - expects `permissionService` and `roleService` to be omitted when RBAC is not configured

### Root cause

The pre-existing working-tree diff in `backend/src/modules/rbac/repositories.js` changed `runtimeRbacProvider`:

Before change (HEAD):

```js
if (typeof provider?.getTenantModels !== 'function' ||
    ![...factories, 'createMembershipRepository'].every(key => ...)) invalid();
for (const name of [...models, 'Membership']) {
  const matching = definitions.filter(...);
  if (matching.length !== 1 || !matching[0].schema) invalid();
}
return createRbacRepositoryProvider(deps);
```

Current working tree:

```js
return async ({ tenantId }) => {
  if (typeof provider?.getTenantModels !== 'function' ||
      ![...factories, 'createMembershipRepository'].every(key => ...)) invalid();
  for (const name of [...models, 'Membership']) { ... invalid(); }
  return createRbacRepositoryProvider(deps)({ tenantId });
};
```

The validation was moved from synchronous provider construction to the first asynchronous provider call. `build(hooks())` now succeeds even when RBAC dependencies are missing or malformed. The two tests use `assert.throws(() => build(hooks()), ...)` and therefore fail with "Missing expected exception".

### Important consequences

- This is not a failure in the database or adapter. It is a validation-timing mismatch between the current working-tree change and the existing test contract.
- The current application can reach readiness with RBAC services registered but broken until first use.
- The pre-existing change must be preserved until an owner approves either:
  1. **Recommended:** restore fail-fast validation during RBAC provider construction after the database merge, so readiness cannot become true with incomplete RBAC dependencies; or
  2. Keep deferred validation, update the two tests to call the returned provider and reject on first call, and change readiness logic so missing RBAC dependencies keep the container not ready.
- Do not edit `backend/src/modules/rbac/repositories.js` or the tests until this policy decision is approved.

## 1.6 Security analysis

### Actor authorization for role assignment

`backend/src/modules/rbac/role.service.js` `assignRole()` currently checks:

- `roleKey` is valid and not `owner`
- target membership exists
- current membership is not `owner`
- current membership status is `active`
- `current.role === expectedRole`
- target role exists and is active

It does **not** check the actor's permissions or role, and it does not prevent self-assignment. It is safe only if every caller is already authorized by route middleware. No production route calls it yet.

### Tenant-scoped membership changes

`roleService.operation()` requires `tenantId` in input and uses exact key validation. `scoped()` uses that input `tenantId` to select the tenant database. Therefore a route must construct `tenantId` only from verified `req.tenant.id`. If a route passes a body that can supply or overwrite `tenantId`, a caller could target another tenant. `requirePermission()` already checks `auth.tenantId === req.tenant.id`, but it does not replace route input binding discipline.

### Privileged role protection

Existing protections:

- `roleService.create` rejects system role keys.
- `roleService.update/delete/assignPermissions/removePermission` reject system roles.
- `roleService.assignRole` rejects target `owner` and current `owner`.
- Rojin storage requires active tenant binding and write fence on writes.
- Tenant registry/auth service check active tenant and active membership.

Missing protections:

- No route-level `requirePermission` exists for RBAC operations.
- No actor-permission-subset rule for assigning a role with more permissions than the actor has.
- No explicit rule for `admin` assigning `admin` or a custom role with equivalent privileges. The policy gives `admin` all 20 permissions, including `roles.assign`.
- No explicit rejection of self-role changes.
- No route-level tenant ID and body allow-list enforcement yet.
- Frontend checks cannot enforce any of these controls.

---

# 2. Blocker remediation details

## B1 — Critical: Rojin `8d0c85f` RBAC implementation and exports are missing from `main`

**Affected files**

- `database/src/index.js` (modify)
- New files from `8d0c85f`:
  - `database/src/database/rbac-policy.js`
  - `database/src/database/rbac-seed.js`
  - `database/src/models/role.model.js`
  - `database/src/models/permission.model.js`
  - `database/src/models/role-permission.model.js`
  - `database/src/repositories/rbac-storage.js`
  - `database/src/repositories/role.repository.js`
  - `database/src/repositories/permission.repository.js`
  - `database/src/repositories/role-permission.repository.js`
- Modified files from `8d0c85f`:
  - `database/src/models/membership.model.js`
  - `database/src/models/tenant-auth-model-registry.js`
  - `database/src/repositories/membership.repository.js`
- `database/tests/...` from `8d0c85f` (regression coverage; inspect for conflicts separately)

**Root cause**

`8d0c85f` is unmerged. `main` `database/src` matches the merge base and still contains only auth models. `runtimeRbacProvider` and Siddharth's services require RBAC schemas, factories, and definitions that are absent.

**Proposed change**

1. Create a controlled integration branch from `main` under team approval.
2. Merge or cherry-pick `8d0c85f` with no unrelated source edits.
3. Resolve any non-`database/src` conflicts separately and explicitly.
4. Confirm `database/src/index.js` exports all RBAC factories and includes `Role`, `Permission`, and `RolePermission` in `authModelDefinitions`.
5. Confirm `createTenantAuthModelRegistry()` returns all five models.
6. Keep `createRbacStorage` and `initializeTenantRbac` exported if the adapter/provisioning path uses them.
7. Do not import from `review/rbac-adapter/rojin-8d0c85f/` in production.

**Dependencies**

- Requires approval to merge Rojin work and handle any pre-existing working-tree changes.
- Must complete before B2, B3, B4 runtime wiring, or any real MongoDB RBAC service test.

**Regression tests**

- Database tests from `8d0c85f` (`database/tests/database/rbac-models.test.js`, `tenant-auth-model-registry.test.js`, repository tests, and `rbac-persistence.integration.test.js` on a replica set).
- `node -e "const db=require('./database/src/index.js'); ..."` export contract test.
- Assert `authModelDefinitions` contains exactly one definition for each of `Membership`, `Session`, `Role`, `Permission`, `RolePermission`.
- Existing authentication database tests to prove added membership methods do not break auth.

**Implementation risk**

- Medium. `database/src` has no current divergence from `585cfa2`, so source conflicts are unlikely, but the merge brings 2,146 lines and changes shared membership behavior.
- Risk of merging unrelated `8d0c85f` test assumptions or generated files.
- Risk of breaking auth `createMembershipRepository` consumers if `8d0c85f` membership changes are not reviewed.

**Acceptance criteria**

- `8d0c85f` is an ancestor of integration branch.
- All RBAC exports are present and callable.
- `authModelDefinitions` has exactly five approved model definitions.
- Database RBAC tests pass on a clean merged tree.
- `git diff` for the merge review contains no unrelated application changes.

---

## B4 — High: Adapter expects `master.connection`, but real master provider has no such property

**Affected files**

- `review/rbac-adapter/rojin-storage-adapter.js`
- `backend/src/tenant-integration.js`
- `backend/src/modules/rbac/repositories.js`
- `review/rbac-adapter/rojin-real-mongodb.integration.test.js`
- Reference interface: `database/src/database/master-database-provider.js` (do not add an invented property)

**Root cause**

The adapter's dependency comment and line 307 assume `master.connection`. Real `createMasterDatabaseProvider` returns repositories and models only. The extracted `rbac-storage.js` fallback singleton is a separate module instance from production `database/src/database/master-connection.js`.

**Proposed change**

1. Change adapter dependencies to require an explicit `masterConnection`.
2. Validate that `masterConnection` has `readyState`, `db`, and `getClient()` before use, or let `createRbacStorage` reject with a clear configuration error; do not silently fallback to a module singleton.
3. In `backend/src/tenant-integration.js` `createContainer({ masterConnection })`, pass that exact `masterConnection` to the RBAC provider factory.
4. For native Rojin repository factories in `backend/src/modules/rbac/repositories.js`, pass `masterConnection` through `deps` into each `create*Repository` call rather than depending on global `getMasterConnection()`.
5. Do not add a `connection` field to `createMasterDatabaseProvider` unless the team explicitly approves that public interface change; explicit injection is the smaller and clearer contract.

**Dependencies**

- Requires B1 (actual factory exports).
- Requires B2 provider composition decision.

**Regression tests**

- Unit test: adapter rejects missing/invalid `masterConnection` with a safe configuration error.
- Real integration test: create real `connectMasterDatabase()` connection and real `createMasterDatabaseProvider({ masterConnection })`; pass both into provider; prove writes/reads succeed without relying on snapshot singleton.
- Negative test: if `masterConnection` is closed, write/read returns `DATABASE_OPERATION_FAILED` / approved 503 mapping and no raw driver details leak.
- Test injected custom master connection is used, not the module singleton (for example close singleton or use separate connection and assert storage target).

**Implementation risk**

- Low to medium. Touches all provider construction call sites and tests.
- Risk of accidentally leaking connection objects through public container responses; keep connection inside closure.

**Acceptance criteria**

- No adapter code reads `master.connection`.
- Real application master provider shape works unchanged.
- Tests pass with a real master connection and with mocked repositories; no global singleton dependency remains hidden.

---

## B6 — High: Adapter owns duplicate tenant connections and shutdown does not close them

**Affected files**

- `review/rbac-adapter/rojin-storage-adapter.js`
- `backend/src/tenant-integration.js`
- Integration test file `review/rbac-adapter/rojin-real-mongodb.integration.test.js`
- Reference lifecycle files:
  - `database/src/database/tenant-connection-manager.js`
  - `database/src/database/tenant-database-provider.js`
  - `backend/src/server.js`

**Root cause**

Adapter calls `mongoose.createConnection` with a provider-local `tenantModelCache`. Application `createTenantConnectionManager` already owns tenant connection pools, capacity limits, drain, and shutdown. `runtimeRbacProvider` drops returned repository `close()` methods, so adapter cache is never closed through app lifecycle. Adapter also calls `storage.initialize({ tenantId })` every time a provider is resolved, causing an extra transaction/fence write per call.

**Proposed change**

1. Replace adapter-owned `mongoose`/`mongoUri` connection creation with injected `tenantProvider.getTenantModels(tenant)` from the application `createTenantDatabaseProvider`.
2. Remove adapter `tenantModelCache`, `tenantConnection` creation, and adapter `closeAll`.
3. Have adapter resolve tenant assignment via actual `master.tenantRepository.findById` (existing `resolveTenantAssignment`), then call the injected tenant provider with that verified record.
4. Pass explicit `masterConnection` to `createRbacStorage` (see B4).
5. Do not call `storage.initialize()` on every provider resolution. Depend on `rbac-storage` lazy `ensureSeed()` in `read`/`write`; this uses shared `initializedSeeds` cache and clears failed entries. Or add a one-time per-tenant initialization promise with cache eviction; never initialize on every request.
6. Ensure `backend/src/tenant-integration.js` uses its existing `provider` wrapper (with draining check) for both auth and RBAC models. In `closeTenantConnections()`, current `provider.closeAll()` is sufficient once adapter owns no connections.
7. Remove `repos.close()` from runtime contract expectations; or keep it as a harmless method that does not close shared app connections.

**Dependencies**

- B1 (models available from app provider registry).
- B2 composition wiring.
- B4 explicit master connection.

**Regression tests**

- Real lifecycle test with two tenants and auth + RBAC enabled; record `mongoose.connections` before and after startup; assert only application-managed connections exist.
- Shutdown test: call `stopAcceptingTenantConnections`, complete an in-flight request, `closeTenantConnections`, `closeDatabase`; assert every tenant connection is closed and no adapter connection remains.
- Test two tenants with same RBAC provider instance do not share wrong models; registry returns per-connection models.
- Test repeated shutdown is safe.
- Test initialization/seed transaction count: repeated permission evaluations for same tenant do not run extra initialize/fence write once seeded.
- Test failed first seed clears cache and retry succeeds.

**Implementation risk**

- Medium to high. Changes adapter architecture and provider wiring.
- Risk of breaking the `resolveTenantAssignment` duplicate lookup or tenant status check if adapter tries to skip active check.
- Risk of race between tenant suspension and cached application connection; retain per-read/write `verifyBinding` check.

**Acceptance criteria**

- Adapter performs zero `mongoose.createConnection` calls.
- Only `tenant-integration.js`/tenant provider owns tenant connections.
- Application shutdown closes all tenant connections and master connection in order.
- Repeated RBAC requests do not create new connection pools or new fence transactions solely for initialization.
- Real integration test proves provider works with app tenant provider and no leaked connections.

---

## B5 — High: Adapter `toStringId()` converts Dates to `{}` and breaks role deletion/lookup

**Affected files**

- `review/rbac-adapter/rojin-storage-adapter.js`
- Regression tests in `review/rbac-adapter/rojin-real-mongodb.integration.test.js`
- Service validation reference:
  - `backend/src/modules/rbac/records.js`
  - `backend/src/modules/rbac/role.service.js`

**Root cause**

`toStringId` treats any non-ObjectId object as a plain object. `Date` has no enumerable properties, so it becomes `{}`. `records.role()` requires `deletedAt` to be `Date` or `null`.

**Proposed change**

1. Rewrite `toStringId` with explicit type branches:
   - `null` / `undefined` unchanged
   - `Date` preserved as `Date`
   - ObjectId/BSON converted by `toHexString()` / `toString()`
   - Array mapped recursively
   - plain object mapped recursively
   - other object types returned unchanged
2. Verify `ensureTenantId` handles arrays, objects, null/undefined without corrupting values.
3. Verify `toObjectId` format matches `roleService` comparison; document lowercase 24-hex or normalize both input and returned IDs.
4. Test role delete through `roleService.delete`, not only direct adapter `delete`.
5. Test `roleService.findById` / `findByKey` on a soft-deleted role returns `ROLE_NOT_FOUND` (404), not `DATABASE_OPERATION_FAILED` (503).
6. Consider using Rojin native `roleRecord()` output instead of adapter conversion if adapter path is retired; native path already returns proper `Date` values.

**Dependencies**

- B1 for service integration tests.
- B2 for real `roleService` wiring.

**Regression tests**

- Real MongoDB adapter test: create role, verify `createdAt`/`updatedAt` are Date; delete role, assert returned `deletedAt instanceof Date`, `isActive:false`, revision increment.
- Call `roleService.delete()` with real adapter and real MongoDB; assert success and `deletedAt` Date.
- Call `roleService.findById()` and `findByKey()` after delete; assert `ROLE_NOT_FOUND`.
- Unit tests for `toStringId` with Date, ObjectId, array, null, undefined, nested plain object, and non-plain object.
- Verify no `{}` appears in fields validated by `records.role()`.

**Implementation risk**

- Low to medium. Contained conversion fix, but it changes return shapes used by all adapter consumers.
- Need ensure BigInt/Decimal/other driver values are not accidentally converted incorrectly if they appear later; explicit allow-list of plain objects is safest.

**Acceptance criteria**

- No Date is converted to `{}`.
- Role deletion and soft-deleted role lookup pass through real `roleService` and real MongoDB.
- All existing adapter and service tests pass; new date/type tests pass.

---

## B7 — High: Two `rbac-runtime.test.js` tests fail because RBAC validation was deferred in working tree

**Affected files**

- `backend/src/modules/rbac/repositories.js` (pre-existing modified file)
- `backend/tests/rbac-runtime.test.js`
- `backend/src/tenant-integration.js` readiness path if policy changes
- Possibly `backend/tests/rbac.test.js` / runtime fixtures if behavior contract changes

**Root cause**

Pre-existing working-tree change moved provider/model validation from synchronous `runtimeRbacProvider()` construction into returned async provider. `rbac-runtime.test.js` lines 69-83 and 85-97 expect `assert.throws(() => build(hooks()), { code: 'RBAC_CONFIGURATION_ERROR' })` at container build time. Deferred code lets `build()` succeed; first use rejects later. Current test run: 92 pass, 2 fail.

**Proposed change (requires approval; do not modify yet)**

1. Confirm with the change owner why validation was deferred. The comment says "Defer provider and model validation to first RBAC use so PORT/MONGO_URI are checked before RBAC persistence during startup."
2. Evaluate whether config validation already occurs before `createDatabaseHooks`:
   - `start.js` calls `loadApplicationConfig()` before `createDatabaseHooks`.
   - `loadBackendConfig` validates `MONGO_URI` and `MONGO_DB_NAME` in production.
   - Therefore the deferral may no longer be necessary after B1 merge.
3. Recommended policy:
   - Restore synchronous validation in `runtimeRbacProvider()` when RBAC is required or configured.
   - Keep container construction fail-fast with `RBAC_CONFIGURATION_ERROR` before readiness is set.
   - If deferred validation must remain, update the two tests to explicitly await the provider and assert rejection, and change readiness/container behavior so a partially configured container cannot become ready.
4. Do not revert or edit the working-tree change until the owner approves the selected policy.
5. Keep the existing test names and assertions unless a reviewed contract change is approved; do not weaken tests to hide the mismatch.

**Dependencies**

- Approval from owner of pre-existing working-tree change.
- B1 merge to make production dependencies complete.
- B2 wiring decision (where provider is constructed).

**Regression tests**

- Focused command in baseline must become `94 pass, 0 fail`.
- Build with missing `createRoleRepository`, `createPermissionRepository`, `createRolePermissionRepository`, missing provider, incomplete/duplicate `authModelDefinitions` must fail with `RBAC_CONFIGURATION_ERROR` at the agreed stage.
- Tenant-only config with RBAC absent must omit `permissionService` and `roleService`.
- Production readiness must be false for partial RBAC wiring.
- Full backend suite must pass; do not skip existing tests.

**Implementation risk**

- Medium. This changes startup behavior and may turn currently "ready but broken" development configurations into startup failures.
- Change was deliberate per comment; reverting can break a config-ordering contract. Need explicit owner decision and tests for both config ordering and fail-closed readiness.

**Acceptance criteria**

- Policy is documented and approved.
- 94/94 focused tests pass.
- Either build-time rejection or documented first-call rejection is tested; no test is skipped or weakened.
- Production startup cannot report ready with incomplete RBAC dependencies.
- Pre-existing working-tree change is either preserved with approved test updates or reverted with approval.

---

## B2 — Critical: Adapter/provider is not wired into application code

**Affected files**

- `backend/src/tenant-integration.js`
- `backend/src/start.js` (only if provider construction stays at entry point)
- `backend/src/modules/rbac/repositories.js`
- New production module: for example `backend/src/modules/rbac/rojin-storage-adapter.js` (do not import from `review/` in production)
- `backend/src/services.js` (verify only; currently composes services if provider exists)
- `backend/src/modules/auth/storage-adapter.js` (no change expected; verify shared tenant provider)

**Root cause**

No production file imports `review/rbac-adapter/rojin-storage-adapter.js`. `createDatabaseHooks` accepts `rbacRepositoryProvider` as an optional pass-through, and `start()` CLI supplies none. `createContainer` builds `runtimeRbacProvider` with `rbacRepositoryProvider` only from caller. In production, `config.isProduction` asks for RBAC but current database lacks factories; after B1 merge, provider still needs explicit construction or native path.

**Proposed change**

1. Decide persistence path:
   - **Preferred:** use merged native Rojin repositories through `createRbacRepositoryProvider` after B1/B4/B6 fixes; no adapter connection ownership code.
   - **Alternative:** refactor adapter in production module and inject one provider instance.
2. In `backend/src/tenant-integration.js`:
   - Construct provider once inside `createContainer()` using actual `masterConnection`, `database`, `master`, `masterName`, `config.mongoUri` only if still needed (prefer tenant provider injection, no adapter mongoUri).
   - Ensure RBAC model definitions (`Role`, `Permission`, `RolePermission`, plus `Membership`) are included in `definitions` whenever RBAC is required or configured, not only when `config.auth && !createAuthStorage`. Current line 115 condition can skip adding `authModelDefinitions` when custom `createAuthStorage` is injected or auth config is absent.
   - Pass provider into `runtimeRbacProvider` as injected or use native database path; ensure `scoped()` gets provider.
   - Make `buildContainer` expose `permissionService` and `roleService` only after provider construction succeeds (unless deferred policy approved).
   - Register drain state: existing `provider` wrapper checks `draining`; RBAC provider must also respect `isDraining`.
   - No per-request provider construction or per-request `storage.initialize`.
3. `backend/src/start.js`:
   - If default provider construction stays in `tenant-integration.js`, no change required.
   - If composition stays at CLI entry, pass the provider with service options; do not leave `rbacRepositoryProvider` undefined in production.
4. `backend/src/modules/rbac/repositories.js`:
   - Pass `masterConnection` to native repo factory calls (B4).
   - Keep `bind()` contract and drain checks.
   - Ensure injected provider's extra `close` method is not needed for cleanup (B6).
5. Do not modify `backend/src/services.js` unless needed; it already gates services on `rbacRepositoryProvider !== undefined`.

**Dependencies**

- B1, B4, B6, B5, B7.
- B9 (no per-request initialization) is part of this wiring.

**Regression tests**

- Runtime test with production hooks and mock database: provider constructed exactly once; model definitions contain all five models even with custom `createAuthStorage`.
- Real MongoDB lifecycle test: app starts, tenant container contains `permissionService` and `roleService`, evaluate/assign works, shutdown closes tenant connections.
- Test missing RBAC dependencies cause `RBAC_CONFIGURATION_ERROR` according to B7 policy.
- Test draining prevents new RBAC calls.
- Test no import of `review/` paths from `backend/src`.

**Implementation risk**

- High. This is the central composition change.
- Risk of initialization order/race with master connection and readiness.
- Risk of accidentally enabling RBAC in tenant-only test runs; preserve explicit opt-in for non-production.

**Acceptance criteria**

- Production startup has exactly one RBAC provider path.
- No production `require()` resolves to `review/`.
- Container exposes `permissionService` and `roleService` only when complete.
- Real authenticated login + RBAC service works in a real MongoDB test.
- Shutdown closes all tenant connections.
- No request-time provider initialization or duplicate connections.

---

## B3 — Critical: No RBAC HTTP routes and no mounted `requirePermission`

**Affected files**

- New file: `backend/src/routes/rbac.routes.js`
- `backend/src/routes/index.js` (mount `/rbac` below `tenantResolution`)
- Existing reusable middleware:
  - `backend/src/middleware/tenant-resolution.middleware.js`
  - `backend/src/middleware/auth.middleware.js`
  - `backend/src/middleware/permission.middleware.js`
  - `backend/src/middleware/authorization.middleware.js`
  - `backend/src/middleware/tenant-cors.middleware.js`
  - `backend/src/middleware/rate-limit.middleware.js`
- `backend/src/modules/rbac/role.service.js`
- `backend/src/modules/rbac/permission.service.js`
- `backend/src/validators/` (new RBAC request validators, or strict inline validation)
- `backend/src/services.js` / `backend/src/tenant-integration.js` (verify container access)
- `backend/tests/` and `backend/integration/` for tests

**Root cause**

Current routes contain only `tenant.routes.js` and `auth.routes.js`; no RBAC router exists. `requirePermission` is imported only in tests and `backend/integration/rbac-middleware.js`; no production route mounts it. Role and permission services are unreachable over HTTP. `PATCH /tenant/frontend-origin` uses `requireRole(OWNER, ADMIN)`, not the permission matrix.

**Proposed change**

1. Define approved RBAC API contract and route table. Suggested routes must be confirmed by team:
   - `GET /api/v1/rbac/roles` -> `requirePermission({resource:'roles', action:'read'})`
   - `POST /api/v1/rbac/roles` -> `roles.create`
   - `GET /api/v1/rbac/roles/:roleId` -> `roles.read`
   - `PATCH /api/v1/rbac/roles/:roleId` -> `roles.update`
   - `DELETE /api/v1/rbac/roles/:roleId` -> `roles.delete`
   - `PUT /api/v1/rbac/roles/:roleId/permissions` -> `roles.assign` (or explicitly approved `roles.update`; policy has `roles.assign`)
   - `DELETE /api/v1/rbac/roles/:roleId/permissions/:permissionId` -> `roles.assign`
   - `PATCH /api/v1/rbac/members/:userId/role` -> `roles.assign`
   - Do not expose a route that accepts `tenantId` from the request body.
2. For every route use a consistent chain after tenant resolution:
   - `rateLimiter` (RBAC or tenant limiter per approved policy)
   - `requireTenant`
   - `registryTenantResolution` (verifies active tenant)
   - `tenantAwareCors` (if browser API)
   - `authenticate` (Bearer access token; builds frozen `req.auth`)
   - `requirePermission({resource, action})` (checks `auth.tenantId === req.tenant.id`, evaluates tenant-local permission)
   - strict body/params validator
   - handler that calls container `roleService` / `permissionService`
3. Handler must construct input explicitly:
   - `tenantId: req.tenant.id`
   - `userId` / `roleId` / `roleKey` from validated route params/body
   - no spread of raw `req.body` over authorized fields
   - reject `tenantId`, `role`, `isAdmin`, unknown fields in body
4. Ensure every service call catches/relays `ServiceError` status codes; never expose driver details.
5. If cookie-authenticated state-changing RBAC routes are ever added, apply existing origin validation or approved CSRF mechanism; current auth route `validateTenantOrigin` is not a generic CSRF middleware.
6. Confirm frontend permission checks are only UI hints and every route still calls backend `requirePermission`.

**Dependencies**

- B2 provider wiring and B1 database merge.
- B8 authorization rules before exposing role-assignment routes.
- B12 test suite before production release.

**Regression tests**

- Route table test asserts every RBAC route has `authenticate` and matching `requirePermission` in its chain.
- Real authenticated HTTP test for each route: no token 401, wrong tenant 403, missing permission 403, allowed permission 200/201, validation error 400, conflict 409, protected role 403.
- Test body with `tenantId`/`role`/unknown fields rejected; handler uses `req.tenant.id`.
- Test body tries another tenant `roleId`/`userId` -> not found or 403, no data leak.
- Test frontend cannot bypass because backend middleware runs independently of frontend state.
- Test all errors are safe ServiceError responses and logs do not expose secrets.

**Implementation risk**

- High. Exposes new mutation endpoints and changes runtime authorization surface.
- Risk of route missing middleware, incorrect middleware order, or input spreading.
- Risk of using `requireRole` instead of permission checks; existing `requirePermission` must be mandatory for RBAC routes.

**Acceptance criteria**

- RBAC routes exist and are mounted under `/api/v1/rbac` (or approved path).
- Every non-public RBAC route has `authenticate` + correct `requirePermission`.
- No route reads tenant identity from request body or headers.
- Real live tests pass for allow/deny/cross-tenant/suspended tenant.
- No frontend-only control is treated as enforcement.

---

## B8 — High: Actor authorization and privileged role escalation protections are missing

**Affected files**

- `backend/src/modules/rbac/role.service.js`
- `backend/src/modules/rbac/permission.service.js`
- New `backend/src/routes/rbac.routes.js`
- `backend/src/middleware/permission.middleware.js` (verify existing checks; change only if approved)
- `backend/src/modules/rbac/records.js` (if actor/effective permission validation needs strict shapes)
- `backend/tests/rbac.test.js`, `backend/tests/permission.middleware.test.js`, `backend/integration/rbac-middleware.js`
- New real RBAC integration tests

**Root cause**

- `roleService.assignRole` and all role mutations trust their caller. They check target rules but not actor permissions or actor-vs-target privilege relationship.
- No RBAC routes exist, so no production middleware currently protects these service calls.
- `admin` has all 20 permissions including `roles.assign`; the policy does not distinguish owner-only assignment of `admin` or custom roles equivalent to admin.
- Self-assignment is not blocked at service layer.

**Proposed change**

1. **Route-level mandatory authorization**
   - Every role/membership/permission mutation route calls `requirePermission` for its resource/action.
   - `requirePermission` continues to validate frozen `req.auth`, verified frozen `req.tenant`, and `auth.tenantId === req.tenant.id`.
2. **Actor-context service guard**
   - Add an explicit actor argument/context to `roleService` mutation methods, or add a route-level application service wrapper that validates before calling `roleService`.
   - Preferred: add approved actor contract, for example `actor = {userId, tenantId, role}` from `req.auth`, and validate actor tenant equals target tenant.
   - Do not allow `actor` or `tenantId` to come from request body.
3. **Privilege escalation rule**
   - Require actor has `roles.assign` for membership role changes.
   - Resolve target role's effective permission set from tenant database.
   - Reject assignment if target role gives any permission the actor does not currently have (`PERMISSION_DENIED` 403 or approved code). This prevents a custom role with `roles.assign` from assigning a more privileged role.
   - Add explicit policy rule for `admin` role assignment and custom roles with all permissions. Recommend: only `owner` may assign `admin` or a role containing owner-equivalent grants; get product/security approval before coding.
   - Keep existing `owner` protections: target `owner` rejected, current `owner` membership cannot change, system roles cannot be modified/deleted/grant-modified.
4. **Self-assignment**
   - Recommend rejecting any actor change to their own membership role (`MEMBERSHIP_ROLE_CONFLICT` or `ROLE_PROTECTED` per approved contract), or require owner-only transfer for privileged self-change. No owner transfer endpoint in scope.
5. **Tenant-scoped membership changes**
   - Route uses `req.tenant.id`, never input tenant ID.
   - Adapter/service `scoped()` rejects any repository result whose `tenantId` differs.
   - Validate userId format and membership exists in verified tenant database.
   - Keep `expectedRole` compare-and-swap and return `MEMBERSHIP_ROLE_CONFLICT` on stale role.
6. **Audit/observability**
   - Add safe structured audit event later if approved; at minimum tests assert failures do not mutate role/membership and do not leak details.

**Dependencies**

- B1, B2, B3 provider/routes available.
- Policy decision for owner-only admin assignment and self-assignment.
- `permissionService.evaluate` available for effective permission checks (currently evaluates one resource/action at a time; add approved helper or evaluate all catalogue permissions).

**Regression tests**

- Manager/viewer/member cannot call role assignment route -> 403.
- Custom role with `roles.assign` but not all permissions cannot assign manager/admin or a role with extra permissions.
- Admin cannot assign owner; owner membership cannot be changed; target owner rejected.
- If policy says owner-only admin assignment: admin assigning admin -> 403; owner assigning admin -> allowed according to approved contract.
- Self-assignment blocked or explicitly behavior-tested.
- User from tenant A cannot change membership/role in tenant B even with a crafted body or token/tenant mix; no tenant B DB read/write.
- Stale expectedRole -> 409, no mutation.
- Suspended actor membership/tenant -> 401/403; suspended target membership cannot be updated.
- Every mutation route has `requirePermission`; deny path does not call `roleService`.
- Existing rbac tests remain green; add new real integration cases.

**Implementation risk**

- High. Policy changes can break administrator workflows.
- Risk of changing service signatures used by existing tests and other modules.
- Risk of permission evaluation performance; avoid evaluating all 20 permissions per assignment repeatedly without cache/approved helper.
- Must avoid privilege escalation through role creation with all permissions followed by assignment; test both create and assign paths.

**Acceptance criteria**

- No unauthenticated or unauthorized role/membership mutation is possible over HTTP.
- Actor must hold required permission and cannot grant privileges beyond own effective permissions.
- `owner` and system roles remain protected through service and HTTP.
- Self-assignment and admin-to-admin behavior match approved policy and tests.
- Cross-tenant membership changes are rejected with no data mutation.
- Real tests pass with valid tokens and real MongoDB.

---

## Supporting Medium blockers (close before production release)

### M1 / B9 — Per-request `storage.initialize`

**Affected files:** `review/rbac-adapter/rojin-storage-adapter.js` (and future production module), integration tests.

**Root cause:** Provider calls `await storage.initialize({tenantId})` at line 310 on every resolution.

**Proposed change:** Remove per-request initialize; rely on `rbac-storage` lazy `ensureSeed()` with its shared `initializedSeeds` cache and failure eviction, or initialize once per tenant with shared promise.

**Dependencies:** B2/B6 wiring.

**Regression tests:** Count `initialize`/seed transactions across repeated evaluations; failed seed retry; concurrent reads same tenant.

**Risk:** Medium if seeding assumptions change; Rojin storage `read`/`write` already calls `ensureSeed`.

**Acceptance criteria:** One seed per tenant database/client (unless explicit repair/initialize); no per-request seed transaction; failed seed retries cleanly.

### M2 / B10 — RBAC seed is not part of provisioning; verify failure safety

**Affected files:** `database/src/database/registration.js`, `backend/src/provision-worker.js`, `database/src/repositories/rbac-storage.js` (only if provisioning-state seed approved), `database/src/database/rbac-seed.js`.

**Root cause:** Provisioning sequence `create_identity -> create_tenant -> assign_database -> create_membership -> activate_tenant` does not seed RBAC. `rbac-storage.verifyBinding` requires `status:'active'`, so seeding during provisioning currently fails. Lazy seeding occurs after activation on first read/write.

**Proposed change:** Approve one policy:
- **Preferred minimal:** keep lazy seeding after activation; tenant is active but RBAC fails closed (`DATABASE_OPERATION_FAILED`) until first seed succeeds; add retry and provisioning failure tests.
- **Alternative:** allow explicit provisioning-state binding in `rbac-storage` and add seed step before `activate_tenant`; require security approval and tests.
Keep existing step order to ensure membership creation failure cannot activate a tenant.

**Dependencies:** B1 database merge, B2 provider wiring, B12 tests.

**Regression tests:** Real DB provisioning failure at each step -> tenant stays `provisioning`/never active; seed failure -> no partial roles/grants committed (transaction rollback); retry succeeds; concurrent seeds safe; active tenant with failed seed returns safe 503 not partial data.

**Risk:** High if seeding moves before activation without status binding; keep transactional behavior.

**Acceptance criteria:** Failed provisioning cannot activate tenant; RBAC seed is idempotent and retryable; test proves both.

### M3 / B11 — Error mapping at adapter boundary

**Affected files:** `review/rbac-adapter/rojin-storage-adapter.js`, `backend/src/modules/rbac/repositories.js`, `backend/src/middleware/permission.middleware.js`, tests.

**Root cause:** Adapter pre-checks throw `ServiceError`, but Rojin storage read/write errors are plain errors with codes. Outer `runtimeRbacProvider.bind` maps known codes; unknown/config errors map to `DATABASE_OPERATION_FAILED` 503, while adapter direct calls expose raw codes. Adapter `mapError` tests do not prove the real path.

**Proposed change:** Wrap every adapter storage call (`initialize`, `read`, `write`) through one approved error mapper; map all documented codes/status values including `RBAC_CONFIGURATION_ERROR`, `REPOSITORY_FAILURE`, `AUTH_TENANT_MISMATCH`, `DATABASE_OPERATION_FAILED`, `TENANT_SCOPE_VIOLATION`; never expose internal driver messages in publicMessage; ensure outer `bind()` and middleware produce same status.

**Dependencies:** B2/B3.

**Regression tests:** Table-driven test for each code through adapter, `scoped()`, permission middleware, and HTTP route; assert status and safe message; unknown error -> 500/503 per contract with no internal message.

**Risk:** Medium; status changes can affect clients and existing tests. Align statuses with `backend/src/modules/rbac/repositories.js` `statuses`.

**Acceptance criteria:** One consistent mapping across all layers; no raw storage error reaches response; tests cover each code.

### M4 / B12 — Missing real integration and regression tests

**Affected files:** New/updated test files under `backend/tests/` and `backend/integration/`; `review/rbac-adapter/rojin-real-mongodb.integration.test.js` if used as reference.

**Root cause:** Existing RBAC tests use fake in-memory fixtures. `backend/integration/rbac-middleware.js` uses fake repositories. Real MongoDB auth/provisioning live scripts exist but do not cover RBAC HTTP/routes. Current real adapter test calls adapter directly, not app services/routes.

**Required tests:**
1. Real authenticated RBAC API: login via `/api/v1/auth/login`, real hostname, real token, real MongoDB replica set; role create/read/update/delete; permission assign/remove; membership assignRole; deny/allow for five system roles.
2. Role creation and assignment through HTTP including revisions, conflicts, protected system roles, duplicate keys, role-in-use, valid Date on delete.
3. Permission enforcement: every route has correct `requirePermission`; stale token after demotion denied; custom grants add/remove take effect; operational errors safe.
4. Cross-tenant rejection: token/tenant mismatch, body/query/header tenant spoof, foreign roleId/membership, no leakage.
5. Suspended tenant rejection: tenant suspended after cache exists; auth/me/RBAC read/write fail closed; write fence rejects.
6. Provisioning and seeding failures: registration step failure never activates; seed transaction rollback; retry success; concurrent seed; status restrictions.
7. Connection cleanup: real lifecycle startup with auth + RBAC + multiple tenants; shutdown order; all connections closed; repeated shutdown; no duplicate pools.
8. Existing authentication regressions: run real `backend/integration/auth-live.js` (with its MongoDB requirement), auth route tests, refresh/logout-all/recovery tests, full backend/database suites; focused RBAC 94/94.
9. Adapter-specific: `roleService.delete` and soft-deleted lookup with real adapter; error mapping; no per-request init; no `review/` import in production; real master provider shape.

**Dependencies:** B1-B3/B6-B8 and M1-M3.

**Risk:** High environment setup cost; replica set needed for transactions; tests must use isolated random DB names and clean only those DBs. Avoid flaky timing; use deterministic fixtures and explicit cleanup.

**Acceptance criteria:** New tests run in CI or an approved integration job; all pass; tests fail clearly if transaction support/topology is missing; no skipped RBAC tests in production gate.

---

# 3. Phase separation

## A. Changes required before application integration

These are prerequisites before placing RBAC persistence/provider code into the real application composition. They do not expose any HTTP route.

1. **B1** — Merge/port `8d0c85f` database-source files, exports, model registry, and `authModelDefinitions`.
2. **B4** — Replace adapter `master.connection` assumption with explicit `masterConnection` dependency; pass real connection from composition. Do not invent properties.
3. **B6** — Move tenant connection ownership to the existing application tenant provider; remove adapter-owned connections; remove per-request initialization (M1/B9).
4. **B5** — Fix `toStringId` type handling; preserve Date, ObjectId, null/undefined; prove role soft delete and lookup through `roleService`.
5. **B7** — Get owner approval for pre-existing `repositories.js` validation timing; choose fail-fast or updated tests/readiness; make focused 94 tests green.
6. **M3 / B11** — Standardize adapter storage error mapping before service wiring.
7. **B2** — Wire one provider into `backend/src/tenant-integration.js` (and `start.js` only if needed); include RBAC model definitions independent of auth configuration; verify container services and drain/shutdown.
8. **Integration gate tests** — real provider + real MongoDB adapter/service tests pass; no duplicate connections; startup/shutdown clean.

**Exit criteria for phase A:** B1-B7 + M1/M3 complete; no production route exposes RBAC; services work inside container against real DB; full unit tests green (including 94/94 focused).

## B. Changes required before production release

These are required before exposing RBAC to users or deploying:

1. **B3** — Add `backend/src/routes/rbac.routes.js`, mount in `routes/index.js`, enforce `authenticate` + `requirePermission` on every RBAC route; strict validators; server-derived tenant IDs.
2. **B8** — Add actor authorization, tenant-scoped membership change checks, privileged/admin/owner/self-assignment policy, and service or route guards; tests for every escalation path.
3. **M2 / B10** — Decide and implement RBAC seeding/provisioning policy; prove failed provisioning cannot activate tenant and seeding retry/rollback works.
4. **M4 / B12** — Complete real authenticated RBAC API tests, cross-tenant, suspended tenant, provisioning/seeding failure, connection cleanup, existing auth regression, full suites.
5. **Operational checks** — production readiness behavior with incomplete RBAC, no secrets in errors, monitoring/log redaction for new routes, rate limiting, CORS/origin policy for RBAC routes, staging replica-set validation.
6. **Final release gate** — no Critical/High blocker open; 2 failing runtime tests resolved per approved policy; every new route tested against real MongoDB; auth live tests pass; shutdown connects cleanup confirmed.

---

# 4. Dependency graph — safe implementation order

```text
[Approval gate: preserve/handle pre-existing working-tree changes; approve merge policy]
                         |
                         v
B1: Merge/port Rojin 8d0c85f database/src + tests
 (exports, RBAC models/repos, authModelDefinitions, native repos available)
                         |
        +----------------+----------------+----------------+
        |                                 |                |
        v                                 v                v
B4: explicit masterConnection    B5: fix toStringId/    B7: approve validation
 (adapter + repositories)         Date/ObjectId rules    timing; fix tests/readiness
        |                                 |                |
        +----------------+----------------+----------------+
                         |
                         v
B6: tenant provider owns connections; remove adapter pool;
    remove per-request storage.initialize (M1)
                         |
                         v
M3/B11: unified error mapping (adapter -> service -> middleware)
                         |
                         v
B2: wire provider in backend/src/tenant-integration.js
    (definitions include all 5 models; drain + shutdown)
                         |
              [PHASE A GATE: integration-ready]
                         |
        +----------------+----------------+
        |                                 |
        v                                 v
B3: RBAC routes + requirePermission      M2/B10: provisioning/seeding
    + strict validators                   policy + failure tests
        |                                 |
        v                                 |
B8: actor authorization + tenant scope    |
    + privileged/self-assignment rules    |
        |                                 |
        +----------------+----------------+
                         |
                         v
M4/B12: real authenticated RBAC API tests,
        cross-tenant, suspended tenant,
        provisioning failure, cleanup, auth regression
                         |
                         v
              [PHASE B GATE: production release]
```

Parallel work allowed:

- B4, B5, and B7 can start after B1 without waiting for each other.
- M2/B10 can start after B1 and the seeding policy decision, in parallel with B3/B8, but release waits for both.
- M4/B12 tests should be written alongside each blocker, then run as the final gate.

No application source file was changed by this planning task. Only this plan file was added under `review/rbac-adapter/`.
