# Phase 2 Final Acceptance Audit

**Audited report:** `review/rbac-adapter/phase-2.2-production-safeguard-report.md`
**Audit date:** 2026-12-28
**Audit type:** Independent inspection and test rerun. No application or database source was modified.
**Restrictions:** Inspection only. No source modifications, merges, commits, pushes, resets, rebases, branch switches or deletions.

---

## 1. Verdict

**CONDITIONALLY ACCEPTED.**

The Phase 2 architecture is present and verified. The production adapter uses real master and tenant provider interfaces, owns no connections, seeds explicitly, preserves Dates and nested values, runs before tenant activation in the provision-worker path, and fail-closes in production when required dependencies are missing. All reported test results were independently reproduced.

Acceptance is conditional because:
1. The adapter suite covers 26 tests but several production-composition behaviors (legacy fallback path when `createRbacStorage` is missing, production silently falling back to legacy lazy-seeding repositories) remain unresolved.
2. The initialization cache keyed only by tenantId can return stale success after mode/status/database changes (suspended tenants, provisioning-to-active transitions, configuration changes).
3. No real MongoDB integration test runs `createRegistrationService` or the provision worker through `initialize_rbac → activate_tenant`, failure, retry, or restart recovery.
4. Old in-flight five-step provisioning operations lack a migration path for `initialize_rbac`.

No critical tenant-isolation or data-loss defect was found in the active production path.

---

## 2. Production Safeguard

### 2.1 Legacy RBAC opt-in paths

All references to `allowLegacyRbac` were inspected:

| File | Finding |
|------|---------|
| `backend/src/tenant-integration.js:30-42` | Production config + `allowLegacyRbac: true` throws `RBAC_CONFIGURATION_ERROR` immediately, before adapter/legacy selection |
| `backend/src/tenant-integration.js:187-189` | Production + missing `createRbacStorage` throws `RBAC_CONFIGURATION_ERROR` |
| `backend/src/tenant-integration.js:202-206` | Legacy RBAC without explicit `allowLegacyRbac` throws `RBAC_CONFIGURATION_ERROR` |
| `backend/src/start.js` | Standard production startup; does not accept or forward the option |
| `backend/src/modules/rbac/repositories.js` | Native legacy fallback; does not accept `allowLegacyRbac`; unmodified |
| No environment variable, CLI flag, or `loadBackendConfig` field exposes `allowLegacyRbac` | Confirmed |

**Evidence:** `production rejects allowLegacyRbac true immediately and ignores option overrides` test passes (production + `{ allowLegacyRbac: true, isProduction: false, isTest: true }` still rejected).

### 2.2 Caller options cannot override environment config

Options are not merged into runtime configuration. Passing `isProduction: false` or `isTest: true` inside the options object has no effect. Staging or config objects missing both `isTest` and `isDevelopment` are rejected for legacy opt-in.

---

## 3. Production Composition

### 3.1 Production path with all dependencies

In production (`config.isProduction === true`) with `database.createRbacStorage` exported:

| Step | File:Line | Behavior |
|------|-----------|----------|
| Adapter creation | `tenant-integration.js:197-201` | Creates production adapter using real master provider, explicit `masterConnection`, application provider, and `database.createRbacStorage` |
| Adapter injection | `tenant-integration.js:208-209` | Passes adapter as `rbacInjected` to `runtimeRbacProvider` |
| Single RBAC path | `repositories.js` | `runtimeRbacProvider` uses injected branch and returns before native repository branch |
| Service creation | `services.js` | Creates `permissionService` and `roleService` only when `rbacRepositoryProvider` is supplied |

**Result:** No production duplicate path when all expected database exports exist.

### 3.2 Fail-closed behavior

| Scenario | File:Line | Result |
|----------|-----------|--------|
| Production, missing `createRbacStorage` | `tenant-integration.js:187-189` | Throws `RBAC_CONFIGURATION_ERROR` |
| Production, missing `getTenantModels` | `tenant-integration.js:192-196` | Throws `RBAC_CONFIGURATION_ERROR` |
| Production, missing master connection | `tenant-integration.js` | Throws before adapter construction |
| Production, legacy factories present but no adapter | `tenant-integration.js:202-206` | Throws `RBAC_CONFIGURATION_ERROR` |
| Production, `allowLegacyRbac: true` | `tenant-integration.js:30-42` | Throws immediately |

**Verified by:** `production composition fails fast when createRbacStorage is missing and never activates legacy RBAC`, `production composition fails fast when the tenant provider lacks getTenantModels`, `production composition fails fast when master connection is missing`.

### 3.3 Fallback conflict (remaining issue)

If `createRbacStorage` is missing in production and `allowLegacyRbac` is not set:
- No adapter is injected
- `runtimeRbacProvider` falls back to native `createRoleRepository` / `createPermissionRepository` / `createRolePermissionRepository`
- Those repositories retain `autoSeed: true`, triggering lazy seed transactions

This conflicts with Phase 2's explicit-master-connection and no-seed-on-evaluation guarantees. **Production wiring should fail closed with `RBAC_CONFIGURATION_ERROR` if the adapter cannot be constructed.**

---

## 4. Connection Lifecycle

### 4.1 No independent adapter pools

Verified in `backend/src/modules/rbac/rojin-storage-adapter.js`:
- No `mongoose.createConnection`
- No tenant connection cache
- No `master.connection` usage
- No model factories or connection creation
- Model access is through `provider.getTenantModels(tenant)` or `provider.getProvisioningTenantModels(tenant)`

### 4.2 No closing of application-owned resources

The adapter returns repositories without `close()`. It has no `closeAll`, no return-repository `close`, and no connection shutdown code. Shutdown remains in:
- `tenant-integration.js`: stop accepting tenant connections, close tenant provider/manager, close master
- `server.js`: stop accepting → HTTP drain → close tenant connections → close master
- `provision-worker.js`: close manager, then close master

### 4.3 Connection reuse and isolation

| Behavior | Verified |
|----------|----------|
| Tenant connection manager owns shared cached connection | ✅ |
| Adapter resolves tenant models per request from application provider | ✅ |
| Adapter does not cache or replace models | ✅ |
| Real test verifies tenant isolation | ✅ |
| Separate tenants use their own seeded collections | ✅ |
| Failed connection retry | ✅ |
| Close failure tracking | ✅ |
| Pending close failures | ✅ |

### 4.4 Failed connections

| Scenario | Mapping |
|----------|---------|
| Adapter dependency validation rejects inactive/missing master connection | `RBAC_CONFIGURATION_ERROR` at construction |
| `rbac-storage` validates `readyState`, `db`, `getClient()` | `DATABASE_OPERATION_FAILED` |
| Tenant connection manager covers failed connection retry | ✅ |

**Gap:** No adapter test simulates `provider.getTenantModels` rejection, a closed master connection during a repository call, or a failed tenant connection during initialization.

---

## 5. Provisioning

### 5.1 Step ordering and activation gate

`database/src/database/registration.js` defines:

| Step Set | Steps |
|----------|-------|
| `NEW_TENANT_STEPS` | `create_identity → create_tenant → assign_database → create_membership → activate_tenant` |
| `NEW_TENANT_RBAC_STEPS` | `create_identity → create_tenant → assign_database → create_membership → initialize_rbac → activate_tenant` |

When `initializeRbac` is supplied, `executeNewTenant` runs `initialize_rbac` after membership creation and before `activate_tenant` (`registration.js:539-544`). Activation still occurs only through `tenantRepository.activateForProvisioning` (`registration.js:547-553`).

**Result:** `initialize_rbac` runs before `activate_tenant`. ✅

### 5.2 Failed RBAC initialization cannot activate tenant

In `runStep`, initialization is awaited inside the step. If it throws, `markStepFailed` runs and the error is rethrown. The `activate_tenant` block is not reached.

**Verified by:** `node --test database/tests/database/registration.saga.test.js` passed all 15 tests, including the two new RBAC tests:
- Step order contains `initialize_rbac` before `activate_tenant`
- Membership completes before RBAC initialization
- Activation does not run when initialization throws
- Failed step is marked failed and retry succeeds on the next attempt

### 5.3 Production path verification gap

No real MongoDB test invokes the provision worker or registration service with the real adapter through success, initialization failure, retry, activation, and restart recovery. The real adapter test seeds a provisioning tenant manually and changes status with a raw update. It does not prove activation through `activateForProvisioning`.

### 5.4 Old in-flight operations

Operations created before Phase 2 have only five persisted steps. A new worker supplies `initializeRbac` and calls `runStep('initialize_rbac')`, but that step is absent from the stored operation. The repository rejects the step operation (lease lost), so activation remains blocked. Recovery requires migration of old operations to add `initialize_rbac`.

---

## 6. Test Coverage

### 6.1 Independent test rerun results

All commands were run during this audit:

| Test Group | Command | Independent Result |
|------------|---------|-------------------|
| Adapter isolated | `node --test review/rbac-adapter/rojin-storage-adapter.test.js` | **26 pass, 0 fail**; exit 0 |
| Production composition | `node --test backend/tests/rbac-production-composition.test.js` | **8 pass, 0 fail**; exit 0 |
| Database unit | `cd database && node --test tests/database/*.test.js` | **541 pass, 0 fail**; exit 0 |
| Real adapter integration | `TENANTOS_TEST_MONGODB_RS_URI='...' node --test review/rbac-adapter/rojin-real-mongodb.integration.test.js` | **7 pass, 0 fail**; exit 0 |
| Real RBAC persistence integration | `TENANTOS_TEST_MONGODB_RS_URI='...' node --test database/tests/integration/rbac-persistence.integration.test.js` | **1 pass, 0 fail**; exit 0 |
| Tenant lifecycle | `cd database && node --test tests/database/*.test.js` | **49 pass, 0 fail**; exit 0 |
| Shutdown lifecycle | `node --test backend/tests/server.lifecycle.test.js` | **56 pass, 0 fail**; exit 0 |
| Safe backend regressions | `node --test backend/tests/rbac-runtime.test.js backend/tests/rbac.test.js ...` | **132 total, 130 pass, 2 fail**; exit 1 |

### 6.2 Known failures unchanged

The same two pre-existing `backend/tests/rbac-runtime.test.js` failures remain unchanged:

| Line | Test | Reason |
|------|------|--------|
| 79 | `production refuses absent, incomplete or malformed RBAC dependencies` | `Missing expected exception`, expected `RBAC_CONFIGURATION_ERROR` |
| 88 | `tenant-only test configuration omits both services and partial wiring fails closed` | `Missing expected exception`, expected `RBAC_CONFIGURATION_ERROR` |

They remain due to the pre-existing deferred validation in `backend/src/modules/rbac/repositories.js`, which was not modified.

**These two failures must be preserved without modification.**

### 6.3 Diff check

`git diff --check` returned exit 0.

---

## 7. Git Inspection

| Property | Value |
|----------|-------|
| Branch | `main` |
| HEAD | `deff7cd6c90ee746e5b802ed3cf9eea1b1368a27` |
| Upstream | `origin/main` (behind by 0, ahead by 0 — all work is local working tree) |
| Working tree | 33 modified tracked files + 16 untracked new files |
| No commit, merge, push, rebase, reset, branch switch, or deletion performed |

### 7.1 Tracked modified files (pre-existing, not from this audit)

- `backend/src/middleware/tenant-cors.middleware.js`
- `backend/src/modules/auth/auth.service.js`
- `backend/src/modules/rbac/repositories.js`
- `backend/src/modules/tenant/tenant.service.js`
- `backend/src/provision-worker.js`
- `backend/src/tenant-integration.js`
- `backend/tests/auth.test.js`
- `backend/tests/frontend-origin.test.js`
- `backend/tests/tenant-frontend-origin.test.js`
- `database/src/database/registration.js`
- `database/src/index.js`
- `database/src/models/membership.model.js`
- `database/src/models/tenant-auth-model-registry.js`
- `database/src/repositories/membership.repository.js`
- `database/tests/database/index.test.js`
- `database/tests/database/registration.saga.test.js`
- `database/tests/database/tenant-auth-model-registry.test.js`

### 7.2 Untracked project groups

- `backend/src/modules/rbac/rojin-storage-adapter.js` (Phase 2 production adapter)
- `backend/tests/rbac-production-composition.test.js` (Phase 2.2 composition tests)
- Phase 1 database RBAC source/test files under `database/src/...` and `database/tests/...`
- `review/` (including this report)

---

## 8. Remaining Blocker Conditions

### Required conditions for full acceptance

| # | Condition | Status |
|---|-----------|--------|
| 1 | Restore focused adapter tests for lost cases (permission methods, role-permission removal/conflict, membership protection, system-role protection, role-in-use deletion, `scoped()` wiring, transaction-failure mapping, explicit read/write routing) | Not met — 26 tests cover core but not all edge cases |
| 2 | Fix initialization cache validation — revalidate mode, tenant status, and current database assignment on cached entries | Not met — cache keyed only by tenantId, stale success possible |
| 3 | Fail closed in production composition when `createRbacStorage` missing or adapter construction fails | Not met — silent fallback to legacy native path possible |
| 4 | Add real provisioning integration coverage — run `createRegistrationService` with real adapter through success, failure, retry, activation, restart | Not met — no real MongoDB provisioning test |

### Design/security items

5. Old in-flight provisioning operations need migration/recovery for `initialize_rbac`
6. Existing active tenants have no operator path to call `adapter.initialize({ tenantId })`
7. Provisioning-state binding approval (`allowProvisioning: true`) changes Phase 1 active-only binding rule — needs security/architecture approval
8. Existing-tenant member registration RBAC initialization remains outside this phase
9. Legacy native repository path retains pre-existing deferred validation and two known failing runtime tests
10. Phase 3 authorization routes and full authenticated HTTP integration not implemented

---

## 9. Evidence-Based Final Judgment

Phase 2's core adapter and connection ownership changes are technically sound for the normal production path, and all reported tests reproduced independently:

- **26/26** adapter tests pass
- **8/8** production composition tests pass
- **130/132** backend regression tests pass (2 pre-existing failures preserved)
- **49/49** database lifecycle tests pass
- **56/56** shutdown lifecycle tests pass

Full acceptance is withheld for four concrete conditions:
1. Lost adapter test coverage regression
2. Initialization cache revalidation defect (stale success on mode/status/database changes)
3. Legacy production fallback conflict (silent fallback to native repositories when adapter missing)
4. Missing real provisioning integration test

These are concrete conditions and do not require discarding the Phase 2 implementation. No critical tenant-isolation or data-loss defect was found in the active production path.

**Verdict: CONDITIONALLY ACCEPTED**

---

## 10. Audit Restrictions Compliance

| Restriction | Compliance |
|-------------|------------|
| No source modifications | ✅ No application or database source files modified |
| No merges | ✅ No merge operations performed |
| No commits | ✅ No commit operations performed |
| No pushes | ✅ No push operations performed |
| No resets | ✅ No reset operations performed |
| No rebases | ✅ No rebase operations performed |
| No branch switches | ✅ On `main` throughout |
| No deletions | ✅ No branches, stashes, or backups deleted |

---

*End of report.* 
