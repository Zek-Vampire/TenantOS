# Phase 2.1 Final Acceptance Audit

**Audited report:** `review/rbac-adapter/phase-2.1-remediation-report.md`  
**Audit date:** 2026-12-28  
**Audit type:** Independent code inspection and test rerun. No source files or Git history were modified. Only this report was added.

## 1. Verdict

**CONDITIONALLY ACCEPTED.**

The four Phase 2 remediation areas are substantially implemented and independently reproduced:
- adapter tests expanded from 13 to 26 focused tests with the prior coverage gaps restored;
- initialization caching revalidates tenant mode/status and database binding before cache use, evicts failures, and coordinates draining/shutdown;
- production composition fails closed when `createRbacStorage`, the tenant provider interface, or the master connection is missing;
- a real replica-set provisioning test runs the actual registration service and production adapter through `initialize_rbac -> activate_tenant`, failure, retry recovery, isolation, and cleanup.

One production safeguard condition remains: `allowLegacyRbac: true` is accepted even when `config.isProduction === true`. It therefore bypasses all production adapter/fail-closed checks when passed. The standard `backend/src/start.js` startup path does not pass the option, and no environment variable or CLI flag exposes it. However, the safeguard is enforced only by caller convention, not by code. The test fixture itself uses production config with this option enabled (`backend/tests/fixtures/rbac-runtime.js:65`). A direct production caller could accidentally re-enable the legacy lazy-seeding path.

---

## 2. Adapter coverage review

### 2.1 Available comparison basis

The original 58-test review adapter file is not present in the working tree or snapshot directory; the available historical evidence is the behavior table in `review/rbac-adapter/phase-2-final-acceptance.md` and the Phase 2 report. Comparison below uses that table plus inspection of the current 26-test file.

### 2.2 Coverage result

| Previous behavior group | Current coverage | Audit result |
|---|---|---|
| Import paths resolve | `rojin-storage-adapter.js` re-exports the production adapter; unit and real tests load it. | Covered |
| `mapError` mapping and safe hiding | `mapError maps documented codes...`; storage/callback error test; provider failure test. | Covered |
| Provider dependency validation | Explicit active master connection, provider, storage factory, master name validation; composition tests for missing production dependencies. | Covered |
| Old adapter-owned connection readiness/rejection/model/cleanup tests (7 obsolete tests) | Intentionally obsolete because ownership moved to the application providers. Replaced by adapter ownership assertion, real provider integration, 49 tenant lifecycle tests, and 56 shutdown tests. | Replaced correctly |
| Role CRUD, find methods, revisions, soft delete, system-role protection, owner/admin protection, role-in-use deletion | Unit role CRUD, soft-delete, protection/in-use/revision tests; real integration CRUD/grant/membership test. | Covered |
| Permission read methods, invalid/duplicate IDs | Permission repository method test covers `findByKey`, `findByResourceAndAction`, `findAll`, `findByIds`, ObjectId input, missing/duplicate/empty IDs, and no-read validation. | Covered |
| Role-permission lookup, assignment conflict, removal | Assignment/removal test covers revision conflict, missing permission, duplicate/empty IDs, repeated assignment, atomic removal, missing permission removal, grant conversion. | Covered |
| Membership find methods, owner protection, role update | Membership test covers both find methods, owner target/owner role protection, missing membership, compare-and-set conflict, missing role, input validation, and success. | Covered |
| ObjectId conversion / Date and nested value preservation | Conversion and soft-delete tests cover ObjectIds, Dates, nested arrays/objects, null/undefined, Buffer, Decimal128, invalid IDs. | Covered |
| Cross-tenant mismatch and isolation | Tenant mismatch test, concurrent different-tenant initialization, real two-tenant test, provisioning isolation phase. | Covered |
| Explicit read/write storage routing | Read/write counter test plus write assertions in role-permission tests; real persistence tests exercise write fence. | Covered, with minor gaps below |
| `scoped()` and `checkScope()` compatibility | Real `scoped(adapter, tenantId)` call checks conversion and tenant ID; invalid scope rejects; runtime tests cover foreign-ID rejection. | Covered |
| Concurrent same-tenant initialization | Unit concurrent test with gate; real two-adapter concurrent seeding verifies exact seed counts. | Covered |
| Failed initialization cache eviction | Failed-init and invalid-result eviction tests; real provisioning failure/recovery. | Covered |
| Transaction failure mapping | Initialization storage failure mapping and storage read/callback failure mapping are tested; provisioning integration injects storage initialization failure. | Partly covered |
| Phase 2.1 cache/drain behaviors | Suspended tenant, provisioning-to-active, database reassignment, pending drain, provider failure. | Covered |

### 2.3 Residual coverage gaps / report inaccuracies

These do not invalidate the restored coverage, but they should be recorded:

1. **Write-operation failure mapping at the adapter boundary is not directly tested.** The fake storage factory defines `writeError`, but no test uses it. Read and initialization failure mapping are tested, and the real persistence tests exercise write behavior, but no adapter unit test injects a transaction/driver failure specifically through `storage.write`. The previous "transaction failure propagates as `DATABASE_OPERATION_FAILED`" behavior is therefore covered indirectly, not by a direct write-failure assertion.
2. **Closed master connection during a repository call and failed tenant connection during initialization are not directly tested at the adapter boundary.** Provider rejection, unknown error mapping, missing models, and storage failure are tested; connection lifecycle tests cover underlying connection behavior. The old audit's "closed master connection / failed tenant connection" gap is reduced but not eliminated at the adapter boundary.
3. **Report wording overstates some assertions.** The remediation report says membership tests include write-count assertions; the membership test does not assert `storage.calls.write`. Read/write routing is proven for role methods and role-permission mutations, not for every repository method.
4. **No meaningless test inflation observed.** The increase from 13 to 26 adds focused behavior checks, not filler. The lower count than 58 is justified by removal of obsolete adapter-owned connection tests and consolidation. No regression was found in adapter repository behavior.

---

## 3. Cache correctness review

### 3.1 Source verification

`backend/src/modules/rbac/rojin-storage-adapter.js`:
- `initializeInternal` validates tenant ID and draining state, resolves the current tenant and models through `resolveBinding(provisioning, tenantId)`, checks draining again, then computes `cacheKey = tenantId + ':' + tenant._internal.database`.
- Active and provisioning modes use separate resolvers: active requires `status === 'active'`; provisioning requires `status === 'provisioning'`. Mode is validated before cache lookup, so a cached provisioning success cannot be returned for an active request until the tenant is active. A cached active success also cannot be returned while the tenant is suspended.
- Reassignment to a new database produces a new cache key. Entries for the same tenant under a different database key are pruned.
- Concurrent resolution is shared by `mode:tenantId`; concurrent initialization is shared by `tenantId:dbName`. Rejected initialization promises are deleted from the cache by the rejection handler. Resolution promises remove themselves in `finally`.
- `isDraining` is checked before resolution, after resolution, before storage creation, before storage initialization, and after initialization completes. If drain begins while seeding is pending, the completed promise rejects with mapped `DATABASE_OPERATION_FAILED` and is evicted.
- Provider resolution still uses `loadActiveTenant` with current assignment/status validation and checks drain before and after resolution.

### 3.2 Cross-tenant and stale-success assessment

- Cache keys include both tenant ID and database name; no cross-tenant key collision was found.
- Provisioning success followed by active validation for the same database reuses the seed result without a second seed, which matches the P2 requirement to avoid unnecessary seeding.
- Suspended tenants reject before cache lookup, including when a prior success is cached.
- Database assignment changes cause a new initialization rather than returning the old database's success.
- Failure eviction and retry work in unit tests and in the real provisioning integration test.

### 3.3 Residual cache race (minor, non-blocking)

An initialization already in flight is not revalidated against tenant status or database assignment after `storage.initialize` completes; only draining is rechecked. If a tenant is suspended or reassigned while its seed is pending, the caller that started before the change can still receive the old initialization success. Future cache lookups revalidate and fail or reseed correctly, so this is not stale cache reuse or cross-tenant access. It is a narrow in-flight race, not a cache identity defect.

---

## 4. Production composition review

### 4.1 Default production behavior

`backend/src/tenant-integration.js:170-195`:
- With no injected provider and `allowLegacyRbac` not true:
  - production without `database.createRbacStorage` throws branded `RBAC_CONFIGURATION_ERROR` (500);
  - raw tenant provider without `getTenantModels` throws `RBAC_CONFIGURATION_ERROR` before storage creation;
  - adapter construction validates master repository, master database name, active explicit master connection, provider method, storage factory, and Mongoose ObjectId support;
  - when both `createRbacStorage` and legacy repository factories exist, the adapter is selected and legacy factory calls remain zero.
- `backend/src/start.js:35-37` passes only the six standard arguments; it does not expose or forward `allowLegacyRbac`.
- `backend/src/services.js` creates `permissionService` and `roleService` only from `repositories.rbacRepositoryProvider`; `runtimeRbacProvider` returns the injected wrapper branch before the legacy native branch. The wrapper binds tenant scope and drain checks. `permission.middleware.js` resolves the container's `permissionService`, so the service path uses the intended adapter.
- `backend/src/provision-worker.js` still constructs the production adapter directly and supplies `initializeForProvisioning` to registration, with manager-then-master cleanup.

### 4.2 `allowLegacyRbac` finding — condition

`backend/tests/fixtures/rbac-runtime.js` uses:
```js
createDatabaseHooks(database, settings, [], undefined, undefined, injected,
  { allowLegacyRbac: true, ...options });
```
where the fixture's `settings` comes from `loadBackendConfig({ NODE_ENV: 'production', ... })`. And `tenant-integration.js` does:
```js
if (rbacInjected === undefined && !allowLegacyRbac) {
  // production fail-closed checks and adapter selection
}
```
Thus:
- default production startup is fail-closed and cannot silently use legacy RBAC;
- no environment variable or CLI switch exposes `allowLegacyRbac`;
- **but** an explicit call with `config.isProduction === true` and `{ allowLegacyRbac: true }` bypasses the production checks and runs legacy native RBAC with lazy seeding/implicit master fallback.
- The option is therefore explicit rather than silent, but it is not mechanically restricted to test configuration.

**Condition:** Enforce that `allowLegacyRbac` cannot be used with production configuration (for example, reject `{ allowLegacyRbac: true }` when `config.isProduction` is true, or make the legacy fixture use an explicit non-production/test configuration and adapter-compatible test storage). Add a composition test proving production rejects the legacy opt-in. The existing standard production startup path is not currently affected.

### 4.3 Other composition findings

- `rbacRepositoryProvider` injection remains an intentional explicit test/auth seam. It is not reachable from the standard environment startup configuration; it is documented as explicit injection. It is a separate explicit bypass from `allowLegacyRbac`, but should remain understood as a code-level dependency-injection seam.
- `provision-worker.js` does not pass `isDraining`; the worker is short-lived and closes resources in `finally`. Pending initialization shutdown coordination is wired in the long-lived backend container, not the worker. This is not a Phase 2.1 condition because the worker owns its lifecycle and the adapter has no connection close responsibility.

---

## 5. Real provisioning integration review

File: `review/rbac-adapter/rbac-provisioning.integration.test.js`.

### 5.1 Real code and infrastructure

Confirmed:
- imports real `database/src/index.js`, real `createRegistrationService`, real `createMembershipRepository`, and the review re-export that points to the production adapter;
- creates a real MongoDB replica-set master connection and real tenant connection manager/provider/model registry;
- registers the real three-step auth/RBAC model set including `Role`, `Permission`, `RolePermission`, `Membership`;
- uses `database.createRbacStorage`, real master repositories, and real tenant models;
- does not mock the registration step sequence.

### 5.2 Covered lifecycle

The single test covers:
1. **Successful initialization and activation:** verifies exact six-step order with `initialize_rbac` before `activate_tenant`, all steps completed, active tenant, seed counts 5/20/50, and one membership.
2. **Duplicate initialization protection:** repeated completed registration returns the same operation/tenant and does not call `initializeRbac` again. A fresh adapter initializes the active tenant with unchanged seed counts. Because the fresh adapter reuses the same process/master client, storage seed caching is warm; the test proves no duplicate documents, while the persistence integration test separately covers repeated seeding safety and unique constraints.
3. **Failure:** a storage initialize failure is injected through a wrapper around the real storage factory, propagates through the real adapter as `DATABASE_OPERATION_FAILED` (503), leaves `initialize_rbac` failed and `activate_tenant` pending, marks the operation failed, keeps the tenant in `provisioning` (not active), and leaves zero roles/permissions in the tenant database.
4. **Retry/restart recovery:** a new registration service and adapter recover via explicit `recoverPendingRegistrations`; activation happens after RBAC completion; tenants become active with exact seed counts; identity and tenant creation counts remain one.
5. **Isolation:** both tenants initialize; a custom role created in the first tenant is absent from the recovered tenant's database and repository results.
6. **Shutdown and cleanup:** tenant provider closes, master closes (`readyState === 0`), and all created databases are dropped; after cleanup the test verifies each created database no longer exists.

Actual rerun: **1 pass, 0 fail**; exit 0. No blocker was found in the real provisioning requirement. The failure injection is a fault at the storage initialization boundary, not a partial mid-transaction crash inside MongoDB; the real persistence suite separately covers real transaction/write-fence/idempotency behavior.

---

## 6. Regression verification (independent rerun)

Temporary MongoDB 9.0.9 replica set `tenantos-rs` on `127.0.0.1:27019` was started, initialized with `review/rbac-adapter/init-replica-set.cjs`, and stopped/removed after the run.

| Suite | Command | Independent result |
|---|---|---|
| Adapter unit + composition | `node --test review/rbac-adapter/rojin-storage-adapter.test.js backend/tests/rbac-production-composition.test.js` | **32 pass, 0 fail**; exit 0 |
| Database unit | `cd database && node --test tests/database/*.test.js` | **541 pass, 0 fail**; exit 0 |
| Real adapter integration | `TENANTOS_TEST_MONGODB_RS_URI='mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true' node --test review/rbac-adapter/rojin-real-mongodb.integration.test.js` | **7 pass, 0 fail**; exit 0 |
| Real provisioning + RBAC persistence | `TENANTOS_TEST_MONGODB_RS_URI='mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true' node --test review/rbac-adapter/rbac-provisioning.integration.test.js database/tests/integration/rbac-persistence.integration.test.js` | **2 pass, 0 fail**; exit 0 |
| Tenant lifecycle | `cd database && node --test tests/database/tenant-connection-manager.lifecycle.test.js tests/database/tenant-connection-manager.test.js tests/database/tenant-database-provider.test.js tests/database/master-connection.test.js` | **49 pass, 0 fail**; exit 0 |
| Shutdown lifecycle | `node --test backend/tests/server.lifecycle.test.js` | **56 pass, 0 fail**; exit 0 |
| Backend regression set | `node --test backend/tests/rbac-runtime.test.js backend/tests/rbac.test.js backend/tests/permission.middleware.test.js backend/tests/authorization.middleware.test.js backend/integration/rbac-middleware.js backend/tests/tenant-integration.test.js backend/tests/services.test.js backend/tests/rbac-production-composition.test.js` | **130 total, 128 pass, 2 fail**; exit 1 |

### Known failures unchanged

The same two pre-existing `backend/tests/rbac-runtime.test.js` failures remain, with the same assertions and locations:
- line 79: `production refuses absent, incomplete or malformed RBAC dependencies`
- line 88: `tenant-only test configuration omits both services and partial wiring fails closed`

Both fail with "Missing expected exception" expecting `RBAC_CONFIGURATION_ERROR`, consistent with the pre-existing deferred-validation state in `backend/src/modules/rbac/repositories.js`. The test file was not modified.

Additional auth check: `node --test backend/tests/auth-storage.test.js backend/tests/auth.test.js` produced **37 total, 36 pass, 1 fail** at `backend/tests/auth.test.js:183`, associated with the pre-existing `backend/src/modules/auth/auth.service.js` working-tree change. It is unrelated to Phase 2.1 and was not modified.

`git diff --check` returned exit 0.

---

## 7. Git safety and diff review

- Branch: `main`
- HEAD: `deff7cd6c90ee746e5b802ed3cf9eea1b1368a27`
- No commit, merge, push, rebase, reset, branch switch, or file deletion was performed during this audit or Phase 2.1.
- Pre-existing modified files remain present and retain their changes:
  - `backend/src/middleware/tenant-cors.middleware.js` (Git status shows a modified worktree state; content diff is empty/line-ending-only)
  - `backend/src/modules/auth/auth.service.js`
  - `backend/src/modules/rbac/repositories.js`
  - `backend/src/modules/tenant/tenant.service.js`
  - `backend/src/tenant-integration.js` (pre-existing frontend-origin hunk preserved alongside Phase 2.1 wiring)
  - `backend/tests/auth.test.js`
  - `backend/tests/frontend-origin.test.js`
  - `backend/tests/tenant-frontend-origin.test.js`
  - Existing Phase 1 database RBAC model/repository/test modifications and untracked database RBAC files remain in the working tree.
- Phase 2.1-specific tracked edits are confined to `backend/tests/fixtures/rbac-runtime.js`; Phase 2 files already in the working tree (`backend/src/modules/rbac/rojin-storage-adapter.js`, `backend/src/tenant-integration.js`, `backend/src/provision-worker.js`, `database/...` RBAC files) remain as previously audited.
- Phase 2.1 new untracked test/report files: `backend/tests/rbac-production-composition.test.js`, `review/rbac-adapter/rbac-provisioning.integration.test.js`, `review/rbac-adapter/phase-2.1-remediation-report.md`, and this acceptance report within the existing untracked `review/` tree.
- No pre-existing user modification was found to be removed or overwritten by Phase 2.1.
- Temporary replica-set process/files were stopped and removed; no test databases were left.

---

## 8. Conditions and non-blocking follow-ups

### Required condition for full acceptance

1. **Restrict `allowLegacyRbac` against production configuration.** Production config must reject or ignore the legacy opt-in and must fail closed when adapter dependencies are missing. The standard startup path is already safe because `start.js` does not expose the option, but the code-level bypass contradicts the claim that legacy RBAC is test-only. Add a test asserting production rejects `{ allowLegacyRbac: true }` (or that the option is accepted only in an explicit test/non-production configuration).

### Non-blocking observations

- Add a direct adapter test for `storage.write` failure mapping (`writeError`) to close the residual transaction-failure coverage gap.
- Add direct adapter-boundary failure tests for a closed master connection during a repository call and failed tenant connection during initialization.
- Correct the remediation report wording about membership write-count assertions.
- In-flight initialization does not revalidate tenant status/database binding after seeding; future cache lookups are safe, but a stronger race guard could re-run validation before resolving a pending initialization.
- The real provisioning test's "fresh adapter" restart still shares the same process/master client; a separate-process restart test would more fully prove cold-client re-seed behavior, although the persistence test already verifies repeated seeding and unique constraints.

### Existing follow-ups outside Phase 2.1

Old five-step provisioning operation migration, existing active tenant initialization path, provisioning-state binding approval, existing-tenant member registration RBAC initialization, legacy native repository deferred-validation failures, and Phase 3 routes remain outside this phase.
