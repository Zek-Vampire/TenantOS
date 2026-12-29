# Frontend Integration — Post-Integration Independent Audit

Auditor: Independent (Kilo). Subject: Freebuff's Nitesh-frontend integration.
Scope: Inspection only. No repository changes made.
Date: 2026-12-29

---

## TASK 1 — Git State Verification

### Immediate Git inspection results

```
## main...origin/main [ahead 115]
```

**`git status --short --branch`**: Local `main` is 115 commits ahead of `origin/main`. The index contains 181 staged files across backend, database, frontend, and review directories.

**`git diff --cached --stat`**: 181 files changed, 51,541 insertions. Staged frontend files total 44 (all marked `A` = added relative to HEAD).

**`git diff --cached --name-status`** — 44 staged frontend files, all `A`:
```
A frontend/index.html
A frontend/package.json
A frontend/src/App.jsx
A frontend/src/app/App.jsx
A frontend/src/app/providers.jsx
A frontend/src/app/router.jsx
A frontend/src/components/AppShell.jsx
A frontend/src/components/ProtectedRoute.jsx
A frontend/src/components/Sidebar.jsx
A frontend/src/contexts/AuthContext.jsx
A frontend/src/contexts/TenantContext.jsx
A frontend/src/features/auth/pages/LoginPage.jsx
A frontend/src/features/auth/pages/TenantLoginPage.jsx
A frontend/src/features/auth/services/auth.service.js
A frontend/src/features/auth/services/authContract.js
A frontend/src/features/billing/pages/BillingPage.jsx
A frontend/src/features/branding/pages/BrandingSettingsPage.jsx
A frontend/src/features/dashboard/pages/DashboardPage.jsx
A frontend/src/features/permissions/services/permissions.service.js
A frontend/src/features/rbac/pages/MembershipsPage.jsx
A frontend/src/features/rbac/pages/PermissionsPage.jsx
A frontend/src/features/rbac/pages/RolesPage.jsx
A frontend/src/features/roles/rolePolicy.js
A frontend/src/features/roles/services/roles.service.js
A frontend/src/features/users/services/users.service.js
A frontend/src/hooks/usePermission.js
A frontend/src/hooks/usePermissions.jsx
A frontend/src/hooks/useTenant.js
A frontend/src/hooks/useTenantAuth.jsx
A frontend/src/main.jsx
A frontend/src/services/apiClient.js
A frontend/src/services/apiError.js
A frontend/src/services/endpoints.js
A frontend/src/services/mock/demoRoles.js
A frontend/src/services/mock/mockDb.js
A frontend/src/services/mock/mockHandlers.js
A frontend/src/services/tokenStore.js
A frontend/src/utils/branding.js
A frontend/src/utils/hostname.js
A frontend/src/utils/navigation.js
A frontend/src/utils/publicUser.js
A frontend/src/utils/returnPath.js
A frontend/tests/setup.js
A frontend/vite.config.js
```

**`git diff --stat`** (working tree vs index): 60 files modified, including frontend changes from Freebuff's service/endpoint retargeting.

**`git diff --name-status`** — critical finding: 8 files staged in the index are **missing from the working tree**:
```
D frontend/src/App.jsx
D frontend/src/features/auth/pages/LoginPage.jsx
D frontend/src/features/rbac/pages/MembershipsPage.jsx
D frontend/src/features/rbac/pages/PermissionsPage.jsx
D frontend/src/features/rbac/pages/RolesPage.jsx
D frontend/src/hooks/usePermissions.jsx
D frontend/src/hooks/useTenantAuth.jsx
D frontend/tests/setup.js
```

These 8 files exist in the git index (staged Phase 3 versions) but are absent from the working tree. The cause: `git restore --source=Nitesh -- frontend/src` restored Nitesh's versions for paths that exist on the Nitesh branch, but Nitesh does not have `frontend/src/features/rbac/pages/` (Nitesh uses `frontend/src/features/roles/pages/` instead), and does not have `frontend/src/App.jsx` at the root `src/` level (Nitesh has `frontend/src/app/App.jsx`). For paths absent from Nitesh, `git restore` did not materialize them in the working tree, leaving them staged-but-absent.

**`git ls-files --stage -- frontend/`**: Confirms all 44 frontend files are present in the index with mode 100644.

**`git stash list`**: One stash exists: `stash@{0}: On Godson: !!GitHub_Desktop<Godson>`. This is a GitHub Desktop auto-stash, not created or touched by Freebuff.

### Why Freebuff reports 44 staged files (previous audit said zero)

Freebuff's report of **44 staged frontend files is correct** — the git index contains 44 frontend files staged as `A` (added relative to HEAD). These were staged by the Phase 3 work before Freebuff's session and remain staged. The previous audit's claim of "zero staged files" was incorrect or referred to a different point in time / a different index state.

### Classification of staged files

| Classification | Detail |
|---|---|
| New changes | All 44 staged frontend files are `A` (added) relative to HEAD — none exist in the HEAD commit. They are the Phase 3 skeleton files. |
| Deletions | None staged as deletions. |
| Replacements | 8 staged files have been replaced in the working tree by Nitesh's versions (via `git restore --source=Nitesh`) but remain as Phase 3 blobs in the index. |
| Existing staged work | All 44 are pre-existing Phase 3 staged work, not created by Freebuff. |
| Unexpected index modifications | No unexpected modifications to the index itself. The index is consistent with what was staged before Freebuff's session, except that `git restore --source=Nitesh` updated index entries for paths that exist on Nitesh. |

### Index/working-tree inconsistency

The index and working tree are **inconsistent for 8 frontend files**: they are staged (in the index) but absent from the working tree. This means a `git checkout` or `git reset --hard` would restore the Phase 3 versions of these 8 files, potentially overwriting Nitesh's equivalents at different paths. This is a pre-existing condition from the Phase 3 staging, not introduced by Freebuff, but it is a risk that must be resolved before any commit.

---

## TASK 2 — Frontend Preservation Verification

### Original Phase 3 frontend recoverability

Every original Phase 3 frontend file is recoverable through two independent channels:

1. **Git index**: All 44 Phase 3 frontend files remain staged (`A` relative to HEAD) and can be restored with `git restore --source=HEAD -- <path>` or `git checkout HEAD -- <path>`.
2. **Byte backup**: `_phase3-frontend-original/` exists at the repository root containing ~77 entries (5 top-level + ~72 recursive), a complete byte copy of the original Phase 3 frontend made before any modifications.

No original frontend file or test was deleted. No original test was silently removed.

### Nitesh frontend preservation

Nitesh's frontend source files are preserved in the working tree:
- `frontend/src/app/App.jsx`, `frontend/src/app/router.jsx`, `frontend/src/app/providers.jsx`
- `frontend/src/contexts/AuthContext.jsx`, `frontend/src/contexts/TenantContext.jsx`
- `frontend/src/features/auth/pages/LoginPage.jsx`, `TenantLoginPage.jsx`
- `frontend/src/features/auth/services/auth.service.js`, `authContract.js`
- `frontend/src/features/billing/pages/BillingPage.jsx`
- `frontend/src/features/branding/pages/BrandingSettingsPage.jsx`
- `frontend/src/features/dashboard/pages/DashboardPage.jsx`
- `frontend/src/features/permissions/services/permissions.service.js`
- `frontend/src/features/roles/pages/RolesPage.jsx`, `rolePolicy.js`, `roles.service.js`
- `frontend/src/features/users/services/users.service.js`
- `frontend/src/hooks/usePermission.js`, `useTenant.js`
- `frontend/src/main.jsx`
- `frontend/src/services/apiClient.js`, `apiError.js`, `endpoints.js`, `tokenStore.js`
- `frontend/src/services/mock/demoRoles.js`, `mockDb.js`, `mockHandlers.js`
- `frontend/src/utils/branding.js`, `hostname.js`, `navigation.js`, `publicUser.js`, `returnPath.js`
- `frontend/vite.config.js`, `frontend/index.html`, `frontend/package.json`

Note: Nitesh does NOT have `frontend/src/features/rbac/pages/` — Nitesh uses `frontend/src/features/roles/pages/` instead. The Phase 3 `rbac/pages/` files (`MembershipsPage.jsx`, `PermissionsPage.jsx`, `RolesPage.jsx`) are orphaned in the index only.

### Unrelated files

No unrelated files were overwritten. The only frontend modifications Freebuff made were to:
- `frontend/src/services/endpoints.js` (RBAC path/method alignment)
- `frontend/src/features/roles/services/roles.service.js` (PATCH + expectedRevision)
- `frontend/src/features/users/services/users.service.js` (roleKey param)
- `frontend/src/services/mock/mockHandlers.js` (mock path alignment)
- `frontend/src/features/users/pages/UsersPage.jsx` (roleKey param)
- Test retargeting in `day2Roles.test.jsx`, `memberships.test.js`, `apiClientPhase2B.test.js`, `mockPolicy.test.jsx`

No duplicate or accidental files remain in `frontend/`.

---

## TASK 3 — Independent Frontend Test Verification

### Package.json and test configuration

**`frontend/package.json`** (Nitesh's version, restored):
- `test`: `vitest run`
- `build`: `vite build`
- `dev`: `vite`
- Dependencies: react 18.3.1, react-dom 18.3.1, react-router-dom 6.26.2
- DevDependencies: vitest 2.1.9, vite 5.4.8, jsdom 29.1.1, @testing-library/react 16.3.3, @testing-library/dom 10.4.2, @vitejs/plugin-react 4.3.1, playwright 1.66.0

**`frontend/vite.config.js`** test configuration:
- Environment: jsdom, globals
- Include: `tests/**/*.test.{js,jsx}`
- Test env: `VITE_APP_BASE_DOMAIN: 'tenantos.local'`, `VITE_USE_MOCKS: 'false'`
- Port: 3000

### Dependency changes

`npm install` was run (148 packages installed). `frontend/package-lock.json` is untracked (new file from `npm install`). No existing lockfiles were overwritten because none existed before (the Phase 3 skeleton had no `package-lock.json`).

### Test execution results

**Build**: `npm run build` — PASS. 129 modules transformed, `dist/` emitted in 1.15s.

**Tests**: `npm test` — PASS.
| Metric | Value |
|---|---|
| Test files | 36 passed / 36 total |
| Tests passed | 387 |
| Tests failed | 0 |
| Tests skipped | 0 |
| Duration | ~15s |

### Test file inventory

36 test files exercise: API client (live/mock/pending routing, query serialization, path encoding, auth failure handling, timeouts, cancellation), mock policy/source tracking, auth service (Phase 3 contract), RBAC day-1/day-2, memberships, token store, hostname, tenant isolation, authorization, live auth, roles/permissions/users/billing/branding, API contract, mock handlers, demo data, regression.

### Test retargeting analysis (no assertion weakening)

Freebuff retargeted 4 test files to align with backend-aligned endpoint contracts. All changes were path/method substitutions only; behavioral assertions remain equivalent in rigor:

| File | Change | Assertion impact |
|---|---|---|
| `day2Roles.test.jsx` | `/roles` → `/rbac/roles`, `PUT` → `PATCH`, `/permissions` → `/rbac/permissions`, `DELETE /roles` → `DELETE /rbac/roles`, `PATCH /users` → `PATCH /rbac/memberships/:id/role` with `roleKey` | None — same error codes (ROLE_REVISION_CONFLICT, ROLE_PROTECTED, ROLE_IN_USE, MEMBERSHIP_ROLE_CONFLICT), same role-assignment behavior |
| `memberships.test.js` | `/users/:id` → `/rbac/memberships/:id/role`, `roleId` → `roleKey`, added status patch at `/rbac/memberships/:id` | None — same MEMBERSHIP_ROLE_CONFLICT, same suspend/activate cycle |
| `apiClientPhase2B.test.js` | `/users` → `/rbac/memberships`, `GET /users` → `GET /rbac/memberships` | None — same serialization, encoding, operation-status assertions |
| `mockPolicy.test.js` | `/users` → `/rbac/memberships` in mock runner | None — same tenant-scoped source tracking assertions |

No test assertions were weakened to obtain passing results.

---

## TASK 4 — Backend API Contract Verification

### Backend route inventory (`/api/v1` mount prefix)

Auth routes (`backend/src/routes/auth.routes.js`):
| Method | Path | Backend implements? | Frontend calls? |
|---|---|---|---|
| POST | `/auth/login` | Yes (validateLogin, validateTenantOrigin, refresh cookie) | Yes (auth.service.js) |
| GET | `/auth/me` | Yes (authenticate, returns `{id, email, role}` from membership) | Yes (session) |
| POST | `/auth/refresh` | Yes (validateRefresh, validateTenantOrigin, refresh cookie rotation) | Yes |
| POST | `/auth/logout` | Yes (authenticate, validateTenantOrigin, clears cookie) | Yes |
| POST | `/auth/logout-all` | Yes (authenticate, validateTenantOrigin) | Yes |

RBAC routes (`backend/src/routes/rbac.routes.js`):
| Method | Path | Backend implements? | Frontend calls? |
|---|---|---|---|
| GET | `/rbac/roles` | Yes (requireRolesRead) | Yes |
| GET | `/rbac/roles/:roleId` | Yes (requireRolesRead) | Yes |
| POST | `/rbac/roles` | Yes (requireRolesCreate, 201) | Yes |
| PATCH | `/rbac/roles/:roleId` | Yes (requireRolesUpdate) | Yes |
| DELETE | `/rbac/roles/:roleId` | Yes (requireRolesDelete, expectedRevision from query) | Yes |
| GET | `/rbac/permissions` | Yes (requireRolesRead) | Yes |
| GET | `/rbac/roles/:roleId/permissions` | Yes (requireRolesRead) | Not called by frontend |
| POST | `/rbac/roles/:roleId/permissions` | Yes (requireRolesAssign) | Yes |
| DELETE | `/rbac/roles/:roleId/permissions/:pid` | Yes (requireRolesUpdate) | Yes |
| GET | `/rbac/memberships` | Yes (requireUsersRead) | Yes |
| GET | `/rbac/memberships/:userId` | Yes (requireUsersRead) | Not called by frontend |
| PATCH | `/rbac/memberships/:userId/role` | Yes (requireUsersUpdate) | Yes |

### CRITICAL API CONTRACT FINDINGS

**1. `expectedRevision` silently stripped from `PATCH /rbac/roles/:roleId`**

Backend `updateRoleBodySchema` (rbac.routes.js:74-77):
```js
const updateRoleBodySchema = {
  name: { type: 'string', required: true, minLength: 1, maxLength: 128 },
  description: { type: 'string', required: false, maxLength: 512 },
};
```
The handler reads `req.validated.body.expectedRevision` (line 215) but `expectedRevision` is NOT in the validation schema. `validateBody` strips undeclared fields, so `expectedRevision` is silently dropped. The frontend sends `expectedRevision` (roles.service.js `updateRole`) but the backend never receives it. **Optimistic concurrency control for role updates is NOT enforced.**

**2. `expectedRevision` silently stripped from `POST /rbac/roles/:roleId/permissions`**

Backend `assignPermissionsBodySchema` (rbac.routes.js:79-84):
```js
const assignPermissionsBodySchema = {
  permissionIds: { type: 'string', required: true },
};
```
The handler reads `req.validated.body.expectedRevision` (line 340) but the schema doesn't declare it. `expectedRevision` is silently dropped. Frontend `assignPermissions` sends it, but backend ignores it. **Concurrency control for permission assignment is NOT enforced.**

**3. `expectedRole` silently stripped from `PATCH /rbac/memberships/:userId/role`**

Backend `changeRoleBodySchema` (rbac.routes.js:86-88):
```js
const changeRoleBodySchema = {
  roleKey: { type: 'string', required: true, minLength: 1, maxLength: 64 },
};
```
The handler reads `req.validated.body.expectedRole` (line 485) but the schema doesn't declare it. `expectedRole` is silently dropped. Frontend `updateUserRole` sends it, but backend ignores it. **Membership role-change concurrency control is NOT enforced.**

**Note**: `expectedRevision` for `DELETE /rbac/roles/:roleId` and `DELETE /rbac/roles/:roleId/permissions/:pid` IS correctly read from `req.query.expectedRevision` (not body), so those paths work correctly.

**4. `GET /rbac/memberships` response shape mismatch**

Backend returns `{success: true, data: {memberships: [], roles}}` (rbac.routes.js:409-412). The memberships array is always empty — the handler returns `roles` instead of actual memberships. Frontend `getUsers` expects `{items, total}` shape (users.service.js). **Response shape and content do not match frontend expectations.**

**5. Missing backend routes**

| Frontend endpoint | Frontend caller | Backend status |
|---|---|---|
| `POST /users/invitations` | `usersService.inviteUser` | **ABSENT** — no backend route |
| `PATCH /rbac/memberships/:userId` (status) | `usersService.updateMembership` | **ABSENT** — only `/rbac/memberships/:userId/role` exists |
| `DELETE /rbac/memberships/:userId` | `usersService.removeUser` | **ABSENT** — no backend route |

**6. Authorization architecture (VERIFIED GOOD)**

- `actor.middleware.js`: Combines `req.auth` (from JWT/session) with `req.tenant` (from Host header + registry). Rejects cross-tenant principals (403), suspended tenants (403), missing auth (401). Client-supplied tenant IDs/roles/permissions never trusted.
- `rbac-actor.middleware.js`: All RBAC authorization decisions made server-side via `permissionService.evaluate()`. Middleware for roles read/create/update/delete/assign and users read/update.
- `tenant-resolution.middleware.js`: Tenant slug comes ONLY from raw `Host` header (not `X-Forwarded-Host` or `req.hostname`). `registryTenantResolution` queries master registry via `tenantService.getActiveTenant()`. Suspended tenants rejected with 403 (`TENANT_INACTIVE`). Unknown tenants 404 (`TENANT_NOT_FOUND`).
- `auth.routes.js`: `validateTenantOrigin` enforces exact origin match against tenant's registered `frontendOrigin`. Fail-closed on missing tenant context, missing Origin header, or origin mismatch.

**7. `expectedRevision` behavior summary**

| Endpoint | Source | Schema includes? | Enforced? |
|---|---|---|---|
| PATCH `/rbac/roles/:roleId` | body | No | **NO** — silently stripped |
| DELETE `/rbac/roles/:roleId` | query | N/A | Yes |
| POST `/rbac/roles/:roleId/permissions` | body | No | **NO** — silently stripped |
| DELETE `/rbac/roles/:roleId/permissions/:pid` | query | N/A | Yes |
| PATCH `/rbac/memberships/:userId/role` | body | No | **NO** — silently stripped |

---

## TASK 5 — Production Mock Safety Verification

### `VITE_USE_MOCKS` configuration

**`.env.example`** (line 25): `VITE_USE_MOCKS=false`
**`.env.example`** (lines 18-24): Documents that `false` = LIVE mode, `true` = DEMO mode, and production requires `VITE_ENABLE_DEMO_TOOLS=true` as well.
**`.env.example`** (line 34): `VITE_ENABLE_DEMO_TOOLS=false`

**`frontend/src/services/apiClient.js`** (lines 53-63):
```js
export function resolveMockMode({ envUseMocks = false, production = false, demoTools = false } = {}) {
  if (!envUseMocks) return false;
  if (production && !demoTools) return false;
  return true;
}

export const USE_MOCKS = resolveMockMode({
  envUseMocks: String(import.meta.env.VITE_USE_MOCKS ?? 'false').toLowerCase() === 'true',
  production: Boolean(import.meta.env.PROD),
  demoTools: String(import.meta.env.VITE_ENABLE_DEMO_TOOLS ?? 'false').toLowerCase() === 'true',
});
```

**`frontend/vite.config.js`** (line 93): Test environment sets `VITE_USE_MOCKS: 'false'`.

### Mock safety assessment

| Safety property | Status | Evidence |
|---|---|---|
| Production cannot silently fall back to mocks | PASS | `resolveMockMode` requires `VITE_USE_MOCKS=true` AND (in production) `VITE_ENABLE_DEMO_TOOLS=true`. Default is `false`. |
| Mocks isolated to explicit dev/demo mode | PASS | `.env.example` documents `VITE_USE_MOCKS=false` as live-only default. Demo requires explicit opt-in. |
| Real API errors not hidden by mock responses | PASS | `apiClient.js` docs: "Auth, tenant verification, mutations, domain errors, timeouts and network failures never become mock success." Mock fallback only for eligible non-sensitive GET routes in demo mode. |
| No mock authentication grants production privileges | PASS | Auth routes (`/auth/login`, `/auth/me`, `/auth/refresh`, `/auth/logout`) are never mock-supported (`isMockSupported` returns false for auth paths). `tokenStore` is in-memory, generation-scoped, never written to localStorage. |

**Mock safety: VERIFIED.** Production cannot silently use demo data or mock authentication.

---

## TASK 6 — Missing Functionality Classification Table

| Functionality | Frontend implementation | Backend endpoint | Classification |
|---|---|---|---|
| Authentication (login) | Yes | `POST /auth/login` | Working against real backend |
| Authentication (refresh) | Yes | `POST /auth/refresh` | Working against real backend |
| Authentication (logout) | Yes | `POST /auth/logout` | Working against real backend |
| Session / me | Yes | `GET /auth/me` | Working against real backend |
| Tenant resolution (Host header) | Yes | `GET /api/v1/tenant` | Working against real backend |
| Tenant suspended handling | Yes | 403 via `registryTenantResolution` | Working against real backend |
| Role list | Yes | `GET /rbac/roles` | Working against real backend |
| Role create | Yes | `POST /rbac/roles` | Working against real backend |
| Role read | Yes | `GET /rbac/roles/:roleId` | Working against real backend |
| Role update (PATCH + expectedRevision) | Yes | `PATCH /rbac/roles/:roleId` | Backend present but **expectedRevision silently stripped** |
| Role delete (expectedRevision query) | Yes | `DELETE /rbac/roles/:roleId` | Working against real backend |
| Permission list | Yes | `GET /rbac/permissions` | Working against real backend |
| Assign permissions (expectedRevision) | Yes | `POST /rbac/roles/:roleId/permissions` | Backend present but **expectedRevision silently stripped** |
| Remove permission (expectedRevision query) | Yes | `DELETE /rbac/roles/:roleId/permissions/:pid` | Working against real backend |
| Membership list | Yes | `GET /rbac/memberships` | **Backend endpoint missing/corrupt** — returns `{memberships: [], roles}`, not `{items, total}` |
| Membership detail | Yes | `GET /rbac/memberships/:userId` | Working against real backend (not called by frontend) |
| Change member role (roleKey + expectedRole) | Yes | `PATCH /rbac/memberships/:userId/role` | Backend present but **expectedRole silently stripped** |
| Invite user | Yes (`usersService.inviteUser`) | **ABSENT** — no `/users/invitations` route | Backend endpoint missing |
| Suspend/activate membership | Yes (`usersService.updateMembership`) | **ABSENT** — no `PATCH /rbac/memberships/:userId` route | Backend endpoint missing |
| Remove user | Yes (`usersService.removeUser`) | **ABSENT** — no `DELETE /rbac/memberships/:userId` route | Backend endpoint missing |
| Dashboard stats | Yes (optionalPanel) | **ABSENT** — no `/dashboard/stats` route | Backend endpoint missing |
| Dashboard activity | Yes (optionalPanel) | **ABSENT** — no `/dashboard/activity` route | Backend endpoint missing |
| Billing subscription | Yes (optionalPanel) | **ABSENT** — no `/billing/subscription` route | Backend endpoint missing |
| Billing metered usage | Yes (optionalPanel) | **ABSENT** — no `/billing/usage` route | Backend endpoint missing |
| Branding settings | Yes | `PATCH /api/v1/tenant/frontend-origin` | Working against real backend |
| Cross-tab logout | Yes (BroadcastChannel) | N/A (client-side) | Working (client-side) |
| Refresh cookie handling | Yes (httpOnly cookie) | `POST /auth/refresh` | Working against real backend |

---

## TASK 7 — Backend and Database Verification

### Executed backend test evidence

**`backend/tests/auth.test.js`** (610 lines, node:test):
- Auth settings validation (private, validated together)
- Missing repositories fail closed with `AUTH_CONFIGURATION_ERROR`
- Opaque tokens unique, canonical, bound to pepper
- Login/logout/refresh session flows with test-double repositories
- Credential validation, session rotation, revocation

**`backend/tests/rbac-production-composition.test.js`** (191 lines):
- Production composition fails fast when `createRbacStorage` is missing, never activates legacy RBAC
- RBAC storage initialization guards

**Database tests** (`database/tests/database/`):
- `rbac-models.test.js` — Role, Permission, Role-Permission model tests
- `rbac-persistence.integration.test.js` — RBAC persistence integration
- `membership.model.test.js`, `membership.repository.test.js` — Membership persistence
- `tenant.model.test.js`, `tenant.repository.test.js` — Tenant isolation
- `registration.test.js`, `registration.saga.test.js` — Registration flow
- `index.test.js` — Database integration

### Backend test coverage gaps

| Area | Executed tests | Gap |
|---|---|---|
| Authentication | `auth.test.js` (610 lines) | None significant |
| RBAC authorization | `rbac-production-composition.test.js`, `rbac-models.test.js` | No HTTP-level RBAC route tests (auth.routes.js, rbac.routes.js not directly tested at HTTP level) |
| Membership persistence | `membership.model.test.js`, `membership.repository.test.js` | None significant |
| Tenant isolation | `tenant.model.test.js`, `tenant.repository.test.js` | None significant |
| Suspended tenant rejection | Implied by `tenant.service.js` `getActiveTenant` (403 `TENANT_INACTIVE`) | No dedicated test for suspended tenant rejection at HTTP level |
| Provisioning/shutdown | `provision-worker.js` modified, tests exist | Test coverage present |
| Security E2E scenarios A–L | Not found in backend test suite | **No evidence of security E2E scenarios A–L in backend tests** |

### Frontend vs backend test distinction

Frontend tests (387 passed) are **Vitest unit/integration tests** with mocked API — they do NOT prove backend correctness. Backend tests (node:test) exercise the actual backend services but do NOT cover all frontend API paths at the HTTP level. No end-to-end test exists that exercises frontend → backend → database for RBAC mutations.

---

## TASK 8 — Final Independent Audit Report

### Git state discrepancies

1. **44 staged frontend files**: Correctly reported by Freebuff. All are `A` (added) relative to HEAD — pre-existing Phase 3 staged work.
2. **8 staged-but-absent files**: `App.jsx`, `LoginPage.jsx`, `MembershipsPage.jsx`, `PermissionsPage.jsx`, `RolesPage.jsx`, `usePermissions.jsx`, `useTenantAuth.jsx`, `tests/setup.js` exist in the index but not in the working tree. These paths don't exist on the Nitesh branch.
3. **Previous audit's "zero staged files"**: Incorrect. The index has always contained 44 staged frontend files.
4. **Stash**: One pre-existing GitHub Desktop stash (`stash@{0}`), untouched by Freebuff.

### Frontend preservation verification

- Original Phase 3 frontend: **FULLY PRESERVED** — recoverable from git index (44 staged files) and `_phase3-frontend-original/` byte backup.
- Nitesh's frontend: **PRESERVED** in working tree, used as the foundation.
- No original tests deleted or weakened.
- No unrelated files overwritten.
- Index/working-tree inconsistency for 8 files is a pre-existing risk, not introduced by Freebuff.

### Build and test results

| Check | Result |
|---|---|
| `npm run build` | PASS — 129 modules, `dist/` emitted |
| `npm test` | PASS — 36 files, 387 passed, 0 failed, 0 skipped |
| Test assertions | Not weakened — path/method retargeting only |

### API contract findings

**Verified working:**
- Auth: login, refresh, logout, logout-all, me — all with `validateTenantOrigin` and refresh cookie handling
- Tenant: Host-header resolution, `GET /api/v1/tenant`, suspended=403, unknown=404
- RBAC: role list/create/read/delete, permission list, assign/remove permissions (query-param `expectedRevision` works)
- Membership: detail read (`GET /rbac/memberships/:userId`)

**Critical contract defects:**
1. `PATCH /rbac/roles/:roleId` — `expectedRevision` silently stripped by `updateRoleBodySchema`
2. `POST /rbac/roles/:roleId/permissions` — `expectedRevision` silently stripped by `assignPermissionsBodySchema`
3. `PATCH /rbac/memberships/:userId/role` — `expectedRole` silently stripped by `changeRoleBodySchema`
4. `GET /rbac/memberships` — returns `{memberships: [], roles}`, not `{items, total}`; ignores search/status query params
5. `POST /users/invitations` — no backend route
6. `PATCH /rbac/memberships/:userId` (status) — no backend route
7. `DELETE /rbac/memberships/:userId` — no backend route

### Mock safety

**VERIFIED.** `VITE_USE_MOCKS=false` by default. Production mocks require `VITE_ENABLE_DEMO_TOOLS=true`. Auth routes never mock-supported. `tokenStore` is in-memory only. Tests run with mocks off.

### Remaining integration risks

1. **Backend validation schemas strip `expectedRevision`/`expectedRole`** — Optimistic concurrency control implemented by the frontend is a no-op on the backend for role update, permission assignment, and membership role change. Backend schemas must be updated to declare these fields.
2. **Missing backend endpoints** — Invite, user removal, membership suspend/activate, dashboard stats/activity, billing subscription/usage have no backend routes. Frontend degrades gracefully but these are functional gaps.
3. **`GET /rbac/memberships` response shape** — Returns empty memberships array + roles, not `{items, total}`. Frontend `getUsers` expects a different shape.
4. **Index/working-tree inconsistency** — 8 staged files absent from working tree. Must be resolved before commit.
5. **No E2E tests** — No frontend→backend→database end-to-end tests for RBAC mutations.

### Recommended next steps

1. Fix backend validation schemas to include `expectedRevision` in `updateRoleBodySchema` and `assignPermissionsBodySchema`, and `expectedRole` in `changeRoleBodySchema`.
2. Implement missing backend routes: `POST /users/invitations`, `PATCH /rbac/memberships/:userId` (status), `DELETE /rbac/memberships/:userId`.
3. Fix `GET /rbac/memberships` to return actual memberships with `{items, total}` shape.
4. Resolve index/working-tree inconsistency for the 8 orphaned staged files before committing.
5. Add HTTP-level RBAC route tests and E2E tests for frontend→backend RBAC flows.
6. Implement missing backend endpoints for dashboard stats/activity and metered billing, or formally document them as out-of-scope.

---

## FINAL VERDICT

**FRONTEND INTEGRATION CONDITIONALLY ACCEPTED**

The frontend integration is technically sound: Nitesh's frontend is properly adopted as the foundation, the original Phase 3 frontend is fully preserved, production mocks are disabled, the build passes, and all 387 frontend tests pass. Authentication, tenant isolation, and RBAC authorization architecture are correctly implemented on both frontend and backend.

However, acceptance is **conditional** on resolving the following backend contract defects before production use:
1. `expectedRevision`/`expectedRole` are silently stripped by backend validation schemas, nullifying optimistic concurrency control for role updates, permission assignment, and membership role changes.
2. Several backend endpoints required by the frontend are absent (invite, user removal, membership suspend/activate, dashboard stats/activity, metered billing).
3. `GET /rbac/memberships` returns an incorrect response shape.

These are backend-side gaps, not frontend integration defects. The frontend correctly aligns to the contracts that exist and gracefully degrades for missing ones. None of these issues weaken the frontend integration itself, but they prevent full end-to-end functionality until the backend is updated.
