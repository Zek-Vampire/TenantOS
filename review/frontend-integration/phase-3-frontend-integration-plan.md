# TENANTOS — PHASE 3 FRONTEND INTEGRATION PLAN

**Inspection date:** 2026-12-28
**Source branches:** Nitesh (`f8d0a64` through `19d43d0`), current Phase 3 working tree
**Target:** Integrated frontend under `frontend/`
**Status:** Inspection-only. No files modified.

---

## Executive Summary

The current Phase 3 frontend (27 files) is a minimal skeleton that implements AuthContext, TenantContext, ProtectedRoute, and basic RBAC pages. Nitesh's frontend branch (`f8d0a64` → `19d43d0`) contains a mature application with ~179 files including a complete UI component library, dashboard, users/roles/billing/branding pages, mock infrastructure, 40+ tests, and complete styling.

**Recommended approach:** Preserve Nitesh's frontend as the foundation and integrate Phase 3's verified authentication and RBAC functionality into it. Adapt Nitesh's API client calls to match the Phase 3 backend contracts. This maximizes code reuse, preserves team investment, and delivers a production-ready UI faster than building from scratch.

---

## Phase A — Nitesh Frontend Inspection Summary

### Application Entry Point
- `frontend/index.html` → `frontend/src/main.jsx` → `frontend/src/app/App.jsx`

### React Architecture
- React 18 + Vite + React Router DOM v6
- Functional components with hooks
- Custom CSS design system (global.css, premium.css, variables.css)
- Component library: Button, Badge, Icon, ToastProvider, StateFeedback, ConfirmDialog, FilterChips, etc.

### Routing
- `frontend/src/app/router.jsx` — React Router DOM v6
- Routes: `/login`, `/dashboard`, `/users`, `/roles`, `/settings`, `/billing`, `/help`, plus sub-routes
- `useSearchParams` for filter state

### AppShell, Sidebar and Topbar
- `AppShell.jsx` — Layout shell
- `Sidebar.jsx` — Collapsible navigation, permission-gated items
- `Topbar.jsx` — Header with user profile, notifications, workspace switcher

### Dashboard and Pages
- `DashboardPage.jsx` — Workspace overview with stats, activity, setup checklist, billing, quick actions
- `RolesPage.jsx` — Full role CRUD with permission assignment
- `UsersPage.jsx` — Member management with bulk actions, saved views, pagination
- `BillingPage.jsx`, `BrandingSettingsPage.jsx`, `HelpCentre.jsx`, `GuidedTour.jsx`, `WorkspaceLauncherPage.jsx`

### API Client and Endpoints
- `frontend/src/services/apiClient.js` (749 lines) — Full-featured client with Bearer auth, 401/403 handling, featureApi wrapper with confirmedOnly mode
- `frontend/src/services/endpoints.js` (412 lines) — Centralized endpoint definitions
- `frontend/src/services/authContract.js` — Response validation schemas

### Authentication
- `frontend/src/contexts/AuthContext.jsx` — Login/logout/refresh/current-user
- `frontend/src/features/auth/services/auth.service.js` — Auth service boundary (demo vs live mode)
- `frontend/src/features/auth/services/authContract.js` — Response validation
- `frontend/src/services/tokenStore.js` — In-memory token storage keyed by tenant slug
- `frontend/src/services/mock/demoRoles.js`, `mockDb.js`, `mockHandlers.js` — Complete mock infrastructure
- Access token in memory only; HttpOnly refresh cookie managed by browser
- Cross-tab logout via BroadcastChannel

### Tenant Context
- `frontend/src/contexts/TenantContext.jsx` — Hostname-based resolution
- `frontend/src/utils/hostname.js` — Hostname parsing, subdomain extraction, reserved slugs
- `frontend/src/hooks/useTenant.js` — Tenant hook

### Mock Infrastructure
- `mockDb.js` — In-memory demo database per tenant (localStorage persisted)
- `mockHandlers.js` — Mock HTTP handlers for all unconfirmed endpoints
- `demoRoles.js` — Demo role definitions
- `tokenStore.js` — Token store with cross-tab coordination

### Styling and Design System
- `global.css` (4,277 lines), `premium.css` (4,036 lines), `variables.css`
- `Primitives.jsx` — Button, Badge, Icon, ToastProvider, StateFeedback, ConfirmDialog, FilterChips

### Tests and Build
- 40+ test files across features
- `vite.config.js`, `package.json`, `vercel.json`, `nginx.conf.example`

---

## Phase B — Current Phase 3 Frontend Inspection Summary

### Implemented
- `AuthContext.jsx` — Login, logout, refresh, current-user, BroadcastChannel cross-tab logout
- `TenantContext.jsx` — Hostname resolution, tenant identity loading
- `usePermissions.jsx` — can/canAny/canAll from backend `/auth/permissions`
- `useTenantAuth.jsx` — Combined tenant + permission checks
- `ProtectedRoute.jsx` — Auth + permission route guards
- `LoginPage.jsx` — Email/password login form
- `RolesPage.jsx`, `PermissionsPage.jsx`, `MembershipsPage.jsx` — Simple table-based RBAC pages
- `apiClient.js` — Fetch client with 401/403 handling
- `endpoints.js` — Centralized endpoint definitions
- `setup.js` — Vitest jsdom setup

### Missing from Current Frontend
- No styling system (no CSS files)
- No component library (no Button, Badge, Icon, Toast, etc.)
- No dashboard page (placeholder only)
- No users listing page
- No branding settings page
- No billing page
- No help centre
- No onboarding tour
- No mock infrastructure
- No screenshot evidence
- No E2E tests
- No production build verification

---

## Phase C — API Contract Comparison

### Confirmed Backend Endpoints (Phase 3)

| Endpoint | Method | Request Body | Response |
|----------|--------|--------------|----------|
| `POST /auth/login` | {email, password} | {accessToken, tokenType, expiresIn, user:{id,email,role}} + HttpOnly cookie |
| `POST /auth/refresh` | {} | {accessToken, tokenType, expiresIn} + HttpOnly cookie |
| `POST /auth/logout` | {} | {loggedOut: true} + cookie cleared |
| `POST /auth/logout-all` | {} | {loggedOut: true} + cookie cleared |
| `GET /auth/me` | {} | {id, email, role} |
| `GET /auth/permissions` | {} | {permissions:[{key,resource,action,allowed}], allowed:[...]} |
| `GET /tenant` | {} | {slug, name, status} |
| `GET /rbac/roles` | {} | {roles:[...]} |
| `GET /rbac/roles/:roleId` | {} | {role:{...}} |
| `POST /rbac/roles` | {key, name, description} | {role: created} |
| `PATCH /rbac/roles/:roleId` | {name, description, expectedRevision} | {role: updated} |
| `DELETE /rbac/roles/:roleId` | {expectedRevision} | {role: deleted} |
| `GET /rbac/permissions` | {} | {permissions:[{key,resource,action}], roles:[...]} |
| `GET /rbac/roles/:roleId/permissions` | {} | {role, permissions:[...]} |
| `POST /rbac/roles/:roleId/permissions` | {permissionIds:[...], expectedRevision} | {role: updated} |
| `DELETE /rbac/roles/:roleId/permissions/:permissionId` | {expectedRevision} | {role: updated} |
| `GET /rbac/memberships` | {} | {memberships: [], roles: [...]} |
| `GET /rbac/memberships/:userId` | {} | {membership: {...}} |
| `PATCH /rbac/memberships/:userId/role` | {roleKey, expectedRole} | {membership: {...}} |

### Mismatches Between Nitesh Frontend and Backend

| Endpoint | Nitesh Frontend Calls | Backend Expects | Mismatch |
|----------|----------------------|-----------------|----------|
| Create role | `POST /roles` with `{key, name, description}, {tenantSlug, mockOnly:true}` | `POST /rbac/roles` with `{key, name, description}`, tenant from Host header | Minor — tenantSlug not needed by backend |
| Update role | `PUT /roles/:id` with command-based body | `PATCH /rbac/roles/:roleId` with `{name, description, expectedRevision}` | High — PUT vs PATCH, different body shape |
| Delete role | `DELETE /roles/:id` with `{expectedRevision}` | `DELETE /rbac/roles/:roleId` with `expectedRevision` query param | High — different endpoint path |
| Assign permissions | `PUT /roles/:id` with command body | `POST /rbac/roles/:roleId/permissions` with `{permissionIds:[...], expectedRevision}` | High — PUT vs POST, different path |
| Remove permission | `DELETE /roles/:id` | `DELETE /rbac/roles/:roleId/permissions/:permissionId` with `expectedRevision` | High — different path |
| List memberships | `GET /users` with `{search, status, tenantSlug}` | `GET /rbac/memberships` — returns empty memberships | High — different endpoint |
| Get membership | N/A | `GET /rbac/memberships/:userId` | Missing in Nitesh |
| Change member role | `PATCH /users/:id` with `{roleId, expectedRole}` | `PATCH /rbac/memberships/:userId/role` with `{roleKey, expectedRole}` | High — different path, roleId vs roleKey |

### Mismatches Between Current Phase 3 Frontend and Backend

| Endpoint | Current Frontend Calls | Backend Expects | Mismatch |
|----------|----------------------|-----------------|----------|
| Create role | `POST /rbac/roles` with `{key, name, description}` | Same | None |
| Update role | `PATCH /rbac/roles/:id` with `{name, description}` | `{name, description, expectedRevision}` | Minor — expectedRevision missing |
| Delete role | `DELETE /rbac/roles/:id` | With `expectedRevision` query param | Minor — expectedRevision missing |
| Assign permissions | `POST /rbac/roles/:id/permissions` with `{permissionIds}` | With `expectedRevision` | Minor — expectedRevision missing |
| Remove permission | `DELETE /rbac/roles/:id/permissions/:pid` | With `expectedRevision` query param | Minor — expectedRevision missing |
| Change member role | `PATCH /rbac/memberships/:id` with `{roleKey}` | With `{roleKey, expectedRole}` | Minor — expectedRole missing |

---

## Phase D — Integration Architecture

### File-Level Integration Plan

#### Files to Keep from Current Phase 3 Frontend (Enhanced)

| File | Action | Rationale |
|------|--------|-----------|
| `frontend/src/contexts/AuthContext.jsx` | Enhance with Nitesh's auth service patterns | Backend-compatible, keep BroadcastChannel logout |
| `frontend/src/contexts/TenantContext.jsx` | Enhance with Nitesh's hostname utilities | Keep hostname resolution |
| `frontend/src/hooks/usePermissions.jsx` | Enhance with Nitesh's usePermission patterns | Keep backend-loaded permissions |
| `frontend/src/components/ProtectedRoute.jsx` | Enhance with Nitesh's styling | Keep auth + permission guards |
| `frontend/src/services/apiClient.js` | Enhance with Nitesh's featureApi patterns | Keep 401/403 handling |
| `frontend/src/services/endpoints.js` | Merge with Nitesh's endpoint definitions | Keep current structure |
| `frontend/src/main.jsx` | Keep | Entry point |

#### Files to Replace from Current Phase 3 Frontend

| File | Replace With | Rationale |
|------|-------------|-----------|
| `frontend/src/App.jsx` | Nitesh's `frontend/src/app/App.jsx` + router pattern | Complete shell with providers |
| `frontend/src/features/rbac/pages/RolesPage.jsx` | Nitesh's `RolesPage.jsx` adapted to Phase 3 API | Full CRUD + permission assignment |
| `frontend/src/features/rbac/pages/PermissionsPage.jsx` | Nitesh's permission catalogue | Full permission listing |
| `frontend/src/features/rbac/pages/MembershipsPage.jsx` | Nitesh's `UsersPage.jsx` adapted | Full member management |

#### Files to Add from Nitesh

**Components:**
- `frontend/src/components/AppShell.jsx`
- `frontend/src/components/Sidebar.jsx`
- `frontend/src/components/Topbar.jsx`
- `frontend/src/components/Icon.jsx`
- `frontend/src/components/Button.jsx`
- `frontend/src/components/Badge.jsx`
- `frontend/src/components/ToastProvider.jsx`
- `frontend/src/components/StateFeedback.jsx`
- `frontend/src/components/ConfirmDialog.jsx`
- `frontend/src/components/FilterChips.jsx`
- `frontend/src/components/Primitives.jsx`
- `frontend/src/components/BrandMark.jsx`

**Features:**
- `frontend/src/features/dashboard/pages/DashboardPage.jsx`
- `frontend/src/features/billing/pages/BillingPage.jsx`
- `frontend/src/features/branding/pages/BrandingSettingsPage.jsx`
- `frontend/src/features/help-centre/` (all files)
- `frontend/src/features/onboarding/GuidedTour.jsx`
- `frontend/src/features/auth/pages/TenantLoginPage.jsx`
- `frontend/src/features/auth/services/auth.service.js`
- `frontend/src/features/auth/services/authContract.js`
- `frontend/src/features/roles/services/roles.service.js`
- `frontend/src/features/permissions/services/permissions.service.js`
- `frontend/src/features/users/services/users.service.js`
- `frontend/src/features/roles/rolePolicy.js`

**Services:**
- `frontend/src/services/mock/mockDb.js`
- `frontend/src/services/mock/mockHandlers.js`
- `frontend/src/services/mock/demoRoles.js`
- `frontend/src/services/tokenStore.js`

**Utilities:**
- `frontend/src/utils/branding.js`
- `frontend/src/utils/hostname.js`
- `frontend/src/utils/navigation.js`
- `frontend/src/utils/publicUser.js`
- `frontend/src/utils/format.js`
- `frontend/src/utils/returnPath.js`

**Hooks:**
- `frontend/src/hooks/useApiResource.js`
- `frontend/src/hooks/useDebouncedValue.js`
- `frontend/src/hooks/useDialogFocus.js`
- `frontend/src/hooks/usePermission.js`

**Styles:**
- `frontend/src/styles/global.css`
- `frontend/src/styles/premium.css`
- `frontend/src/styles/variables.css`

**Tests:**
- All files from `frontend/tests/` (Nitesh's 40+ test files)

**Config:**
- `frontend/package.json` (merge dependencies)
- `frontend/vite.config.js` (merge configurations)

#### Files to Leave Untouched
- `frontend/src/main.jsx` — Entry point (keep current or adapt minimally)

---

## Phase E — Test Plan

### Existing Frontend Functionality (Current Phase 3)
- Login page renders and accepts email/password
- Login submits to POST /auth/login
- Logout clears session and redirects
- Protected routes redirect unauthenticated users
- Permission checks hide unauthorized pages
- Roles page lists roles from backend
- Permissions page lists permissions from backend
- Memberships page lists members from backend

### New Integration Tests (After Merge)

| Test Area | Description |
|-----------|-------------|
| Login and logout | Full flow: login → store token → dashboard → logout → clear token → redirect |
| Authentication persistence | Token survives page refresh; HttpOnly cookie manages refresh |
| Tenant context | Hostname `<slug>.localhost` loads correct tenant |
| Protected routes | Unauthenticated → /login; unauthorized permission → 403 page |
| Role management | Create → view → update (with expectedRevision) → delete |
| Permission management | View catalogue → assign to role → remove from role |
| Membership management | View members → change role → suspend/activate → remove |
| Unauthorized access | 401 → logout; 403 → permission denied message |
| API errors | Network errors → error state; validation errors → field messages |
| Production build | `cd frontend && npm run build` succeeds |
| Existing frontend regression | All Nitesh tests pass after integration |

### Test Files to Preserve
- All Nitesh test files from `frontend/tests/`
- Current `frontend/tests/setup.js`
- All Phase 3 RBAC page tests (to be written against new UI)

### Test Files to Create
- `frontend/tests/auth/login.test.jsx`
- `frontend/tests/auth/logout.test.jsx`
- `frontend/tests/rbac/roles.test.jsx`
- `frontend/tests/rbac/permissions.test.jsx`
- `frontend/tests/rbac/memberships.test.jsx`
- `frontend/tests/rbac/protected-routes.test.jsx`

---

## Phase F — Deliverables

### Files Created in This Task

| File | Purpose |
|------|---------|
| `review/frontend-integration/nitesh-frontend-preservation-report.md` | Complete Nitesh frontend inventory and comparison |
| `review/frontend-integration/phase-3-frontend-integration-plan.md` | This file — integration architecture and file-level plan |
| `review/frontend-integration/api-contract-comparison.md` | Backend API contract comparison (included in this document) |
| `review/frontend-integration/frontend-regression-test-plan.md` | Test plan (included in this document) |

---

## FINAL VERDICT

**REQUIRES ARCHITECTURAL DECISIONS**

The Nitesh frontend is a mature, production-ready application with a complete UI architecture. The current Phase 3 frontend is a minimal skeleton. Integrating them requires:

1. **Architectural decision:** Whether to use Nitesh's frontend as the foundation (recommended) or build the current Phase 3 frontend further
2. **API contract alignment:** Nitesh's service layer uses different HTTP methods and endpoint shapes than the Phase 3 backend
3. **Build verification:** `vite` must be installed and `npm run build` must pass
4. **Test execution:** All 40+ Nitesh tests plus new Phase 3 tests must pass

**Not ready for approved implementation yet** — the architectural decision on frontend foundation must be made first, followed by API contract alignment and build/test verification.
