# TenantOS RBAC Remediation — Phase 1 Database Package Integration Report

Date: 2026-12-28  
Workspace: `C:\Vampire Projects\github_repo\TenantOS`  
Scope: Database package RBAC integration only.

## 1. Summary

Phase 1 integrated Rojin's RBAC database package implementation from commit `8d0c85fe69bda1e985ea8f3cb2bfb7ea3fc7511c` into the current working tree.

The source patch and its database tests were applied without merging branches, committing, pushing, rebasing, resetting, or switching branches. The integrated database package now provides:

- Role, Permission, and RolePermission models.
- Role, Permission, and RolePermission repositories.
- RBAC storage with tenant scoping, revision checks, write-fence transactions, and lazy seeding.
- RBAC membership repository methods.
- Five tenant authentication/RBAC model definitions.
- Required public database exports.

No backend source, frontend file, RBAC route, authentication service, provisioning flow, or application adapter connection ownership was changed.

## 2. Source commit and integration method

- Source commit: `8d0c85fe69bda1e985ea8f3cb2bfb7ea3fc7511c`
- Commit title: `feat(database): implement tenant-isolated RBAC persistence`
- Merge base of `main` and `8d0c85f`: `585cfa21d4bcca6f3475adb6c690c8c165f442e4`
- Current branch: `main`
- Current HEAD: `deff7cd6c90ee746e5b802ed3cf9eea1b1368a27`
- `8d0c85f` is still **not** an ancestor of `main`. The commits were not merged because the task prohibited branch merges and commits.

Integration command used:

```bash
git diff 585cfa2..8d0c85f -- database/src database/tests | git apply
```

The patch applied cleanly. All 17 files from the commit under `database/src` and `database/tests` were integrated.

### Exact files taken from `8d0c85f`

New source files:

- `database/src/database/rbac-policy.js`
- `database/src/database/rbac-seed.js`
- `database/src/models/permission.model.js`
- `database/src/models/role-permission.model.js`
- `database/src/models/role.model.js`
- `database/src/repositories/permission.repository.js`
- `database/src/repositories/rbac-storage.js`
- `database/src/repositories/role-permission.repository.js`
- `database/src/repositories/role.repository.js`

Modified source files:

- `database/src/index.js`
- `database/src/models/membership.model.js`
- `database/src/models/tenant-auth-model-registry.js`
- `database/src/repositories/membership.repository.js`

New test files:

- `database/tests/database/rbac-models.test.js`
- `database/tests/integration/rbac-persistence.integration.test.js`

Modified test files:

- `database/tests/database/index.test.js`
- `database/tests/database/tenant-auth-model-registry.test.js`

### Intentional additions beyond the source commit

These additions are small and directly support the Phase 1 requirements:

1. `database/src/index.js`
   - Added an export for `createRbacStorage`.
   - The source commit exported `initializeTenantRbac` and all model/repository factories, but not `createRbacStorage`.
   - The audit checklist and the existing adapter contract use `createRbacStorage`. The export is additive and does not change any existing export.

2. `database/tests/database/index.test.js`
   - Added `createRbacStorage` to the expected public API list.

3. `database/tests/integration/rbac-persistence.integration.test.js`
   - Added explicit assertions that the write-fence token is created, is a valid UUID, advances on successful writes, and does not advance when a write is rejected because of a changed tenant binding or suspended tenant.

The other 13 integrated source/test files contain the exact source content from `8d0c85f` (the working tree uses Windows CRLF line endings).

## 3. Database architecture changes

### Models

- Added `Role` model in `database/src/models/role.model.js`.
  - Supports system roles `owner`, `admin`, `manager`, `viewer`, and `member`.
  - Enforces immutable role key, valid system classification, revision number, and logical deletion rules.
  - Uses `roles` collection and unique index on `key`.
- Added `Permission` model in `database/src/models/permission.model.js`.
  - Enforces key format `resource.action`.
  - Uses `permissions` collection and unique indexes on `key` and `(resource, action)`.
- Added `RolePermission` model in `database/src/models/role-permission.model.js`.
  - Uses ObjectId references to `Role` and `Permission`.
  - Uses `rolepermissions` collection and unique index on `(roleId, permissionId)`.
- Modified `Membership` model in `database/src/models/membership.model.js`.
  - Added index `rbac_membership_role_status` on `(role, status)`.
  - Existing fields, validation, timestamps, strict mode, and unique `userId` index remain unchanged.

### Tenant model registry and authentication definitions

- `createTenantAuthModelRegistry()` now registers five models per tenant connection:
  `Membership`, `Session`, `Role`, `Permission`, `RolePermission`.
- `database.authModelDefinitions` now exposes the same five definitions:
  `Membership`, `Session`, `Role`, `Permission`, `RolePermission`.
- Existing model factories are reused on the same connection. No duplicate connection manager or duplicate model registry was added.

### RBAC storage

`database/src/repositories/rbac-storage.js` provides tenant-isolated persistence:

- Validates tenant ID as a 24-character hexadecimal ObjectId string.
- Checks that supplied models belong to the same tenant database connection and use the expected model and collection names.
- Checks that the master tenant binding is active and points to the same tenant database.
- Uses the existing master transaction runner and updates `_rbacWriteFence` on the master tenant document inside the same transaction as tenant RBAC writes.
- Implements lazy default seeding and explicit `initialize()`.
- Seeds the approved permission catalogue and system role grants.
- Protects system roles from normal update/delete operations.
- Uses optimistic revision checks for role mutations and role-permission changes.
- Rejects cross-tenant role and permission IDs.
- Enforces logical role deletion while retaining the unique role key reservation.

### Repository interfaces

The new database repositories return result objects of the form:

```js
{ ok: true, data: ... }
```

They throw domain errors with codes used by the existing backend adapter layer, including:

- `ROLE_NOT_FOUND`
- `ROLE_PROTECTED`
- `ROLE_IN_USE`
- `ROLE_REVISION_CONFLICT`
- `PERMISSION_NOT_FOUND`
- `MEMBERSHIP_NOT_FOUND`
- `MEMBERSHIP_ROLE_CONFLICT`
- `TENANT_SCOPE_VIOLATION`
- `DUPLICATE_RECORD`
- `DATABASE_OPERATION_FAILED`
- `INVALID_RBAC_INPUT`

Repositories return the same record shapes expected by the existing RBAC service contracts:

- Role records contain `_id`, `key`, `name`, `description`, `isSystem`, `isActive`, `revision`, `createdAt`, `updatedAt`, and `deletedAt`.
- Permission records contain `_id`, `key`, `resource`, and `action`.
- Role-permission records contain `roleId` and `permissionId` as strings.
- Membership records contain `tenantId`, `userId`, `role`, and `status` where the RBAC membership methods are used.

### Master connection and transactions

- No changes were made to `database/src/database/master-connection.js`, `master-transaction.js`, `master-database-provider.js`, `tenant-connection-manager.js`, `tenant-database-provider.js`, or existing provider interfaces.
- RBAC storage uses the existing `createMasterTransactionRunner`.
- RBAC factories and seed helpers accept an optional explicit `masterConnection` argument. When it is omitted, the existing `getMasterConnection()` singleton is used.
- Transactions require a replica-set or sharded transaction-capable MongoDB deployment. This is enforced by the existing transaction runner.

### Membership compatibility

`database/src/repositories/membership.repository.js` now provides both the old and new methods:

- Existing methods preserved:
  - `findByUserId`
  - `create`
  - `createForProvisioning`
- New RBAC methods:
  - `findByUserAndTenant`
  - `findMembersByTenant`
  - `updateRole`

Existing membership role strings are preserved during reads. Legacy custom role strings are not rewritten. `updateRole` uses compare-and-set on the expected role and protects the owner role. If a tenant registers the `Role` model and a caller requests a custom role through `create`, the custom role is checked through RBAC storage. Existing system-role provisioning behavior remains on the original direct path.

## 4. Export and interface changes

### `database/src/index.js`

New public functions:

- `createRoleModel`
- `createPermissionModel`
- `createRolePermissionModel`
- `createRoleRepository`
- `createPermissionRepository`
- `createRolePermissionRepository`
- `createRbacStorage`
- `initializeTenantRbac`

Export verification command result:

```json
{
  "exports": {
    "createRoleModel": "function",
    "createPermissionModel": "function",
    "createRolePermissionModel": "function",
    "createRoleRepository": "function",
    "createPermissionRepository": "function",
    "createRolePermissionRepository": "function",
    "createRbacStorage": "function",
    "initializeTenantRbac": "function",
    "createMembershipRepository": "function"
  },
  "authModels": ["Membership", "Session", "Role", "Permission", "RolePermission"]
}
```

### Interface changes summary

- `createTenantAuthModelRegistry()` now returns 5 models instead of 2. This is the required RBAC model registration change.
- `authModelDefinitions` now contains 5 definitions instead of 2. This is the required backend model contract change.
- `createMembershipRepository()` accepts an optional `masterConnection` argument and adds the 3 RBAC methods. Existing method signatures remain available.
- RBAC repository/model factories accept optional `masterConnection` where transaction access is required.
- No existing database export was removed or renamed.
- No application provider property was invented.

## 5. Test commands and results

### 5.1 Focused database unit tests

Command:

```bash
cd database && node --test tests/database/*.test.js
```

Result:

- Tests: 539
- Pass: 539
- Fail: 0
- Skipped: 0

This includes the RBAC model tests, export contract tests, registry tests, membership tests, and existing database unit regressions.

### 5.2 Real MongoDB RBAC persistence integration test

Temporary environment used:

- MongoDB 9.0.9 `mongod.exe`
- Temporary data directory outside the project: `C:\Users\GODSON\AppData\Local\Temp\tenantos-rbac-rs-phase1`
- Port: `127.0.0.1:27019`
- Replica set: `tenantos-rs`
- Initiator: `node review/rbac-adapter/init-replica-set.cjs`

Command:

```bash
TENANTOS_TEST_MONGODB_RS_URI='mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true' \
  node --test database/tests/integration/rbac-persistence.integration.test.js
```

Result:

- Tests: 1
- Pass: 1
- Fail: 0
- Coverage verified with real MongoDB transactions:
  - Approved role/permission seed matrix.
  - Concurrent and repeated tenant-local seeding.
  - MongoDB unique role, permission, and association indexes.
  - Duplicate custom roles and duplicate role-permission associations.
  - Optimistic revision conflicts under concurrent updates.
  - Additive permission assignment, idempotent repeat assignment, stale mutation rejection, and atomic permission removal.
  - Cross-tenant permission IDs, cross-tenant role IDs, and mismatched tenant scope rejection.
  - Protection of all five system roles.
  - Membership role compare-and-set, owner protection, suspended-member protection, role-in-use protection, and logical role deletion.
  - Concurrent role deletion and assignment cannot create dangling references.
  - Write-fence token creation and advancement on successful writes.
  - Changed tenant binding and suspended tenant reject writes without changing the fence.
  - Existing legacy membership role strings remain intact.

### 5.3 Existing database integration regressions

Command:

```bash
TENANTOS_TEST_MONGODB_URI='mongodb://127.0.0.1:27017/tenantos_test_phase1' \
  node --test --test-concurrency=1 \
  database/tests/integration/tenant-isolation.integration.test.js \
  database/tests/integration/tenant-repository.integration.test.js \
  database/tests/integration/session-repository.integration.test.js \
  database/tests/integration/hybrid-auth.integration.test.js \
  database/tests/integration/active-tenant-write.integration.test.js
```

Result:

- Tests: 50
- Pass: 48
- Fail: 0
- Skipped: 2

Skipped tests:

- `hybrid-auth.integration.test.js` skips unless `TENANTOS_TEST_MONGODB_URI` is exactly `mongodb://127.0.0.1:27018`.
- `active-tenant-write.integration.test.js` also skips unless the URI is exactly `mongodb://127.0.0.1:27018`.
- These tests were not run because no test server was started on port `27018`.

Separate connection lifecycle regression:

```bash
TENANTOS_TEST_MONGODB_URI='mongodb://127.0.0.1:27017/tenantos_test_phase1' \
  node --test database/tests/integration/connection-lifecycle.integration.test.js
```

Result:

- Tests: 5
- Pass: 5
- Fail: 0

Test database cleanup note:

- The first combined integration run failed in `tenant-isolation.integration.test.js` because that existing test uses deterministic tenant database names (`tenantos_test_t1`, `tenantos_test_t2`, ...) and does not drop those tenant databases after completion. Leftover records from earlier runs caused duplicate-key index build errors.
- After dropping only the test databases under `tenantos_test_t*`, `tenantos_test_l*`, and `tenantos_test_phase1`, the same tests passed. No test source was changed for this.
- This is a pre-existing test isolation issue, not a database package RBAC defect.

### 5.4 Focused backend RBAC regressions

Command:

```bash
cd backend && node --test \
  tests/rbac.test.js \
  tests/rbac-runtime.test.js \
  tests/permission.middleware.test.js \
  tests/authorization.middleware.test.js \
  integration/rbac-middleware.js
```

Result:

- Tests: 94
- Pass: 92
- Fail: 2

Failures are the same pre-existing failures recorded before Phase 1:

1. `production refuses absent, incomplete or malformed RBAC dependencies`
   - `backend/tests/rbac-runtime.test.js:79`
2. `tenant-only test configuration omits both services and partial wiring fails closed`
   - `backend/tests/rbac-runtime.test.js:88`

Cause: the pre-existing working-tree change in `backend/src/modules/rbac/repositories.js` defers dependency validation. Phase 1 did not modify that file or either test, as instructed.

### 5.5 Cleanup

- Temporary replica-set process on port `27019` was stopped.
- Temporary data directory was removed.
- Test databases created for this run were dropped.
- No temporary files remain in the project.

## 6. Remaining compatibility issues

1. **B7 remains open:** The two backend `rbac-runtime.test.js` failures are still present. They need separate approval before changing `backend/src/modules/rbac/repositories.js` or its tests.
2. **Native backend factory calls do not pass `masterConnection`:** Current `backend/src/modules/rbac/repositories.js` calls `createRoleRepository({ tenantId, Role })` and similar factories without `masterConnection`. They work when the global connection from `connectMasterDatabase()` is active. Explicit master connection wiring remains Phase 2 work.
3. **Adapter path is not fixed:** `review/rbac-adapter/rojin-storage-adapter.js` still has its existing connection ownership, `master.connection`, `toStringId`, and per-request initialization issues. Phase 1 did not change adapter code.
4. **No service-level real-database integration test yet:** The database package is now tested directly with real MongoDB. Backend RBAC service tests still use fake persistence. Real service/HTTP integration remains B12 work for a later phase.
5. **Provisioning and seeding are unchanged:** RBAC seeding is lazy and requires an active tenant binding. Provisioning does not call the RBAC seed step. This is intentional for Phase 1 and remains B10 work.
6. **RBAC routes and permission middleware are still unmounted:** No route or authorization behavior was added. This remains B3/B8 work.
7. **Custom-role membership creation has a new path:** When the `Role` model is registered on the tenant connection, `createMembershipRepository().create()` checks custom roles through RBAC storage. Existing system-role provisioning requests continue on the original direct path, but custom-role provisioning behavior should be covered in a later provisioning test.
8. **Existing test database naming risk:** `tenant-isolation.integration.test.js` leaves deterministic tenant databases between runs. Repeated local runs can fail until those test databases are dropped. This is unrelated to RBAC source changes.

## 7. Risks and unresolved blockers

- **Transaction deployment requirement:** RBAC writes require a replica-set or sharded MongoDB deployment. Standalone MongoDB cannot run the write path because the existing transaction runner rejects non-transaction deployments.
- **Global master connection fallback:** RBAC storage can use the global master connection singleton when `masterConnection` is not supplied. Application wiring must keep the global connection lifecycle aligned until Phase 2 passes explicit connections.
- **Seeding cost and retry behavior:** Lazy seeding happens on first RBAC read/write per tenant. The adapter's per-request `initialize()` is still a performance and transaction-load risk in the review adapter.
- **Membership dual behavior:** Membership repository methods now include both legacy direct methods and RBAC transaction methods. Later provisioning and auth tests must confirm that both paths behave correctly across tenant lifecycle states.
- **No production RBAC exposure yet:** Services and routes are still not connected to a production RBAC repository provider path in the working tree, so database readiness does not equal production RBAC readiness.
- **No commit or merge:** The changes exist only in the working tree. A future approved commit/merge must preserve the exact integrated delta and this report.

## 8. Git status confirmation

Final branch and base state:

- Branch: `main`
- HEAD: `deff7cd6c90ee746e5b802ed3cf9eea1b1368a27`
- `8d0c85f` is not an ancestor of `main`.
- No branch switch, merge, commit, push, rebase, reset, or force-push was performed.

Pre-existing user changes remain present and untouched:

- `backend/src/middleware/tenant-cors.middleware.js`
- `backend/src/modules/auth/auth.service.js`
- `backend/src/modules/rbac/repositories.js`
- `backend/src/modules/tenant/tenant.service.js`
- `backend/src/tenant-integration.js`
- `backend/tests/auth.test.js`
- `backend/tests/frontend-origin.test.js`
- `backend/tests/tenant-frontend-origin.test.js`
- `review/` (existing untracked review files)

Database files changed by Phase 1:

Modified:

- `database/src/index.js`
- `database/src/models/membership.model.js`
- `database/src/models/tenant-auth-model-registry.js`
- `database/src/repositories/membership.repository.js`
- `database/tests/database/index.test.js`
- `database/tests/database/tenant-auth-model-registry.test.js`

Added:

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

Report file added:

- `review/rbac-adapter/phase-1-database-integration-report.md`

No frontend files were modified. No authentication service, RBAC route, tenant provisioning file, or application adapter connection ownership was modified.

## 9. Phase 1 acceptance assessment

**Phase 1 source integration and test acceptance: satisfied in the working tree, with the following exceptions that are outside the allowed Phase 1 actions:**

- The source commit content is applied and clean.
- All required RBAC models, repositories, storage, registry definitions, and package exports are present.
- Database unit tests pass: 539/539.
- The real replica-set RBAC persistence test passes.
- Relevant existing database integration regressions pass after cleaning deterministic test databases.
- No unrelated files were changed.
- Existing user changes remain intact.

**Not satisfied if a strict B1 ancestry criterion is applied:**

- `8d0c85f` is not an ancestor of `main`, because the task prohibited merging and committing. The changes are staged only in the working tree.
- The two pre-existing backend `rbac-runtime.test.js` failures remain open because fixing them needs separate approval.
- Phase 2 and later items remain out of scope and blocked for later review: tenant connection ownership, adapter refactoring, explicit master connection wiring, provisioning seeding, RBAC routes, authorization enforcement, and real service/HTTP integration tests.

Recommendation: review this working-tree Phase 1 result before any commit, merge, or Phase 2 work.
