# TenantOS RBAC Adapter — Application Integration Readiness Audit

Date: 2026-12-28  
Scope: inspection only; no application source files were modified.  
Repository: `C:\Vampire Projects\github_repo\TenantOS`

## 1. Executive assessment

**NOT READY for integration.**

The adapter passes its direct isolated and real-MongoDB adapter tests. It is not yet compatible with the actual TenantOS backend, and the backend is not yet able to expose or enforce RBAC.

Main findings:

1. Rojin's commit `8d0c85f` is not merged into `main`. The current `database/src/index.js` exports no RBAC model factories, repositories, or RBAC model definitions. Production RBAC services cannot obtain working persistence.
2. The review adapter is not imported or initialized by any application code. No production file references `review/rbac-adapter/rojin-storage-adapter.js`.
3. The adapter expects `master.connection`, but the real `createMasterDatabaseProvider()` result has no `connection` field.
4. The adapter opens its own tenant connections and bypasses the application tenant connection manager. Those connections are not closed by application shutdown.
5. The adapter's `toStringId()` converts `Date` values to `{}`. This breaks role deletion and soft-deleted role lookups through Siddharth's services.
6. There are no RBAC HTTP routes. `requirePermission()` exists, but it is mounted on no production route. Role and permission services are only unit-tested with fake providers.
7. The current working tree has 2 failing focused RBAC runtime tests because `backend/src/modules/rbac/repositories.js` was changed locally to defer validation. This audit did not modify or revert that change.

The previous 58 isolated tests and 10 direct real-MongoDB checks are valid for the adapter in isolation. They do not prove application readiness. That integration test calls the adapter's repositories directly. It does not call Siddharth's `roleService` or `permissionService`, does not use Express or `authenticate`, and does not exercise application startup or shutdown.

## 2. Verified compatibility matrix

### Repository method compatibility

Siddharth's service contract expects these methods in `backend/src/modules/rbac/repositories.js` and `records.js`.

| Service contract method | Adapter behavior | Verdict |
|---|---|---|
| `roleRepository.findById({tenantId, roleId})` | Uses `toObjectId`, `storage.read`, returns `{ok:true,data:role|null}`. Returns active rows correctly. `toStringId` changes `createdAt`, `updatedAt`, and `deletedAt` Date objects into `{}`. `records.role()` rejects an invalid `deletedAt`, so a soft-deleted role lookup fails as 503 instead of 404. | **Compatible for active roles; incompatible for soft-deleted roles** |
| `roleRepository.findByKey({tenantId, key})` | Same Date conversion problem as `findById`. Active system and custom roles pass. | **Compatible for active roles; incompatible for soft-deleted roles** |
| `roleRepository.findAll({tenantId})` | Filters `deletedAt: null` itself and returns mapped rows. Active roles pass. Date fields are still converted to `{}`. | **Compatible for service list behavior; date fields lost** |
| `roleRepository.create({tenantId, key, name, description?})` | Inserts through `storage.write`, returns role with string `_id`, `isSystem:false`, `isActive:true`, `revision:0`. Duplicate key is mapped by Rojin storage to `DUPLICATE_RECORD`; outer runtime `bind()` maps known codes. | **Compatible** |
| `roleRepository.update({tenantId, roleId, expectedRevision, name, description?})` | Checks system/active/revision, uses revision predicate and `$inc`. Integration test passed. Date fields become `{}`, but `records.role()` ignores them. | **Compatible for service checks** |
| `roleRepository.delete({tenantId, roleId, expectedRevision})` | Soft-deletes with `isActive:false`, `deletedAt:new Date()`, `$inc` on revision, returns row. Then `toStringId()` changes `deletedAt` to `{}`; `roleService.delete` calls `role(row)` and rejects with `DATABASE_OPERATION_FAILED` (503). | **BLOCKED through services** |
| `permissionRepository.findByKey({tenantId, key})` | Returns `{ok:true,data:permission|null}` with string `_id`; fields match `records.permissions()`. | **Compatible** |
| `permissionRepository.findByResourceAndAction({tenantId, resource, action})` | Same shape. | **Compatible** |
| `permissionRepository.findAll({tenantId})` | Returns all permission rows sorted by key; string IDs; service only reads key/resource/action. | **Compatible** |
| `permissionRepository.findByIds({tenantId, permissionIds})` | Rejects empty/duplicate arrays; returns rows with string `_id`. `permissionService` and `roleService` resolve IDs successfully. | **Compatible** |
| `rolePermissionRepository.findPermissionsByRoleId({tenantId, roleId})` | Checks role exists and is active; returns grant rows with string `roleId` and `permissionId`; service maps permission IDs to keys. | **Compatible** |
| `rolePermissionRepository.assignPermissions({tenantId, roleId, expectedRevision, permissionIds})` | Checks role, revision, active permissions; inserts only missing grants; increments revision only when changed. Integration test passed, including idempotent no-op behavior. | **Compatible** |
| `rolePermissionRepository.removePermission({tenantId, roleId, expectedRevision, permissionId})` | Checks role, permission, revision; deletes one grant; increments revision only when a grant is removed; returns updated role. Integration test passed. | **Compatible** |
| `membershipRepository.findByUserAndTenant({tenantId, userId})` | Queries tenant membership collection, returns `{ok:true,data}` with `userId`, `role`, `status`, and `tenantId`. | **Compatible** |
| `membershipRepository.findMembersByTenant({tenantId})` | Returns all tenant membership rows sorted by `userId`, with `tenantId` added. | **Compatible** |
| `membershipRepository.updateRole({tenantId, userId, roleKey, expectedRole})` | Enforces active target role, active expected membership, target not `owner`, membership not `owner`, revision-free expectedRole lock; returns updated row. Integration test passed. | **Compatible** |

### Adapter-level results

| Area | Finding |
|---|---|
| Missing repository methods | **None.** All 16 methods in `backend/src/modules/rbac/repositories.js` are implemented. |
| Argument shapes | Mostly compatible. Adapter accepts `tenantId` or strips a matching `tenantId`; outer `bind()` adds the authoritative tenant ID. |
| Return shapes | Mostly compatible: `{ok:true,data:[row]}` and rows include `tenantId` for `scoped()` scope checks. **Date field shape is broken** by `toStringId()`. |
| ObjectId/string conversion | `_id`, `tenantId`, `roleId`, `permissionId` are strings in normal cases. `toObjectId` accepts only lowercase 24-character hex. **Dates are wrongly treated as plain objects and become `{}`.** |
| Error mapping | Adapter pre-check errors use `ServiceError` with status codes. Rojin storage errors are thrown as plain errors with codes. Outer runtime `bind()` maps known codes to statuses. Unknown adapter/storage codes (for example `RBAC_CONFIGURATION_ERROR`) are not consistently mapped by the adapter itself. |
| Revision enforcement | Adapter uses atomic predicates and `$inc`; conflict tests pass directly. |
| Write-fence enforcement | Adapter uses `storage.write` for create/update/delete/grant/membership mutations; Rojin storage runs the master transaction and `_rbacWriteFence` update. Direct integration test passed. |
| Per-request initialization cost | `createRojinRbacProvider` calls `storage.initialize({tenantId})` on **every** provider resolution. This runs a seed/verification transaction on every RBAC service call, not only once. |
| Shutdown | Provider function has no `closeAll()` method exposed to application shutdown. Returned repositories have `close()`, but outer runtime `bind()` does not expose or call it. |
| Missing/duplicate connection control | Adapter uses its own `mongoose.createConnection` cache. It bypasses `createTenantConnectionManager` capacity limits, draining, and shutdown. |

### Actual current backend state

Checked directly:

- Current branch: `main`, HEAD `deff7cd Merge branch 'Siddharth'`.
- `8d0c85f` is **not an ancestor of HEAD**. `git branch --contains 8d0c85f` shows only `Rojin` and `origin/Rojin`.
- `require('database/src/index.js')` currently returns `undefined` for:
  - `createRoleModel`
  - `createPermissionModel`
  - `createRolePermissionModel`
  - `createRoleRepository`
  - `createPermissionRepository`
  - `createRolePermissionRepository`
  - `createRbacStorage`
  - `initializeTenantRbac`
- Current `database.authModelDefinitions` contains only `Membership` and `Session`. It does not contain `Role`, `Permission`, or `RolePermission`.
- Current `backend/src/routes` contains only `index.js`, `tenant.routes.js`, and `auth.routes.js`. It has **no RBAC route file**.
- `requirePermission` is imported only by tests and `backend/integration/rbac-middleware.js`. No production route mounts it.
- `backend/src/tenant-integration.js` passes `rbacRepositoryProvider` through if a caller supplies it. `backend/src/start.js` CLI startup supplies none. No production code constructs the review adapter.

## 3. Exact application files that need modification

### Database layer

Merge or port the missing parts of Rojin commit `8d0c85f`, or equivalent approved implementations:

- Modify `database/src/index.js`
  - Export `createRoleModel`, `createPermissionModel`, `createRolePermissionModel`.
  - Export `createRoleRepository`, `createPermissionRepository`, `createRolePermissionRepository`.
  - Include `Role`, `Permission`, and `RolePermission` in `authModelDefinitions` alongside `Membership` and `Session`.
  - Export `createRbacStorage` / seed API if the adapter path is kept.
- Add the missing RBAC files from `8d0c85f`:
  - `database/src/models/role.model.js`
  - `database/src/models/permission.model.js`
  - `database/src/models/role-permission.model.js`
  - `database/src/repositories/rbac-storage.js`
  - `database/src/repositories/role.repository.js`
  - `database/src/repositories/permission.repository.js`
  - `database/src/repositories/role-permission.repository.js`
  - `database/src/database/rbac-policy.js`
  - `database/src/database/rbac-seed.js`
- Apply the `8d0c85f` changes to existing database files:
  - `database/src/models/membership.model.js`
  - `database/src/repositories/membership.repository.js` (adds `findByUserAndTenant`, `findMembersByTenant`, `updateRole`, and RBAC-aware membership creation)
  - `database/src/models/tenant-auth-model-registry.js`

Note: merging `8d0c85f` also provides native `role.repository.js`, `permission.repository.js`, `role-permission.repository.js`, and `membership.repository.js`. After that merge, `runtimeRbacProvider`'s normal path can use native factories. The review adapter is only needed if the team deliberately chooses it over those factories.

### Backend composition and lifecycle

- Modify `backend/src/tenant-integration.js`
  - Build one RBAC provider instance in `createContainer()` / `buildContainer()`, where the real `masterConnection` and config are available.
  - Pass the real master connection, master provider, `masterName`, `mongoUri`, and actual database RBAC factories.
  - Include `Role`, `Permission`, and `RolePermission` in tenant `definitions`; without them the tenant registry does not create RBAC models.
  - Register adapter/provider cleanup in `closeTenantConnections()` and respect `stopAcceptingTenantConnections()` / drain state.
  - Do not construct a new provider on every request.
- Modify `backend/src/modules/rbac/repositories.js`
  - Pass `masterConnection` into the native database repository factories if using native `8d0c85f` repositories, or keep the injected adapter path explicit.
  - Restore or align the fail-fast validation behavior changed in the current working tree; two existing runtime tests currently fail because validation is deferred.
  - Decide whether provider lifecycle/close is exposed. Current `bind()` discards `repos.close()` and `bind()` only exposes fixed repository methods.
- Modify `backend/src/start.js` only if production provider construction remains at startup entry. Current CLI `start()` calls no RBAC provider. If `tenant-integration.js` creates the provider internally, `start.js` can remain unchanged.
- Move or replace `review/rbac-adapter/rojin-storage-adapter.js` into a production module, for example `backend/src/modules/rbac/rojin-storage-adapter.js`, only after fixing the compatibility defects. Do not import from the untracked `review/` tree in production.
- Prefer refactoring the adapter to use the application's existing `provider.getTenantModels()` instead of opening a second Mongoose connection per tenant. This removes duplicate pools and gives one shutdown path.

### RBAC HTTP exposure

- Add `backend/src/routes/rbac.routes.js`.
  - Mount `requireTenant`, `registryTenantResolution`, `tenantAwareCors`, `authenticate`, a verified-tenant/auth-tenant matcher, and `requirePermission({resource, action})` on every protected route.
  - Build service inputs with `tenantId: req.tenant.id`, never from request body, query, or headers.
  - Validate request bodies with strict allow-lists.
- Modify `backend/src/routes/index.js` to mount the new RBAC router below tenant resolution.
- Modify `backend/src/modules/rbac/role.service.js` and/or `backend/src/modules/rbac/permission.service.js` only if the team requires actor authorization checks inside the services instead of relying on route middleware. Currently services do not check the caller's permission; they trust their caller to do so.

### Provisioning and seeding

- If RBAC seeding must be part of provisioning, modify `database/src/database/registration.js` and/or `backend/src/provision-worker.js`.
- Important: Rojin `createRbacStorage` `verifyBinding()` requires tenant `status: 'active'`. Seeding through it while the tenant is still `provisioning` fails with `TENANT_SCOPE_VIOLATION`.
- Therefore either:
  - keep lazy seeding after activation and add a real test for seeding failure/retry, or
  - add an approved provisioning-state binding in `database/src/repositories/rbac-storage.js` and run seeding before `activate_tenant`.

## 4. Required integration sequence

1. **Merge or port Rojin `8d0c85f` into `main`.**
   - Verify `database/src/index.js` exports all RBAC factories.
   - Verify `authModelDefinitions` contains `Membership`, `Session`, `Role`, `Permission`, and `RolePermission`.
   - Run the database RBAC integration tests against a replica set.
2. **Choose one persistence path.**
   - Native Rojin repositories through `createRbacRepositoryProvider`, or
   - Refactored review adapter wired through injected provider.
   - Do not keep two connection managers.
3. **Fix the adapter defects if the adapter path is chosen.**
   - Fix `toStringId` to preserve `Date` values and only convert ObjectIds/arrays/plain objects.
   - Fix role delete and soft-deleted role lookup through `roleService`.
   - Accept an explicit real `masterConnection` (or use the same master singleton) instead of expecting `master.connection`.
   - Initialize storage once per tenant/provider, not on every permission check.
   - Expose lifecycle cleanup and remove duplicate connection pools.
   - Map every storage error code to the approved `ServiceError`/HTTP status contract.
4. **Wire the provider in `backend/src/tenant-integration.js`.**
   - Build provider after master connection opens.
   - Include RBAC model definitions.
   - Verify `appRuntime.getTenantContainer()` exposes `permissionService` and `roleService` only when complete.
   - Ensure shutdown stops new RBAC work, closes all tenant connections owned by the provider, then closes the master connection.
5. **Wire RBAC routes and middleware.**
   - Mount `requirePermission` on every RBAC endpoint.
   - Bind `tenantId` from `req.tenant.id` and reject client-supplied `tenantId`/role fields.
   - Add role create/update/delete/assign-permission/remove-permission and membership assign-role endpoints.
6. **Add real integration tests before exposing routes.**
   - Use a replica set. Run real startup, login, RBAC HTTP requests, and shutdown cleanup.
7. **Only then expose the API and integrate frontend controls.**
   - Frontend permission controls remain presentation only; backend middleware remains the authority.

## 5. Security risks

### Current enforcement

- **No production RBAC route is protected by `requirePermission()`** because no RBAC route exists. The permission middleware is not mounted in `routes/index.js`.
- `roleService` and `permissionService` exist in the container when a provider exists, but no route calls them.
- `PATCH /api/v1/tenant/frontend-origin` uses `authenticate`, `matchAuthenticatedTenant`, and `requireRole(OWNER, ADMIN)`. That is role-based protection, not permission-matrix protection.
- `authService.getPrincipal()` reads the current role from the tenant membership record (`current(tenantId, userId)`), not from an asserted role claim. `permissionService.evaluate()` re-reads membership and role, then rechecks membership after grant reads. This is a good fail-closed design.
- `requirePermission()` checks `auth.tenantId === req.tenant.id`, rejects missing tenant/auth, and denies cross-tenant principals.

### Privilege escalation risk

- `roleService.assignRole()` does not check the actor's permission. It accepts `tenantId`, `userId`, `roleKey`, and `expectedRole` and enforces only target-role and membership rules.
- If a route is later added without `requirePermission({resource:'roles', action:'assign'})`, any authenticated caller who can invoke the route can assign roles.
- The service protects `owner` from assignment and prevents modifying owner membership. It does not prevent self-assignment to `admin`/`manager`/other active roles if the caller has access to the route.
- `admin` currently has all 20 permissions, including `roles.assign`. The team must approve whether admin-to-admin assignment is allowed.
- `roleService.operation()` requires `tenantId` in its input. If a route spreads request body after setting `tenantId`, a client could try to supply another tenant's ID. The route must construct inputs from verified `req.tenant.id` only and reject unknown fields.

### Tenant isolation and suspended tenants

- Application layers generally fail closed for suspended tenants:
  - `tenantService.getActiveTenant()` rejects inactive tenants.
  - `resolveTenantAssignment()` requires `status: 'active'`.
  - Auth `current()` requires active membership.
  - Rojin `verifyBinding()` requires active tenant status and matching `_internal.database`.
  - `permissionService.evaluate()` rejects inactive role/membership and unknown permission pairs.
- This is verified by code inspection and fake-provider tests. It is **not** verified by a real HTTP + authenticated + MongoDB RBAC test because no RBAC route exists.
- Adapter `resolveTenantAssignment` checks vendor tenant status during provider resolution. Rojin `storage.read/write` also checks the master tenant binding on each operation, so a cached model connection does not bypass a later suspension.

### Frontend checks

- Frontend permission checks cannot be trusted as a security boundary. They may hide controls, but every backend RBAC route must call `requirePermission()`.
- Currently the backend has no RBAC route to enforce. Do not release frontend role/permission controls until backend routes and tests exist.

### Existing test regression

Focused command run during this audit:

```bash
cd backend
node --test tests/rbac.test.js tests/rbac-runtime.test.js \
  tests/permission.middleware.test.js tests/authorization.middleware.test.js \
  integration/rbac-middleware.js
```

Observed result:

- 94 tests total
- 92 passed
- 2 failed in `backend/tests/rbac-runtime.test.js`:
  - `production refuses absent, incomplete or malformed RBAC dependencies`
  - `tenant-only test configuration omits both services and partial wiring fails closed`

The failures match the pre-existing working-tree change in `backend/src/modules/rbac/repositories.js` that defers RBAC dependency validation from container build to first use. Those two tests assert fail-fast behavior at build time. This is a readiness blocker until the validation policy and tests agree.

## 6. Missing tests

The following tests must exist before integration approval:

### A. Real authenticated RBAC API tests

- Start the real Express app and server lifecycle against a real replica set.
- Create real tenants and master tenant records.
- Login through `/api/v1/auth/login` and use the returned access token.
- Call RBAC HTTP routes with the real hostname for the tenant.
- Verify allow and deny decisions for `owner`, `admin`, `manager`, `viewer`, and `member`.
- Verify missing token -> 401; wrong tenant -> 403; operation without permission -> 403; success -> 200/201.

### B. Role creation and assignment tests

- Create custom role through the API.
- Verify duplicate key -> 409, invalid key/name -> 400, system role key -> 403.
- Update role with correct and stale expectedRevision (`200`, then `409`).
- Delete custom role; verify **real adapter/service deletion succeeds** and returns a valid `Date` `deletedAt`.
- Verify deleting a role in use by active or suspended membership -> `ROLE_IN_USE`.
- Assign a custom role to a user; verify immediate permission change.
- Verify assigning `owner` or changing owner membership -> `ROLE_PROTECTED`.
- Verify self-assignment and admin-to-admin assignment behavior explicitly.

### C. Permission enforcement tests

- Verify every RBAC route calls `requirePermission` with the correct `{resource, action}`.
- Add custom role permissions and remove them; verify allow/deny flips immediately.
- Verify stale access token after role demotion is denied on the next request.
- Verify permission service failure returns 500 without leaking driver details.

### D. Cross-tenant rejection tests

- Token for tenant A on tenant B hostname -> 401/403.
- Body/query/header `tenantId` spoof attempts -> rejected or ignored; never access tenant B storage.
- Role ID or permission ID from tenant A used in tenant B -> not found/rejected.
- Verify no data leakage in responses.

### E. Suspended tenant rejection tests

- Suspend tenant in master while token/provider is cached.
- Verify auth/me and RBAC operations fail closed.
- Verify write-fence rejects write operations.
- Verify read operations do not return tenant data after suspension.

### F. Provisioning and seeding failure tests

- New tenant provisioning fails at identity, tenant creation, database assignment, or membership step; verify tenant remains `provisioning`, never `active`.
- Membership creation failure after database assignment does not activate tenant.
- RBAC seeding failure: verify failure is returned, no partial role/grant data is committed, cache is cleared, and retry succeeds.
- Concurrent seeding for two tenants and for the same tenant does not create duplicates or leave stuck cache entries.
- Verify seeding does not run while tenant is still `provisioning` unless an approved change allows that status.
- Verify activation failure does not leave a partially usable role/membership state.

### G. Connection cleanup tests

- Real startup with auth + RBAC + two tenants; capture all Mongoose connections.
- Shutdown in order: stop accepting new connections, drain HTTP, close tenant connections, close master.
- Verify every tenant connection owned by both auth and RBAC is closed.
- Verify repeated shutdown is safe and no duplicate pools exist.
- Verify failed connection cleanup is reported through lifecycle cleanup failures.

### H. Existing authentication regression tests

- Run the existing real MongoDB auth live test (`backend/integration/auth-live.js`) against the same merged database package.
- Verify login, register policy, refresh rotation, logout, logout-all, `/auth/me`, and frontend-origin flows still pass after Rojin's `membership.repository.js` changes.
- Re-run the full backend and database suites.
- Fix or explicitly approve the 2 failing RBAC runtime tests before merging.

### I. Adapter-specific regression tests

- Test `roleService.delete()` with the real adapter and real MongoDB; assert `result.data.deletedAt` is a `Date` and refresh/find after delete returns `ROLE_NOT_FOUND`.
- Test `roleService.findById()` and `roleService.findByKey()` on a soft-deleted role.
- Test adapter via `createServices()` and `scoped()`, not only direct repository calls.
- Test adapter through `runtimeRbacProvider` injected path with real `master` provider shape (no `master.connection`).
- Test `storage.initialize()` is not run on every request; count transactions/fence writes.
- Test adapter shutdown closes all connections it owns.
- Test error status mapping for every storage code through middleware/HTTP.

## 7. Blockers and severity

| ID | Severity | Blocker | Evidence / required action |
|---|---|---|---|
| B1 | **Critical** | Rojin `8d0c85f` RBAC implementation is not in `main`. | `git branch --contains 8d0c85f` shows only `Rojin`; current `database/src/index.js` exports no RBAC models/repos; `authModelDefinitions` has only Membership and Session. Merge/port before integration. |
| B2 | **Critical** | Adapter is not wired into application code. | No production import of `review/rbac-adapter/rojin-storage-adapter.js`; `start.js` passes no provider by default; `tenant-integration.js` only passes through an optional injected provider. |
| B3 | **Critical** | No RBAC HTTP API and no mounted `requirePermission`. | `backend/src/routes` has no RBAC router; `grep requirePermission` finds only definition and tests. Services are unreachable in production HTTP. |
| B4 | **High** | Adapter master dependency mismatch. | Adapter reads `master.connection`; real `createMasterDatabaseProvider()` returns no `connection`. Extracted snapshot's `rbac-storage`/`master-connection` are separate module copies from production `database/src`; its fallback singleton is not connected by the app. |
| B5 | **High** | Adapter `toStringId()` corrupts `Date` fields. | `toStringId` recursively converts non-ObjectId objects; `Date` has no enumerable properties and becomes `{}`. `records.role()` requires `deletedAt instanceof Date`, so service delete and soft-deleted lookup fail. |
| B6 | **High** | Duplicate tenant connection pools and shutdown leak. | Adapter calls `mongoose.createConnection` directly and caches per provider instance. Application shutdown closes only `provider.closeAll()` from `createTenantDatabaseProvider`; runtime `bind()` discards repos `close()`. |
| B7 | **High** | Existing focused RBAC runtime tests fail. | 92/94 pass; 2 fail because working-tree `backend/src/modules/rbac/repositories.js` defers dependency validation. Must restore fail-fast policy or update tests with approval. |
| B8 | **High** | Service-level privilege escalation if routes are added without permission middleware. | `roleService.assignRole`, `assignPermissions`, `update`, `delete` do not check actor permissions; they trust the caller. Every route must call `requirePermission` and bind tenant from `req.tenant.id`. |
| B9 | **Medium** | Adapter initializes storage on every provider resolution. | `createRojinRbacProvider` calls `storage.initialize({tenantId})` every time provider is invoked; this runs a seed/fence transaction per RBAC evaluation. Cache initialization once or rely on lazy seed. |
| B10 | **Medium** | RBAC seeding is not part of provisioning and has no failure/retry test. | `registration.js` activates tenant after membership, but no RBAC seed step exists. Rojin `verifyBinding` requires `status:'active'`, so seeding during provisioning currently fails. Tenant can be active with RBAC unavailable until first write succeeds. |
| B11 | **Medium** | Error mapping is incomplete at adapter boundary. | Rojin storage errors are raw code errors; outer runtime `bind()` maps known codes, but adapter's own unknown/configuration errors are not consistently mapped and adapter direct calls expose raw codes. |
| B12 | **Medium** | Integration test coverage is adapter-only. | Existing real-Mongo test calls adapter repositories directly. No test covers `createServices`, `roleService`, `permissionService`, auth middleware, HTTP routes, provisioning, or lifecycle shutdown. |

## 8. Final recommendation

**NOT READY.**

Do not integrate the adapter into application code or expose RBAC endpoints yet.

Minimum exit criteria for a later **CONDITIONALLY READY** assessment:

1. Merge/port `8d0c85f` and prove the production database package exports complete RBAC persistence and model definitions.
2. Choose native Rojin repositories or a fixed adapter with one tenant connection lifecycle; remove duplicate pools and expose shutdown cleanup.
3. Fix `toStringId`/Date handling and prove role delete works through `roleService` with real MongoDB.
4. Wire provider construction in `tenant-integration.js`, pass real master connection, include RBAC definitions, and cover shutdown/drain.
5. Add RBAC routes with `requirePermission` and server-derived tenant IDs; test self-assignment and admin assignment policy.
6. Restore a green test suite, including the 2 failing runtime tests.
7. Add the real authenticated RBAC API tests listed in section 6, including cross-tenant, suspended tenant, provisioning/seeding failure, connection cleanup, and auth regression tests.
8. Confirm successful retry after seeding failure and verify failed provisioning cannot activate a tenant.

No application source file was changed by this audit. This report is the only file added by this audit, inside `review/rbac-adapter/`. Existing working-tree modifications were left untouched.
