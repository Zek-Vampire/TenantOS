# TENANTOS — FRONTEND REGRESSION TEST PLAN

**Inspection date:** 2026-12-28
**Target:** Integrated TenantOS frontend (Nitesh's mature UI + Phase 3 RBAC/auth integration)
**Status:** Inspection-only. No tests executed yet — `vite` not installed, no test runner configured.

---

## 1. Test Environment Requirements

### Prerequisites (Not Yet Installed)
| Dependency | Version | Purpose |
|------------|---------|---------|
| `vite` | ^5.4.8 | Build tool and dev server |
| `vitest` | ^2.1.9 | Unit test runner |
| `@testing-library/react` | ^16.3.3 | React component testing |
| `@testing-library/user-event` | ^14.5.2 | User interaction simulation |
| `jsdom` | ^25.0.1 | DOM simulation for tests |

### Installation Command
```bash
cd frontend && npm install
```

### Test Execution Commands
```bash
# Run all frontend tests
cd frontend && npm test

# Run production build
cd frontend && npm run build

# Run development server
cd frontend && npm run dev
```

---

## 2. Existing Frontend Tests (Nitesh's Branch)

Nitesh's frontend branch contains 40+ test files. These were NOT executed during this audit because `vite`/`vitest` is not installed in the working tree.

### Test Files Identified in Nitesh Branch
| Test File | Purpose |
|-----------|---------|
| `frontend/tests/themeRefinement.test.jsx` | Theme refinement validation |
| `frontend/src/features/auth/pages/TenantLoginPage.test.jsx` (if exists) | Login page tests |
| `frontend/src/features/roles/pages/RolesPage.test.jsx` (if exists) | Role management tests |
| `frontend/src/features/users/pages/UsersPage.test.jsx` (if exists) | User management tests |
| `frontend/src/features/permissions/services/permissions.service.test.jsx` (if exists) | Permission service tests |
| Additional feature tests across billing, branding, dashboard |

**Status:** Not executed. Cannot verify pass/fail without installing vitest.

---

## 3. Phase 3 Frontend Tests

### Existing Test Files
| File | Purpose |
|------|---------|
| `frontend/tests/setup.js` | Vitest jsdom setup with cleanup after each test |

**Status:** Minimal. No actual test cases written yet.

### Tests to Create (Priority Order)

#### A. Authentication Tests
| Test File | Test Cases |
|-----------|------------|
| `frontend/tests/auth/login.test.jsx` | Successful login with valid credentials; Rejected login with invalid credentials; Empty email/password validation; Login success redirects to dashboard; Login failure shows error message |
| `frontend/tests/auth/logout.test.jsx` | Logout clears access token; Logout redirects to login; Cross-tab logout via BroadcastChannel; Logout on 401 response |
| `frontend/tests/auth/refresh.test.jsx` | Refresh token obtains new access token; Expired access token triggers refresh automatically; Refresh failure triggers logout |
| `frontend/tests/auth/current-user.test.jsx` | GET /auth/me returns user profile; User profile displayed in UI; Stale JWT role claims not trusted (permissions re-queried from DB) |

#### B. Tenant Context Tests
| Test File | Test Cases |
|-----------|------------|
| `frontend/tests/tenant/tenant-resolution.test.jsx` | Hostname `<slug>.localhost` resolves to correct tenant; `?tenant=slug` query param works in dev; Unknown hostname shows no tenant; Suspended tenant rejected |
| `frontend/tests/tenant/tenant-identity.test.jsx` | Tenant name, slug, status displayed correctly; Tenant branding applied |

#### C. Protected Route Tests
| Test File | Test Cases |
|-----------|------------|
| `frontend/tests/rbac/protected-routes.test.jsx` | Unauthenticated user redirected to /login; Authenticated user without permission sees 403 page; Authenticated user with permission sees page; Loading state shown while checking auth; Permission change updates route access |

#### D. Role Management Tests
| Test File | Test Cases |
|-----------|------------|
| `frontend/tests/rbac/roles.test.jsx` | Role list loads from backend; Create role with valid data; Create role with duplicate key shows error; Update role name/description; Delete role; System roles (owner/admin) cannot be created/modified/deleted; Revision conflict on concurrent update; Role with permissions displayed correctly |

#### E. Permission Management Tests
| Test File | Test Cases |
|-----------|------------|
| `frontend/tests/rbac/permissions.test.jsx` | Permission catalogue loads from backend; Permissions grouped by resource; Role permission assignments displayed; Assign permission to role; Remove permission from role |

#### F. Membership Management Tests
| Test File | Test Cases |
|-----------|------------|
| `frontend/tests/rbac/memberships.test.jsx` | Member list loads from backend; Change member role; Suspend member; Activate suspended member; Remove member; Current user cannot change their own role; Current user cannot suspend themselves |

#### G. API Error Handling Tests
| Test File | Test Cases |
|-----------|------------|
| `frontend/tests/api/errors.test.jsx` | 401 response triggers logout; 403 response shows permission denied; 404 response shows not found; 500 response shows generic error; Network error shows connection error |

#### H. Frontend Regression Tests (Existing Nitesh Tests)
| Test File | Test Cases |
|-----------|------------|
| `frontend/tests/themeRefinement.test.jsx` | Theme refinement validation |
| All Nitesh feature tests | All existing Nitesh frontend tests must continue to pass |

---

## 4. Backend API Contract Tests (Frontend Perspective)

The frontend must correctly handle all backend API contract shapes:

| Test Scenario | Expected Frontend Behavior |
|---------------|---------------------------|
| Login success | Access token stored in memory; User redirected to dashboard; User profile displayed |
| Login failure (401) | Error message shown; Form fields highlighted |
| Logout success | Token cleared; Redirect to login; Other tabs notified via BroadcastChannel |
| Refresh success | New access token stored; Requests continue |
| Refresh failure | User logged out; Redirect to login |
| Permissions loaded | `can(permission)` returns correct values; Protected routes show/hide based on permissions |
| Tenant loaded | Tenant name, slug, status displayed; Workspace branding applied |
| Role created | New role appears in list; Form reset; Success toast shown |
| Role updated | Role name/description updated in list; Revision incremented |
| Role deleted | Role removed from list; Success toast shown |
| Permission assigned | Role permissions updated; Role revision incremented |
| Permission removed | Role permissions updated; Role revision incremented |
| Member role changed | Member role updated in list; Success toast shown |
| Member suspended | Member status changed to suspended; Member removed from active list |
| Member activated | Member status changed to active; Member appears in active list |
| Member removed | Member removed from list; Success toast shown |

---

## 5. Test Data and Mocks

### Mock Data for Tests

```javascript
// Mock tenant
const mockTenant = {
  slug: 'acme',
  name: 'Acme Corp',
  status: 'active'
};

// Mock user
const mockUser = {
  id: 'usr-1',
  email: 'admin@acme.tenantos.local',
  role: 'admin',
  roleId: 'role-admin'
};

// Mock roles
const mockRoles = [
  { id: 'role-admin', key: 'owner', name: 'Owner', isSystem: true, isActive: true, revision: 0, permissions: ['users.read', 'users.invite', ...] },
  { id: 'role-manager', key: 'manager', name: 'Manager', isSystem: true, isActive: true, revision: 0, permissions: ['users.read', 'users.invite', 'users.update', 'roles.read', 'roles.assign', 'branding.update'] },
  { id: 'role-viewer', key: 'viewer', name: 'Viewer', isSystem: true, isActive: true, revision: 0, permissions: ['users.read', 'roles.read'] },
  { id: 'role-billing', key: 'billing', name: 'Billing Manager', isSystem: false, isActive: true, revision: 0, permissions: ['users.read', 'billing.read'] }
];

// Mock permissions
const mockPermissions = [
  { key: 'users.read', resource: 'users', action: 'read' },
  { key: 'users.invite', resource: 'users', action: 'invite' },
  { key: 'users.update', resource: 'users', action: 'update' },
  { key: 'users.remove', resource: 'users', action: 'remove' },
  { key: 'roles.read', resource: 'roles', action: 'read' },
  { key: 'roles.create', resource: 'roles', action: 'create' },
  { key: 'roles.update', resource: 'roles', action: 'update' },
  { key: 'roles.delete', resource: 'roles', action: 'delete' },
  { key: 'roles.assign', resource: 'roles', action: 'assign' },
  { key: 'branding.update', resource: 'branding', action: 'update' },
  { key: 'billing.read', resource: 'billing', action: 'read' }
];
```

### Mock API Handler Pattern

```javascript
// Example mock for role creation
vi.mock('../../../services/apiClient', () => ({
  api: {
    post: vi.fn(),
    get: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn()
  }
}));
```

---

## 6. Test Execution and Acceptance Criteria

### Test Execution Commands

```bash
# Install dependencies
cd frontend && npm install

# Run all tests
cd frontend && npm test

# Run specific test file
cd frontend && npx vitest run frontend/tests/auth/login.test.jsx

# Run production build
cd frontend && npm run build
```

### Acceptance Criteria

| Criterion | Pass Condition |
|-----------|---------------|
| Frontend build | `npm run build` exits with code 0, no errors |
| Frontend tests | All vitest tests pass (0 failures) |
| Login flow | Successful login stores token and redirects to dashboard |
| Logout flow | Logout clears token and redirects to login |
| Tenant resolution | Correct tenant loaded from hostname |
| Protected routes | Unauthenticated users cannot access protected pages |
| Role management | CRUD operations work with expectedRevision |
| Permission management | Assign/remove permissions works |
| Membership management | Role changes work with expectedRole |
| Error handling | 401, 403, 404, 500 handled gracefully |
| Mock mode | `VITE_USE_MOCKS=true` routes through mock handlers |
| Production mode | `VITE_USE_MOCKS=false` routes through backend |

### Tests NOT Yet Executed (Important Disclaimer)

**None of the frontend tests have been executed** because:
1. `vite` is not installed in `frontend/node_modules`
2. `vitest` is not installed
3. No `npm install` has been run in `frontend/`
4. No `npm run build` has been attempted

**Do not claim any frontend tests passed.** All test results are pending execution.

---

## 7. Test Environment Setup Checklist

- [ ] Install Node.js dependencies: `cd frontend && npm install`
- [ ] Verify `vite` is available: `npx vite --version`
- [ ] Verify `vitest` is available: `npx vitest --version`
- [ ] Run all tests: `cd frontend && npm test`
- [ ] Run production build: `cd frontend && npm run build`
- [ ] Fix any build or test failures
- [ ] Re-run tests after fixes
- [ ] Document any pre-existing test failures

---

## 8. Risks and Mitigations

| Risk | Severity | Mitigation |
|------|----------|------------|
| `vite` not installed | High | Run `npm install` in frontend/ |
| `vitest` not installed | High | Run `npm install` in frontend/ |
| Nitesh's tests incompatible with current frontend | Medium | Review and adapt tests to current component structure |
| Backend API contract changes | High | Keep frontend service layer in sync with backend routes |
| Mock data doesn't match backend contract | Medium | Update mock handlers to match backend responses |
| Styling conflicts between Nitesh and Phase 3 | Low | Nitesh's CSS is self-contained; no conflict expected |

---
