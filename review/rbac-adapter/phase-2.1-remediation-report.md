# Phase 2.1 — Acceptance Condition Remediation Report

**Scope:** Phase 2.1 only. The four conditions in `review/rbac-adapter/phase-2-final-acceptance.md` were addressed. No merge, commit, push, rebase, reset, branch switch, frontend change, or Phase 3 route was performed.

**Status:** Remediation complete; ready for review. The two pre-existing `backend/tests/rbac-runtime.test.js` failures remain unchanged as required.

---

## 1. Files changed

### Application/configuration files

- `backend/src/modules/rbac/rojin-storage-adapter.js`
  - Revalidates the current tenant mode/status and database binding before serving an initialization cache entry.
  - Uses a cache key of `tenantId:dbName`, prunes stale entries for the same tenant, and evicts failures.
  - Coordinates concurrent resolution per mode/tenant and accepts an optional `isDraining` callback.
  - Rejects initialization before, during, and after resolution/seeding when draining; a pending initialization is not cached as success after shutdown begins.
- `backend/src/tenant-integration.js`
  - Selects the production RBAC adapter explicitly when `createRbacStorage` is available.
  - Fails closed with `RBAC_CONFIGURATION_ERROR` when production lacks `createRbacStorage`, when the raw tenant provider lacks `getTenantModels`, or when the legacy native repository path would otherwise be used without explicit test opt-in.
  - Passes `isDraining: () => draining` to the adapter.
  - Adds explicit `createDatabaseHooks(..., options)` opt-in `{ allowLegacyRbac: true }` for test fixtures only. No environment variable or CLI option exposes this switch to production startup.
  - Preserves the pre-existing frontend-origin hunk in this file.
- `backend/tests/fixtures/rbac-runtime.js`
  - Passes `{ allowLegacyRbac: true }` explicitly by default for existing in-memory runtime fixture tests; tests can override it with `{ allowLegacyRbac: false }`.

### Tests added/updated

- `review/rbac-adapter/rojin-storage-adapter.test.js` — expanded from 13 to 26 focused adapter tests.
- `backend/tests/rbac-production-composition.test.js` — new production composition/fail-closed tests (6 tests).
- `review/rbac-adapter/rbac-provisioning.integration.test.js` — new real replica-set provisioning lifecycle integration test (1 test with success, failure, recovery, isolation, duplicate protection, and cleanup phases).
- `review/rbac-adapter/phase-2.1-remediation-report.md` — this report.

### Legacy functionality

`backend/src/modules/rbac/repositories.js` was **not modified**. Its pre-existing deferred-validation state and the two known runtime test failures remain intact. Legacy native RBAC remains available only through the explicit `allowLegacyRbac` test option or an injected `rbacRepositoryProvider`.

---

## 2. Coverage mapping — previous 58-test behaviors to restored coverage

The previous suite was written for the obsolete review-only adapter that owned Mongoose connections. Seven connection-lifecycle tests were intentionally replaced by ownership/lifecycle tests, and remaining behaviors were restored with focused assertions. The restored suite has 26 tests, not 58; no test was added solely to reach a count.

| Previous behavior group (audit table) | Restored / retained coverage |
|---|---|
| Import paths resolve | Top-level requires in `rojin-storage-adapter.test.js` import the production adapter through the review re-export; real integration imports production code directly. |
| `mapError` code mapping (11 cases) | `mapError maps documented codes and hides unknown driver failures`; `storage and callback errors are mapped safely at the adapter boundary`; `provider resolution and initialization failures are mapped and not cached`. |
| Provider creation validation (missing mongoose/URI/storage, now explicit dependencies) | `provider configuration requires explicit active masterConnection and application provider`; `production adapter does not create or close connections and has no master.connection reference`; real integration uses actual providers; composition tests cover missing `createRbacStorage`, missing `getTenantModels`, and missing master connection. |
| Tenant connection readiness, rejection, model registration, cleanup (4 old tests) | Replaced by ownership tests (`production adapter does not create or close connections...`), real adapter integration lifecycle, 49 tenant lifecycle tests, and 56 shutdown lifecycle tests. |
| Role create/find/`findByKey`/`findAll`, update revision, wrong revision, soft delete, owner/admin protection | `role create/find/update/delete use string IDs and tenantIsolation is preserved`; `soft-deleted roles preserve deletedAt Date and revision through adapter conversion`; `role repository protects system roles, blocks in-use deletion, and rejects revisions`; real integration subtest 3. |
| Permission `findByKey`, `findByResourceAndAction`, `findAll`, `findByIds`, empty/invalid/duplicate IDs | `permission repository covers all read methods and input validation`; real integration uses `findByKey`. |
| RolePermission `findPermissionsByRoleId`, assign conflict, remove permission | `permission assignment and removal use write fence, revisions, and grants`; real integration covers grants; adapter unit covers revision conflict, missing permission, duplicate/empty IDs, repeated assignment, and removal. |
| Membership `updateRole` write-fenced write and owner protection | `membership repository reads members and enforces role update protections` covers find methods, owner target protection, owner role assignment protection, missing membership, compare-and-set conflict, missing role, input validation, and success; real integration covers success. |
| ObjectId invalid length/non-hex validation | `ObjectId conversion accepts strings and ObjectIds and rejects invalid values`; `toStringId preserves Dates, BSON values, null/undefined, and nested documents`; unit CRUD round trips. |
| Cross-tenant mismatch and independent provider isolation | `role create/find/update/delete...` tenant mismatch; `concurrent initialization for different tenants remains independent`; real integration subtests 4 and 6; provisioning integration isolation phase. |
| Mutations use `storage.write` | `adapter routes reads and mutations through read/write storage operations`; write-count assertions in role protection, permission assignment/removal, and membership tests. Real persistence test covers write-fence token advancement. |
| Read operations use `storage.read` | `initialization is explicit...`; `ordinary permission repository evaluation...`; `adapter routes reads and mutations...` asserts read counts for find methods. |
| Persistence across separate calls | Real adapter integration subtest 3 and provisioning integration. |
| Return shape `{ ok: true, data }` for every method | Adapter tests assert `result.ok` / `result.data` across role, permission, role-permission, membership, initialization, and real integration paths. |
| `tenantId` attached for scoped compatibility | `toStringId`/unit rows, role/permission/membership tests, real integration rows, and `scoped compatibility works with adapter repositories and tenant checks`. |
| `scoped()` end-to-end and `checkScope()` compatibility | `scoped compatibility works with adapter repositories and tenant checks` calls real `scoped(adapter, tenantId)`, checks row `tenantId` and Date preservation, and rejects invalid scope. |
| Concurrent same-tenant initialization shares one seed | `concurrent initialization shares one seeding operation`; real integration subtest 1 uses two adapter instances concurrently and verifies exact seed counts. |
| Independent different-tenant initialization | `concurrent initialization for different tenants remains independent`; real integration subtest 4; provisioning integration isolation. |
| Cache isolation for two providers with same dbName | Obsolete as an adapter connection cache; connection isolation is covered by tenant lifecycle tests and real integration. |
| `closeAll` closes all connections and repeated calls safe (2 old tests) | Obsolete adapter ownership; covered by tenant lifecycle tests, `server.lifecycle.test.js`, and real integration drain/shutdown subtest. |
| Transaction failure propagates as `DATABASE_OPERATION_FAILED` | `storage and callback errors are mapped safely...`; `provider resolution and initialization failures...`; `initialization result verification failure is evicted and retryable`; provisioning integration injects a real storage initialization failure, expects mapped `DATABASE_OPERATION_FAILED` 503, and verifies no roles/permissions were seeded. |
| Failed initialization does not poison cache | `failed initialization is evicted and retryable`; `initialization result verification failure is evicted and retryable`; real provisioning failure/recovery phase. |

### Additional Phase 2.1 coverage not in the old suite

- `cache revalidates suspended tenants and does not return stale success`
- `cache separates provisioning and active authorization without duplicate seed`
- `database assignment changes invalidate cached initialization`
- `shutdown during pending initialization rejects and does not cache success`
- `provider resolution and initialization failures are mapped and not cached`
- Production composition fail-closed tests and adapter-only selection test in `backend/tests/rbac-production-composition.test.js`
- Real `initialize_rbac -> activate_tenant` provisioning/recovery integration test

---

## 3. Initialization cache design

Location: `backend/src/modules/rbac/rojin-storage-adapter.js`.

### Design

1. **Validate before cache lookup.** Every `initialize({ tenantId })` or `initializeForProvisioning({ tenantId })` call first resolves the current tenant state through `resolveTenantAssignment` (active mode) or `resolveProvisioningTenant` (provisioning mode), then validates and resolves current tenant models through the application provider. A cached success is never returned without this current validation.
2. **Mode is checked by the resolver, not hidden in the cache key.** Active mode requires `status === 'active'`; provisioning mode requires `status === 'provisioning'`. Therefore provisioning-to-active calls reject while the tenant is still provisioning, and after activation they revalidate as active before consulting the cache.
3. **Safe cache identity.** Successful initialization entries are keyed by `tenantId + ':' + tenant._internal.database`. If the current database assignment changes, the new key misses the old entry; stale entries for the same `tenantId` and a different database are pruned.
4. **No duplicate seeding.** For the same tenant/database binding, a valid cached promise is returned after current validation. Provisioning seeding followed by active validation for the same binding reuses the successful seed result without another `storage.initialize` call.
5. **Concurrent initialization.** In-flight binding resolution is shared per mode and `tenantId` in `resolutions`, and in-flight initialization is shared per `tenantId:dbName` in `initializations`. Failures are evicted from both maps. Adapter repositories still use `autoSeed: false`.
6. **Draining/shutdown.** `isDraining` is checked before resolution, after resolution, before creating/using storage, before `storage.initialize`, and after seeding completes. `tenant-integration.js` passes `isDraining: () => draining`. A pending initialization that completes after drain starts is rejected with mapped `DATABASE_OPERATION_FAILED` (503) and its cache entry is evicted. If a cached entry exists while draining, both initialization and provider resolution reject.
7. **Failed initialization and retry.** Rejections evict the failed entry, so a later retry after transient failure or shutdown can seed again. No failed success is retained.

### Cache test results

- Suspended tenant after cached success: request rejected with `TENANT_SCOPE_VIOLATION` (403), no cached success returned; after reactivation, cached success is reused without another seed.
- Provisioning success followed by active call before activation: rejected; after activation, active call returns the seeded result without another seed.
- Database reassignment: new database binding triggers a new storage initialization and uses the new database's models.
- Pending shutdown: initialization started before drain is rejected after drain starts, not cached, and can be retried after drain ends.
- Provider failure/initialization-result failure: mapped safely and evicted; retry succeeds.

---

## 4. Production composition changes

Location: `backend/src/tenant-integration.js`, `createDatabaseHooks`.

- The adapter is constructed explicitly when `database.createRbacStorage` is present and no injected provider overrides it.
- Production (`config.isProduction`) fails closed with branded `RBAC_CONFIGURATION_ERROR` (500) when:
  - `database.createRbacStorage` is missing;
  - the application tenant provider lacks `getTenantModels`;
  - master connection/provider dependency validation fails in the adapter;
  - legacy native RBAC would be targeted without explicit test opt-in.
- Legacy native RBAC is intentionally retained for compatibility. It is only selected when:
  - a caller explicitly injects `rbacRepositoryProvider`, or
  - `createDatabaseHooks` is called with `{ allowLegacyRbac: true }` (used by the in-memory test fixture).
- When both `createRbacStorage` and legacy repository factories exist, the adapter path is selected and legacy factory calls remain zero; `permissionService` and `roleService` are exposed from the adapter path.
- `isDraining` is wired from the existing container drain state to the adapter.
- `provision-worker.js` already supplied the production adapter to registration; it remains unchanged by Phase 2.1 and continues to use `initializeForProvisioning` with application-owned manager/master cleanup.

### Composition tests

`backend/tests/rbac-production-composition.test.js` (6 passing):
- missing `createRbacStorage` in production fails fast and does not call legacy factories;
- missing `getTenantModels` fails fast before storage creation;
- missing/inactive master connection fails fast at adapter construction;
- valid production dependencies build the adapter container;
- production with both adapter and legacy dependencies selects the adapter only (zero legacy calls, permission/role services present);
- explicit `allowLegacyRbac: true` fixture configuration works, while `allowLegacyRbac: false` fails closed.

---

## 5. Real provisioning integration results

File: `review/rbac-adapter/rbac-provisioning.integration.test.js`.

Uses:
- real MongoDB 9.0.9 replica set `tenantos-rs` on `127.0.0.1:27019` (temporary, removed after run);
- real `database/src` master/tenant providers and repositories;
- real production `createRojinRbacProvider` adapter;
- real `createRegistrationService` with `initializeRbac` wired to `adapter.initializeForProvisioning`;
- no mocked registration step sequence.

Test phases and verified assertions:
1. **Success:** new-tenant registration completes with steps `create_identity -> create_tenant -> assign_database -> create_membership -> initialize_rbac -> activate_tenant`; all steps completed; tenant becomes active; exact seed counts 5 roles, 20 permissions, 50 grants, 1 membership.
2. **Duplicate initialization protection / no duplicate seeds:** repeated completed registration returns same operation/tenant and does not call `initializeRbac` again; a fresh adapter simulating restart initializes the active tenant without changing seed counts.
3. **RBAC initialization failure:** injected storage initialize failure passes through the real adapter and maps to `DATABASE_OPERATION_FAILED` (503); registration marks `initialize_rbac` failed, `activate_tenant` remains pending, operation status is failed, tenant remains `provisioning` (not active), and the tenant database has 0 roles/permissions.
4. **Retry after failure / restart recovery:** a new registration service and adapter recover the failed operation via `recoverPendingRegistrations`; `initialize_rbac` completes before activation; tenant becomes active; exact seed counts are restored with no duplicate identity/tenant/membership rows.
5. **Tenant isolation:** both registered tenants initialize independently; a custom role created in the first tenant is absent from the recovered tenant's database and repository results.
6. **Shutdown and cleanup:** tenant provider closes, master closes (`readyState === 0`), and all created tenant/master databases are dropped. After cleanup the test verifies each created database no longer exists.

Actual result: **1 pass, 0 fail**; exit 0.

---

## 6. Verification commands and exact results

Temporary replica set: MongoDB 9.0.9, replica set `tenantos-rs`, `127.0.0.1:27019`; initialized with `review/rbac-adapter/init-replica-set.cjs`; stopped and temporary data/log removed after tests.

| Check | Command | Result |
|---|---|---|
| Restored adapter unit suite | `node --test review/rbac-adapter/rojin-storage-adapter.test.js` | **26 pass, 0 fail**; exit 0 |
| Database unit suite | `cd database && node --test tests/database/*.test.js` | **541 pass, 0 fail**; exit 0 |
| Real adapter integration | `TENANTOS_TEST_MONGODB_RS_URI='mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true' node --test review/rbac-adapter/rojin-real-mongodb.integration.test.js` | **7 pass, 0 fail**; exit 0 |
| Real provisioning + persistence integration | `TENANTOS_TEST_MONGODB_RS_URI='mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true' node --test review/rbac-adapter/rbac-provisioning.integration.test.js database/tests/integration/rbac-persistence.integration.test.js` | **2 pass, 0 fail** (1 provisioning, 1 persistence); exit 0 |
| Tenant lifecycle tests | `cd database && node --test tests/database/tenant-connection-manager.lifecycle.test.js tests/database/tenant-connection-manager.test.js tests/database/tenant-database-provider.test.js tests/database/master-connection.test.js` | **49 pass, 0 fail**; exit 0 |
| Shutdown lifecycle tests | `node --test backend/tests/server.lifecycle.test.js` | **56 pass, 0 fail**; exit 0 |
| Production composition tests | `node --test backend/tests/rbac-production-composition.test.js` | **6 pass, 0 fail**; exit 0 |
| Backend regression set including composition tests | `node --test backend/tests/rbac-runtime.test.js backend/tests/rbac.test.js backend/tests/permission.middleware.test.js backend/tests/authorization.middleware.test.js backend/integration/rbac-middleware.js backend/tests/tenant-integration.test.js backend/tests/services.test.js backend/tests/rbac-production-composition.test.js` | **130 total, 128 pass, 2 fail**; exit 1 — only the two known pre-existing `rbac-runtime.test.js:79` and `:88` failures |
| Diff whitespace check | `git diff --check` | exit 0 |

The two known failures remain:
- `backend/tests/rbac-runtime.test.js:79` — `production refuses absent, incomplete or malformed RBAC dependencies`
- `backend/tests/rbac-runtime.test.js:88` — `tenant-only test configuration omits both services and partial wiring fails closed`

They remain caused by the pre-existing deferred-validation state in `backend/src/modules/rbac/repositories.js` and were not changed or hidden.

### Additional non-required observation

An additional checkout check of `backend/tests/auth-storage.test.js` and `backend/tests/auth.test.js` (`37 total, 36 pass, 1 fail`) shows one failure at `backend/tests/auth.test.js:183` (`runtime principal checks live role, membership, account, scope and outages`) associated with the pre-existing working-tree change in `backend/src/modules/auth/auth.service.js`; that file and its test were not modified by Phase 2.1.

---

## 7. Remaining blockers / follow-up items

The four Phase 2 acceptance conditions are addressed. The following items remain outside Phase 2.1 scope and still require separate approval/design:

1. **Old five-step provisioning operations:** operations created before `initialize_rbac` was added still need migration or explicit failure recovery before they can activate through the new worker.
2. **Existing active tenants:** there is no operator/CLI path yet to call `adapter.initialize({ tenantId })` for tenants provisioned before Phase 2.
3. **Provisioning-state binding policy:** `allowProvisioning: true` permits seed binding for `provisioning` status; this still needs security/architecture approval.
4. **Existing-tenant member registration:** already-active tenant member registration does not initialize RBAC for a legacy uninitialized tenant.
5. **Legacy native repository path:** retained with its pre-existing deferred validation, implicit master-connection fallback, and two known failing runtime tests; production composition now fails closed before it unless explicitly opted in for tests.
6. **Pre-existing auth tests/service change:** unrelated `auth.service.js` working-tree behavior remains as provided; not changed here.
7. **Phase 3:** RBAC authorization routes, actor authorization, and full authenticated HTTP integration tests are not implemented by design.

---

## 8. Git state

- Branch: `main`
- HEAD: `deff7cd6c90ee746e5b802ed3cf9eea1b1368a27`
- No merge, commit, push, rebase, reset, or branch switch was performed.
- `git diff --check`: exit 0.
- Pre-existing modified files preserved unchanged, including `backend/src/middleware/tenant-cors.middleware.js`, `backend/src/modules/auth/auth.service.js`, `backend/src/modules/rbac/repositories.js`, `backend/src/modules/tenant/tenant.service.js`, `backend/src/tenant-integration.js` pre-existing origin hunk, and pre-existing frontend-origin tests.
- Phase 2.1 new untracked files: `backend/tests/rbac-production-composition.test.js`, `review/rbac-adapter/rbac-provisioning.integration.test.js`, and this report (within existing untracked `review/` tree).
- Temporary replica-set process/files were stopped and removed; no test databases were left behind.
