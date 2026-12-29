# TenantOS RBAC Remediation — Phase 1 Final Acceptance Audit

Date: 2026-12-28  
Audit type: Independent, inspection-only review  
Deliverable reviewed: `review/rbac-adapter/phase-1-database-integration-report.md`

## 1. Final verdict

**CONDITIONALLY ACCEPTED**

The Phase 1 database package integration is complete and functionally sound in the working tree. All 17 database source and test files from Rojin's commit `8d0c85fe69bda1e985ea8f3cb2bfb7ea3fc7511c` are present. The integrated package passes the focused database unit tests and the isolated adapter tests. Existing database exports remain compatible.

The verdict is conditional because:

1. The changes are uncommitted and unmerged. `8d0c85f` is still not an ancestor of `main`.
2. The two pre-existing backend `rbac-runtime.test.js` failures remain open.
3. The review adapter is still not production-compatible with the real master provider and has known Phase 2 defects.
4. Real service/HTTP integration tests and an independent rerun of the replica-set integration test remain for later work.

None of these conditions is a defect in the Phase 1 database source integration. They must be resolved or explicitly accepted before production integration.

## 2. Source integrity

### 2.1 Git baseline

- Branch: `main`
- HEAD: `deff7cd6c90ee746e5b802ed3cf9eea1b1368a27`
- Source commit: `8d0c85fe69bda1e985ea8f3cb2bfb7ea3fc7511c`
- `8d0c85f` is not an ancestor of `main` (`git merge-base --is-ancestor` returned exit code `1`).
- No merge, commit, push, reset, rebase, or branch switch was performed.

### 2.2 Exact comparison with `8d0c85f`

All 17 files changed by `8d0c85f` under `database/src` and `database/tests` are present.

After normalizing Windows CRLF line endings, **14 of 17 files match the commit exactly**:

- `database/src/database/rbac-policy.js` — match
- `database/src/database/rbac-seed.js` — match
- `database/src/models/membership.model.js` — match
- `database/src/models/permission.model.js` — match
- `database/src/models/role-permission.model.js` — match
- `database/src/models/role.model.js` — match
- `database/src/models/tenant-auth-model-registry.js` — match
- `database/src/repositories/membership.repository.js` — match
- `database/src/repositories/permission.repository.js` — match
- `database/src/repositories/rbac-storage.js` — match
- `database/src/repositories/role-permission.repository.js` — match
- `database/src/repositories/role.repository.js` — match
- `database/tests/database/rbac-models.test.js` — match
- `database/tests/database/tenant-auth-model-registry.test.js` — match

### 2.3 Intentional deviations

Three files differ from `8d0c85f`:

1. `database/src/index.js`
   - Adds the `createRbacStorage` export.
   - This is required because the adapter contract and the audit checklist expect it.
   - It is additive only. No existing export was removed or renamed.

2. `database/tests/database/index.test.js`
   - Adds `createRbacStorage` to the expected public API list.

3. `database/tests/integration/rbac-persistence.integration.test.js`
   - Adds explicit assertions for write-fence token creation and advancement, and for unchanged fence values after rejected writes.
   - No production behavior was changed by these test additions.

These deviations are documented in `review/rbac-adapter/phase-1-database-integration-report.md`.

### 2.4 Documentation discrepancy found

The Phase 1 report says: "The other 13 integrated source/test files contain the exact source content from `8d0c85f`." The actual count is **14**. The extra exact-match file is one of the test files; the total is 17 commit files minus 3 documented deviations = 14. This is a minor report-count error only. The source files themselves match as described.

### 2.5 Required implementation presence

Verified present and callable:

- `Role`, `Permission`, and `RolePermission` models.
- Role, Permission, and RolePermission repositories.
- RBAC storage implementation.
- RBAC seed helper `initializeTenantRbac`.
- Membership RBAC methods: `findByUserAndTenant`, `findMembersByTenant`, `updateRole`.
- `createTenantAuthModelRegistry()` with five models.
- `authModelDefinitions` with five definitions.
- `createRbacStorage` package export.

### 2.6 Export compatibility

Verified with a direct module load:

- New exports are functions:
  `createRoleModel`, `createPermissionModel`, `createRolePermissionModel`, `createRoleRepository`, `createPermissionRepository`, `createRolePermissionRepository`, `createRbacStorage`, `initializeTenantRbac`.
- Existing exports remain functions. No old export is missing.
- `createMembershipModel` remains exported and is available to the adapter.
- `authModelDefinitions` contains:
  `Membership`, `Session`, `Role`, `Permission`, `RolePermission`.
- The `database/src/index.js` diff contains additions only.

## 3. Database architecture review

### 3.1 Models and factories

- `role.model.js`, `permission.model.js`, and `role-permission.model.js` define the required schemas, collections, indexes, and factory functions.
- Each factory reuses an existing model on the same tenant connection or registers it once.
- `membership.model.js` adds only the `(role, status)` index; existing fields and validation remain.
- `tenant-auth-model-registry.js` registers all five models through the existing `createTenantModelRegistry()` helper.
- No duplicate model factory or duplicate registry was added.

### 3.2 Repositories

- Role repository implements find, list, create, update, and logical delete with revision checks and system-role protection.
- Permission repository implements key, resource/action, list, and ID lookups with catalogue validation.
- Role-permission repository implements grant listing, additive assignment, duplicate-safe repeat assignment, atomic removal, and revision increments.
- Membership repository preserves legacy methods and adds RBAC-scoped methods.
- Repository records match the backend service contracts, including string IDs and `Date` values for role timestamps.

### 3.3 RBAC storage and fencing

- Storage validates tenant scope, model ownership, and active master tenant binding.
- Writes use `createMasterTransactionRunner`, update `_rbacWriteFence` in the same transaction as RBAC writes, and run the RBAC work in the same session.
- Reads verify binding before and after lazy seeding.
- Seeding is tenant-local, idempotent, and protected by a per-client promise cache.
- Revision predicates prevent stale writes on role, grant, delete, and membership-role changes.

No duplicate connection manager or duplicate tenant model registry was introduced by the Phase 1 database package.

### 3.4 Architectural risks observed

- RBAC writes require a transaction-capable MongoDB deployment. Standalone MongoDB cannot run this path.
- `initializedIndexes` and `initializedSeeds` are process-lifetime `WeakMap` caches. They are safe for normal tenant lifecycle, but a test or operational process that drops and recreates a database with the same name and client would bypass index/seed reinitialization.
- `createMembershipRepository().create()` has two paths: legacy direct creation for system roles and RBAC transaction creation for custom roles when the `Role` model is registered. This is intentional but needs later provisioning coverage.
- Lazy seeding and the adapter's per-request `initialize()` call remain a transaction-cost risk in the adapter path.

## 4. Adapter compatibility review

Reviewed file: `review/rbac-adapter/rojin-storage-adapter.js`  
Adapter tests: `review/rbac-adapter/rojin-storage-adapter.test.js`

| Check | Result | Evidence |
|---|---|---|
| Import paths | Compatible with package exports | Adapter uses dependency injection and requires no direct database path. It requires `createRbacStorage`, `createRoleModel`, `createPermissionModel`, `createRolePermissionModel`, and `createMembershipModel`; all are exported by `database/src/index.js`. |
| Function signatures | Compatible | `createRbacStorage({ tenantId, models, masterConnection })` matches integrated storage. `storage.initialize({ tenantId })`, `storage.read(input, work)`, and `storage.write(input, work)` match adapter usage. |
| Model factory arguments | Compatible | Adapter passes one tenant connection to each model factory. Each integrated factory accepts one connection and returns or reuses a model. |
| Model collection names | Compatible | Mongoose schemas use `roles`, `permissions`, `rolepermissions`, and `memberships`; these match storage validation and adapter assumptions. |
| Return types | Compatible | Integrated storage/repositories use `{ ok: true, data: ... }`; adapter returns the same shape and adds `tenantId` for backend `scoped()` checks. `hasFields()` allows extra fields when not in exact mode. |
| Transaction runner arguments | Compatible when a valid connection is passed | Integrated storage calls `createMasterTransactionRunner({ masterConnection: current })`; the runner requires `readyState`, `db`, and `getClient()`. The adapter passes `master.connection`, which is not supplied by the real `createMasterDatabaseProvider()`. Integrated storage falls back to `getMasterConnection()` when that value is undefined. |
| Master connection requirement | **Known gap** | `review/rbac-adapter/rojin-storage-adapter.js:307` passes `masterConnection: master.connection`. `database/src/database/master-database-provider.js` returns no `connection` property. This works only when the global master connection is active through `connectMasterDatabase()`; otherwise storage fails with `DATABASE_OPERATION_FAILED`. This is B4 and remains Phase 2 work. |
| ObjectId conversion | Partial compatibility | Adapter `toObjectId()` matches the package's 24-character lowercase hexadecimal requirement. Adapter `toStringId()` still converts dates to `{}` because dates have no enumerable fields. Backend `records.role()` requires `deletedAt instanceof Date` at `backend/src/modules/rbac/records.js:20`. This is B5 and remains Phase 2 work. |
| Error handling | Partial compatibility | Integrated storage error codes match backend status codes. Direct adapter repository calls can expose raw storage errors without `ServiceError` mapping; through backend `bind()`/`scoped()`, the domain codes are mapped. This is B11 and remains a later adapter cleanup item. |
| Connection ownership | **Known gap** | Adapter still calls `mongoose.createConnection()` at `review/rbac-adapter/rojin-storage-adapter.js:245` and caches its own connections. Phase 1 did not change this, as instructed. This is B6 and remains Phase 2 work. |
| Per-request seeding | **Known gap** | Adapter calls `await storage.initialize({ tenantId })` at line 310 for every provider resolution. This is correct functionally but adds a seed transaction per call. This is B9. |

### Adapter test evidence

Command:

```bash
node --test review/rbac-adapter/rojin-storage-adapter.test.js
```

Result: **58 tests, 58 pass, 0 fail**.

Important limit: these tests use mock storage, mock connections, and mock tenant models. They do not prove compatibility with the real master provider or real MongoDB. The package export check and real database integration test are the relevant evidence for the database package itself.

## 5. Test verification in this audit

### 5.1 Rerun in this audit

Database unit tests:

```bash
cd database && node --test tests/database/*.test.js
```

Result: **539 pass, 0 fail**.

Adapter unit tests:

```bash
node --test review/rbac-adapter/rojin-storage-adapter.test.js
```

Result: **58 pass, 0 fail**.

Focused backend RBAC tests:

```bash
cd backend && node --test \
  tests/rbac.test.js \
  tests/rbac-runtime.test.js \
  tests/permission.middleware.test.js \
  tests/authorization.middleware.test.js \
  integration/rbac-middleware.js
```

Result: **94 total, 92 pass, 2 fail**.

The two failures are unchanged and pre-existing:

1. `production refuses absent, incomplete or malformed RBAC dependencies`
   - `backend/tests/rbac-runtime.test.js:79`
2. `tenant-only test configuration omits both services and partial wiring fails closed`
   - `backend/tests/rbac-runtime.test.js:88`

Cause: deferred dependency validation in the pre-existing working-tree change to `backend/src/modules/rbac/repositories.js`. This audit did not modify that file or either test.

### 5.2 Existing real-Mongo evidence reviewed

The Phase 1 report records:

- Real replica-set RBAC persistence test: **1 test, 1 pass**.
- Existing database integration regression command: **50 tests, 48 pass, 2 skipped**.
- Connection lifecycle test: **5 tests, 5 pass**.

This audit did not independently rerun those real-Mongo tests because no replica set was listening on `127.0.0.1:27019` and this inspection task prohibits deleting test data or cleanup files. The reported results are consistent with the integrated source and its tests, but they are not fresh evidence from this audit.

## 6. Git safety verification

### 6.1 Branch and HEAD

- Branch: `main`
- HEAD: `deff7cd6c90ee746e5b802ed3cf9eea1b1368a27`
- No Git history was changed.

### 6.2 Working-tree status before adding this report

Pre-existing backend modifications remain present:

- `backend/src/middleware/tenant-cors.middleware.js`
- `backend/src/modules/auth/auth.service.js`
- `backend/src/modules/rbac/repositories.js`
- `backend/src/modules/tenant/tenant.service.js`
- `backend/src/tenant-integration.js`
- `backend/tests/auth.test.js`
- `backend/tests/frontend-origin.test.js`
- `backend/tests/tenant-frontend-origin.test.js`

Phase 1 database modifications:

- `database/src/index.js`
- `database/src/models/membership.model.js`
- `database/src/models/tenant-auth-model-registry.js`
- `database/src/repositories/membership.repository.js`
- `database/tests/database/index.test.js`
- `database/tests/database/tenant-auth-model-registry.test.js`

Phase 1 database added files:

- `database/src/database/rbac-policy.js`
- `database/src/database/rbac-seed.js`
- `database/src/models/permission.model.js`
- `database/src/models/role-permission.model.js`
- `database/src/models/role.model.js`
- `database/src/repositories/permission.repository.js`
- `database/src/repositories/rbac-storage.js`
- `database/src/repositories/role-permission.repository.js`
- `database/src/repositories/role.repository.js`
- `database/tests/database/rbac-models.test.js`
- `database/tests/integration/rbac-persistence.integration.test.js`

No unexpected file was present. `git diff --check` returned clean output (exit 0).

### 6.3 This audit

This audit changed no application or database source file. It added only:

- `review/rbac-adapter/phase-1-final-acceptance.md`

All pre-existing user changes remain untouched.

## 7. Unresolved risks and exact verdict reasons

### Accepted

- Database package source integration is complete against `8d0c85f`.
- All required models, repositories, storage, seed logic, registry entries, and exports are present.
- All intentional deviations are documented.
- Existing exports remain compatible; `createRbacStorage` is exported correctly.
- Database unit tests pass: 539/539.
- Adapter isolated tests pass: 58/58, within their mocked scope.
- No duplicate model/connection-manager architecture was introduced.
- No unrelated application file was modified.

### Conditions

1. **Commit/merge condition:** `8d0c85f` is not an ancestor of `main`. The integration exists only in the working tree because this and the prior task forbade merge/commit. A future approved commit or merge must preserve the exact Phase 1 delta.
2. **Backend runtime condition:** The two pre-existing `rbac-runtime.test.js` failures require separate approval and a fix in `backend/src/modules/rbac/repositories.js` or its tests. They are outside Phase 1.
3. **Adapter production condition:** The review adapter is not production-ready with the real master provider. It expects `master.connection` (B4), owns duplicate connections (B6), corrupts `Date` fields in `toStringId()` (B5), calls `initialize()` on every resolution (B9), and has incomplete direct error mapping (B11). Phase 1 correctly did not change these.
4. **Integration test condition:** Real replica-set evidence exists in the Phase 1 report but was not rerun in this audit. Real service and HTTP integration tests remain B12 work.
5. **Documentation condition:** Correct the Phase 1 report count from "other 13 files" to "other 14 files" during the next documentation update.

### Rejected

None of the Phase 1 database package requirements is rejected.

## 8. Final decision

**CONDITIONALLY ACCEPTED.**

Accept the Phase 1 database package integration in the working tree. Do not treat it as production RBAC readiness or as a completed merge until the conditions above are closed and the result is reviewed again.
