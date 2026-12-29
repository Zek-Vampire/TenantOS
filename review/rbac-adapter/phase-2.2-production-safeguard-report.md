# Phase 2.2 — Production Legacy RBAC Safeguard Report

**Scope:** Phase 2.2 only. Enforce that legacy RBAC cannot be enabled in production through caller options or composition configuration. No merge, commit, push, reset, rebase, branch switch, deletion, frontend change, or Phase 3 work was performed.

**Status:** Implementation and verification complete.

---

## 1. Paths inspected

All references to `allowLegacyRbac` were inspected:

- `backend/src/tenant-integration.js` — the only production composition function accepting the option (`createDatabaseHooks`).
- `backend/tests/fixtures/rbac-runtime.js` — the in-memory runtime fixture that opts into legacy RBAC for tests.
- `backend/tests/rbac-production-composition.test.js` — production composition tests.
- `backend/src/start.js` — standard production startup; does not accept or forward the option.
- `backend/src/modules/rbac/repositories.js` — native legacy provider fallback; does not accept `allowLegacyRbac`, and still contains the pre-existing deferred-validation state.
- `review/rbac-adapter/*.md` — documentation references only; no executable path.
- No environment variable, CLI flag, or `loadBackendConfig` field exposes `allowLegacyRbac`.

---

## 2. Source changes

### `backend/src/tenant-integration.js`

Inside `createDatabaseHooks` (lines 111-125):

```js
const allowLegacyRbac = options !== null && typeof options === 'object' &&
  !Array.isArray(options) && options.allowLegacyRbac === true;
if (allowLegacyRbac) {
  // config comes from the runtime environment; a caller option must not
  // override production protection or enable legacy RBAC in staging.
  if (config?.isProduction === true || (config?.isTest !== true && config?.isDevelopment !== true)) {
    throw new ServiceError({ code: 'RBAC_CONFIGURATION_ERROR', statusCode: 500,
      message: config?.isProduction === true
        ? 'Legacy RBAC is prohibited in production'
        : 'Legacy RBAC requires test or development configuration',
      publicMessage: 'Authorization unavailable' });
  }
}
```

Effect:
- `allowLegacyRbac: true` with production configuration throws immediately when `createDatabaseHooks` is called, before adapter/legacy selection or container build.
- The caller-provided options object cannot override `config.isProduction`; options are not merged into the runtime configuration. Passing fields such as `isProduction: false` or `isTest: true` inside the options object has no effect.
- Explicit opt-in is allowed only when the runtime configuration reports `isTest === true` or `isDevelopment === true` and `isProduction !== true`.
- Staging or config objects missing both `isTest` and `isDevelopment` are rejected for legacy opt-in.
- `allowLegacyRbac: false` and missing/false values continue through the normal production composition path: adapter selected when `createRbacStorage` exists; `RBAC_CONFIGURATION_ERROR` when required adapter dependencies are missing.
- Existing production checks for missing `createRbacStorage`, missing raw `getTenantModels`, and invalid/missing explicit master connection remain unchanged and still fail closed.
- `backend/src/modules/rbac/repositories.js` was not modified; no legacy native fallback is selected in production without the prohibited option or an explicit injected provider.

### `backend/tests/fixtures/rbac-runtime.js`

- Changed fixture runtime configuration from `NODE_ENV: 'production'` to `NODE_ENV: 'test'` so the fixture's explicit legacy opt-in is a legitimate non-production test configuration.
- Kept the fixture's explicit `{ allowLegacyRbac: true }` option in its `hooks` wrapper, with test overrides still supported.
- Existing runtime fixture tests continue to exercise the legacy path only under explicit test configuration.

### `backend/tests/rbac-production-composition.test.js`

Added/updated tests (final file has 8 passing tests):
- `production rejects allowLegacyRbac true immediately and ignores option overrides`
  - production config + `{ allowLegacyRbac: true }` → `RBAC_CONFIGURATION_ERROR`, legacy factories not called;
  - production config + `{ allowLegacyRbac: true, isProduction: false, isTest: true }` → still rejected, proving options cannot override environment config;
  - staging config + `{ allowLegacyRbac: true }` → rejected.
- `production with allowLegacyRbac false initializes the adapter path only`
  - production config + `{ allowLegacyRbac: false }` builds the adapter container; legacy factory calls remain zero; `permissionService` and `roleService` exist.
- `development and test allow explicit legacy opt-in only in non-production environments`
  - development config + explicit opt-in builds and evaluates RBAC successfully;
  - test fixture config + explicit opt-in builds and evaluates RBAC successfully;
  - test fixture with opt-in disabled fails closed.

Existing composition tests still cover:
- missing `createRbacStorage` in production fails closed without legacy activation;
- missing provider `getTenantModels` fails closed before storage creation;
- missing master connection fails closed during adapter construction;
- production selects adapter path only when both adapter and legacy dependencies exist;
- valid production dependencies build the container.

---

## 3. Test results

Temporary MongoDB 9.0.9 replica set `tenantos-rs` on `127.0.0.1:27019` was started, initialized with `review/rbac-adapter/init-replica-set.cjs`, and stopped/removed after the run.

| Suite | Command | Result |
|---|---|---|
| Adapter unit + production composition | `node --test review/rbac-adapter/rojin-storage-adapter.test.js backend/tests/rbac-production-composition.test.js` | **34 pass, 0 fail**; exit 0 |
| Database unit | `cd database && node --test tests/database/*.test.js` | **541 pass, 0 fail**; exit 0 |
| Real adapter integration | `TENANTOS_TEST_MONGODB_RS_URI='mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true' node --test review/rbac-adapter/rojin-real-mongodb.integration.test.js` | **7 pass, 0 fail**; exit 0 |
| Real provisioning + RBAC persistence | `TENANTOS_TEST_MONGODB_RS_URI='mongodb://127.0.0.1:27019/?replicaSet=tenantos-rs&directConnection=true' node --test review/rbac-adapter/rbac-provisioning.integration.test.js database/tests/integration/rbac-persistence.integration.test.js` | **2 pass, 0 fail**; exit 0 |
| Tenant lifecycle | `cd database && node --test tests/database/tenant-connection-manager.lifecycle.test.js tests/database/tenant-connection-manager.test.js tests/database/tenant-database-provider.test.js tests/database/master-connection.test.js` | **49 pass, 0 fail**; exit 0 |
| Shutdown lifecycle | `node --test backend/tests/server.lifecycle.test.js` | **56 pass, 0 fail**; exit 0 |
| Backend regression set | `node --test backend/tests/rbac-runtime.test.js backend/tests/rbac.test.js backend/tests/permission.middleware.test.js backend/tests/authorization.middleware.test.js backend/integration/rbac-middleware.js backend/tests/tenant-integration.test.js backend/tests/services.test.js backend/tests/rbac-production-composition.test.js` | **132 total, 130 pass, 2 fail**; exit 1 |

### Known failures unchanged

The same two pre-existing `backend/tests/rbac-runtime.test.js` failures remain unchanged at the same lines and with the same assertion:
- line 79 — `production refuses absent, incomplete or malformed RBAC dependencies` (`Missing expected exception`, expected `RBAC_CONFIGURATION_ERROR`)
- line 88 — `tenant-only test configuration omits both services and partial wiring fails closed` (`Missing expected exception`, expected `RBAC_CONFIGURATION_ERROR`)

They remain due to the pre-existing deferred validation in `backend/src/modules/rbac/repositories.js`, which was not modified.

Additional auth check: `node --test backend/tests/auth-storage.test.js backend/tests/auth.test.js` → **37 total, 36 pass, 1 fail** at the pre-existing `backend/tests/auth.test.js:183` failure associated with the pre-existing `auth.service.js` working-tree change; unchanged and unrelated.

`git diff --check` returned exit 0.

---

## 4. Git state

- Branch: `main`
- HEAD: `deff7cd6c90ee746e5b802ed3cf9eea1b1368a27`
- No merge, commit, push, rebase, reset, branch switch, or deletion was performed.
- Existing working-tree changes are preserved:
  - `backend/src/middleware/tenant-cors.middleware.js`
  - `backend/src/modules/auth/auth.service.js`
  - `backend/src/modules/rbac/repositories.js`
  - `backend/src/modules/tenant/tenant.service.js`
  - `backend/src/tenant-integration.js` (pre-existing frontend-origin hunk preserved)
  - `backend/tests/auth.test.js`
  - `backend/tests/fixtures/rbac-runtime.js` (Phase 2.1/2.2 fixture changes)
  - `backend/tests/frontend-origin.test.js`
  - `backend/tests/tenant-frontend-origin.test.js`
  - Existing Phase 1/2 database RBAC working-tree files and tests
- Phase 2.2 source changes: `backend/src/tenant-integration.js`, `backend/tests/fixtures/rbac-runtime.js`, `backend/tests/rbac-production-composition.test.js`, plus this report.
- Temporary replica-set process and temporary data/log files were stopped and removed. No test databases were left.

---

## 5. Remaining blockers

No Phase 2.2 blocker remains. Existing out-of-scope follow-ups are unchanged:
1. Old five-step provisioning operations need migration/recovery for `initialize_rbac`.
2. Existing active tenant initialization operator path is not implemented.
3. Provisioning-state binding policy approval remains outstanding.
4. Existing-tenant member registration RBAC initialization remains outside this phase.
5. Legacy native repository path retains its pre-existing deferred validation and two known failing runtime tests.
6. Pre-existing `auth.test.js`/`auth.service.js` mismatch remains outside Phase 2.2.
7. Phase 3 authorization routes and full authenticated HTTP integration remain not implemented.
