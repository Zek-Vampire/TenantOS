# TENANTOS — NITESH FRONTEND PRESERVATION REPORT

**Inspection date:** 2026-12-28
**Source branch:** `Nitesh` at commit `f8d0a64` (and subsequent commits through `19d43d0`)
**Working directory:** C:\Vampire Projects\github_repo\TenantOS
**Status:** Inspection-only. No files modified.

---

## 1. Nitesh Frontend Architecture Overview

Nitesh's frontend is a mature, production-ready React application built with Vite, React Router, and a comprehensive design system. It spans approximately 179 files including source, styles, mock infrastructure, tests, scripts, and screenshot evidence.

### Application Entry Point
- `frontend/index.html` — HTML entry with `<div id="root">`
- `frontend/src/main.jsx` — ReactDOM render root
- `frontend/src/app/App.jsx` — Application shell with router and providers
- `frontend/src/app/router.jsx` — Route definitions
- `frontend/src/app/providers.jsx` — Context providers wrapper

### React Architecture
- **Framework:** React 18 with React Router DOM v6
- **Build tool:** Vite 5.4.8
- **State management:** React Context + custom hooks
- **Styling:** Custom CSS (`global.css` ~4,277 lines, `premium.css` ~4,036 lines, `variables.css`)
- **Component pattern:** Functional components with hooks, presentational/container split
- **Component library:** Custom primitives (Button, Badge, Icon, ToastProvider, StateFeedback, FilterChips, ConfirmDialog, Dialog, etc.)

### Routing
- `frontend/src/app/router.jsx` — React Router DOM v6 routes
- Routes: `/login`, `/dashboard`, `/users`, `/roles`, `/settings`, `/billing`, `/help`, plus protected sub-routes
- `useSearchParams` for filter state in URLs
- `Link` components for navigation

### AppShell, Sidebar and Topbar
- `frontend/src/components/AppShell.jsx` — Main layout shell with sidebar + topbar + main content
- `frontend/src/components/Sidebar.jsx` — Collapsible navigation sidebar with role-based item visibility
- `frontend/src/components/Topbar.jsx` — Header with user profile, notifications, workspace switcher
- Sidebar items are permission-gated (users, roles, branding, billing)

### Dashboard and Existing Pages
- `frontend/src/features/dashboard/pages/DashboardPage.jsx` — Workspace overview with stats cards, activity feed, setup checklist, billing subscription, usage metrics, quick actions
- `frontend/src/features/auth/pages/TenantLoginPage.jsx` — Host-based tenant login with branding
- `frontend/src/features/branding/pages/BrandingSettingsPage.jsx` — Workspace branding and feature flags
- `frontend/src/features/onboarding/GuidedTour.jsx` — Interactive onboarding tour
- `frontend/src/features/help-centre/` — Help documentation
- `frontend/src/features/preferences/` — User preferences

### API Client and Endpoints
- `frontend/src/services/apiClient.js` (749 lines) — Full-featured API client with:
  - Bearer token auth header injection
  - HttpOnly refresh cookie rotation
  - `featureApi` wrapper with `confirmedOnly` mode (throws `INTEGRATION_PENDING` for unconfirmed routes)
  - Request/response envelope handling
  - Error classification (401, 403, 404, 409, 503)
- `frontend/src/services/endpoints.js` (412 lines) — Centralized endpoint definitions for all modules
- `frontend/src/services/authContract.js` — Response schema validation for auth endpoints

### Authentication Implementation
- `frontend/src/features/auth/services/auth.service.js` — Auth service with login, me, refresh, logout
- `frontend/src/features/auth/services/authContract.js` — Response validation schemas
- `frontend/src/contexts/AuthContext.jsx` — Auth provider with login/logout/refresh/current-user
- Access token stored in memory only (never localStorage/sessionStorage/cookies)
- HttpOnly refresh cookie managed by browser
- Cross-tab logout via BroadcastChannel (`tenantos:auth`)
- Token rotation with `navigator.locks` for cross-tab coordination
- Demo mode (`USE_MOCKS`) requires `VITE_ENABLE_DEMO_TOOLS=true` in production

### Tenant Context
- `frontend/src/contexts/TenantContext.jsx` — Hostname-based tenant resolution
- `frontend/src/hooks/useTenant.js` — Tenant hook
- `frontend/src/utils/hostname.js` — Hostname parsing (subdomain extraction, reserved slugs, IP rejection)
- `frontend/src/utils/tenantIdentity.js` — Tenant identity utilities
- Hostname format: `<slug>.tenantos.local` or `<slug>.localhost` (dev)
- Query param `?tenant=<slug>` as dev-only fallback

### Existing Role and Permission Handling
- `frontend/src/features/roles/pages/RolesPage.jsx` — Full role management with create/update/delete, permission assignment, revision conflict handling, system role protection
- `frontend/src/features/roles/services/roles.service.js` — Role service with getRoles, createRole, updateRole, deleteRole, assignPermissions
- `frontend/src/features/permissions/services/permissions.service.js` — Permission service with getPermissions (catalogue grouped by resource)
- `frontend/src/features/roles/rolePolicy.js` — Role policy (system roles, protected roles, valid revision checks)
- `frontend/src/hooks/usePermission.js` — Permission hook (`can(permission)`)
- System roles: owner, admin, manager, viewer, billing
- 20 permissions across users, roles, projects, branding, billing, audit_logs, tenant_settings

### Mock API Infrastructure
- `frontend/src/services/mock/mockDb.js` — In-memory demo database per tenant (localStorage persisted)
- `frontend/src/services/mock/mockHandlers.js` — Mock HTTP handlers for all unconfirmed endpoints
- `frontend/src/services/mock/demoRoles.js` — Demo role definitions
- `frontend/src/services/tokenStore.js` — Token store with cross-tab coordination
- Seeds: 4 users (admin, manager, viewer, billing), 4 system roles, permissions catalogue
- `VITE_USE_MOCKS` requires `VITE_ENABLE_DEMO_TOOLS=true` in production

### Styling and Design System
- `frontend/src/styles/global.css` (4,277 lines) — Base styles, typography, layout
- `frontend/src/styles/premium.css` (4,036 lines) — Premium component styles
- `frontend/src/styles/variables.css` — CSS variables for colors, spacing, breakpoints
- `frontend/src/components/Primitives.jsx` — Button, Badge, Icon, ToastProvider, StateFeedback, ConfirmDialog, etc.
- `frontend/src/components/BrandMark.jsx` — Workspace branding mark
- `frontend/src/utils/branding.js` — Branding utilities (safeLogo)

### Test Setup and Existing Tests
- `frontend/src/features/auth/pages/TenantLoginPage.jsx` — Login page with validation
- `frontend/tests/themeRefinement.test.jsx` — Theme refinement tests
- Test setup uses vitest with jsdom
- 40+ test files across features (auth, roles, users, billing, branding, dashboard)

### Build and Deployment Configuration
- `frontend/package.json` — React 18.3.1, react-dom, react-router-dom 6.26.2, vite 5.4.8, vitest 2.1.9
- `frontend/vite.config.js` — Vite config with React plugin
- `frontend/package-lock.json` — Locked dependencies
- `frontend/vercel.json` — Vercel deployment config
- `frontend/nginx.conf.example` — Nginx config example
- Scripts: `dev`, `build`, `preview`, `test`

---

## 2. Current Phase 3 Frontend

| Component | File | Status |
|-----------|------|--------|
| Application shell | `frontend/src/App.jsx` | Simple router with 4 routes |
| Auth context | `frontend/src/contexts/AuthContext.jsx` | Login, logout, refresh, current-user, BroadcastChannel |
| Tenant context | `frontend/src/contexts/TenantContext.jsx` | Hostname resolution, tenant identity |
| Permission hook | `frontend/src/hooks/usePermissions.jsx` | can/canAny/canAll from backend /auth/permissions |
| Tenant auth hook | `frontend/src/hooks/useTenantAuth.jsx` | Combined tenant + permission checks |
| Protected route | `frontend/src/components/ProtectedRoute.jsx` | Auth + permission guards |
| Login page | `frontend/src/features/auth/pages/LoginPage.jsx` | Email/password login |
| Roles page | `frontend/src/features/rbac/pages/RolesPage.jsx` | Simple role CRUD |
| Permissions page | `frontend/src/features/rbac/pages/PermissionsPage.jsx` | Permission catalogue table |
| Memberships page | `frontend/src/features/rbac/pages/MembershipsPage.jsx` | Simple member table with role dropdown |
| API client | `frontend/src/services/apiClient.js` | Fetch client with 401/403 handling |
| Endpoints | `frontend/src/services/endpoints.js` | Centralized endpoint definitions |
| Test setup | `frontend/tests/setup.js` | Vitest jsdom setup |

**Missing from current frontend:**
- No styling system (no CSS files)
- No component library (no Button, Badge, Icon, Toast, etc.)
- No dashboard page (just a placeholder div)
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

## 3. What Must Be Preserved from Nitesh

| Component | File | Reason |
|-----------|------|--------|
| Application shell | `frontend/src/app/App.jsx` | Complete router + providers pattern |
| Sidebar | `frontend/src/components/Sidebar.jsx` | Permission-gated navigation |
| Topbar | `frontend/src/components/Topbar.jsx` | User profile, notifications, workspace |
| AppShell | `frontend/src/components/AppShell.jsx` | Layout shell |
| Dashboard | `frontend/src/features/dashboard/pages/DashboardPage.jsx` | Full workspace overview with stats, activity, setup |
| Users page | `frontend/src/features/users/pages/UsersPage.jsx` | Full member management with bulk actions, saved views, pagination |
| Branding page | `frontend/src/features/branding/pages/BrandingSettingsPage.jsx` | Workspace branding and feature flags |
| Roles page | `frontend/src/features/roles/pages/RolesPage.jsx` | Role management with permission assignment |
| Auth context | `frontend/src/contexts/AuthContext.jsx` | Login/logout/refresh/current-user |
| Tenant context | `frontend/src/contexts/TenantContext.jsx` | Hostname resolution |
| API client | `frontend/src/services/apiClient.js` | Full-featured with mock mode |
| Endpoints | `frontend/src/services/endpoints.js` | Centralized definitions |
| Token store | `frontend/src/services/tokenStore.js` | Cross-tab token coordination |
| Mock infrastructure | `frontend/src/services/mock/` | Complete demo database and handlers |
| Styling system | `frontend/src/styles/` | Complete design system |
| Component library | `frontend/src/components/` | Primitives, dialogs, toasts, feedback |
| Utilities | `frontend/src/utils/` | Branding, hostname, navigation, format, publicUser |
| Hooks | `frontend/src/hooks/` | useApiResource, useDebouncedValue, useDialogFocus, etc. |
| Tests | `frontend/tests/` | 40+ test files |
| Build config | `frontend/package.json`, `vite.config.js` | Complete build setup |
| Scripts | `frontend/scripts/` | Theme audit, screenshot capture, etc. |
| Screenshots | `docs/ui-screenshots/` | ~120 PNG evidence files |

---

## 4. What Must Be Reused from Phase 3

| Component | File | Reason |
|-----------|------|--------|
| Auth context (login/logout/refresh) | `frontend/src/contexts/AuthContext.jsx` | Backend-compatible, BroadcastChannel logout |
| Tenant context | `frontend/src/contexts/TenantContext.jsx` | Hostname-based resolution |
| Permission hook | `frontend/src/hooks/usePermissions.jsx` | Backend-loaded permissions |
| API client 401/403 handling | `frontend/src/services/apiClient.js` | Consistent error handling |
| RBAC pages structure | `frontend/src/features/rbac/pages/` | Can be enhanced with Nitesh's UI |

---

## 5. Exact Files That Need Integration

### Files to Keep from Current Phase 3 Frontend
- `frontend/src/contexts/AuthContext.jsx` — Keep, enhance with Nitesh's auth service patterns
- `frontend/src/contexts/TenantContext.jsx` — Keep, merge with Nitesh's tenant resolution
- `frontend/src/hooks/usePermissions.jsx` — Keep, enhance with Nitesh's usePermission patterns
- `frontend/src/components/ProtectedRoute.jsx` — Keep, enhance with Nitesh's styling
- `frontend/src/services/apiClient.js` — Keep, enhance with Nitesh's featureApi patterns
- `frontend/src/services/endpoints.js` — Keep, merge endpoint definitions

### Files to Replace with Nitesh's
- `frontend/src/App.jsx` — Replace with Nitesh's AppShell + router pattern
- `frontend/src/features/rbac/pages/RolesPage.jsx` — Replace with Nitesh's RolesPage (full CRUD + permission assignment)
- `frontend/src/features/rbac/pages/PermissionsPage.jsx` — Replace with Nitesh's permission catalogue
- `frontend/src/features/rbac/pages/MembershipsPage.jsx` — Replace with Nitesh's UsersPage (full member management)

### Files to Add from Nitesh
- `frontend/src/components/AppShell.jsx`, `Sidebar.jsx`, `Topbar.jsx`, `Icon.jsx`, `Button.jsx`, `Badge.jsx`, `ToastProvider.jsx`, `StateFeedback.jsx`, `ConfirmDialog.jsx`, `FilterChips.jsx`, `Primitives.jsx`, `BrandMark.jsx`
- `frontend/src/features/dashboard/pages/DashboardPage.jsx`
- `frontend/src/features/billing/pages/BillingPage.jsx`
- `frontend/src/features/branding/pages/BrandingSettingsPage.jsx`
- `frontend/src/features/help-centre/` (all files)
- `frontend/src/features/onboarding/GuidedTour.jsx`
- `frontend/src/features/auth/pages/TenantLoginPage.jsx`
- `frontend/src/features/auth/services/auth.service.js`, `authContract.js`
- `frontend/src/features/roles/services/roles.service.js`
- `frontend/src/features/permissions/services/permissions.service.js`
- `frontend/src/features/users/services/users.service.js`
- `frontend/src/features/roles/rolePolicy.js`
- `frontend/src/services/mock/mockDb.js`, `mockHandlers.js`, `demoRoles.js`, `tokenStore.js`
- `frontend/src/utils/branding.js`, `hostname.js`, `navigation.js`, `publicUser.js`, `format.js`, `returnPath.js`
- `frontend/src/styles/global.css`, `premium.css`, `variables.css`
- `frontend/src/hooks/useApiResource.js`, `useDebouncedValue.js`, `useDialogFocus.js`, `usePermission.js`
- `frontend/tests/` (all 40+ test files)
- `frontend/package.json`, `vite.config.js`

### Files to Leave Untouched
- `frontend/src/main.jsx` — Entry point (keep current or adapt minimally)

---

## 6. Backend API Contract Comparison

| Endpoint | Method | Backend (Phase 3) | Nitesh Frontend | Current Phase 3 Frontend | Mismatch? |
|----------|--------|------------------|-----------------|------------------------|-----------|
| Login | POST /auth/login | Returns {accessToken, tokenType, expiresIn, user:{id,email,role}} + HttpOnly cookie | `api.post(endpoints.auth.login, {email,password}, {tenantSlug, mockOnly:true})` | `api.post(ENDPOINTS.LOGIN, {email,password})` | Minor — tenantSlug not sent by current frontend |
| Refresh | POST /auth/refresh | Returns new accessToken via HttpOnly cookie | `api.post(endpoints.auth.refresh, {}, {tenantSlug, mockOnly:true})` | `api.post(ENDPOINTS.REFRESH, {})` | Minor |
| Logout | POST /auth/logout | Clears session + cookie | `api.post(endpoints.auth.logout, undefined, {tenantSlug, mockOnly:true})` | `api.post(ENDPOINTS.LOGOUT)` | Minor |
| Current user | GET /auth/me | Returns {id, email, role} | `api.get(endpoints.auth.me, {tenantSlug, ...})` | `api.get(ENDPOINTS.ME)` | Minor |
| Permissions | GET /auth/permissions | Returns {permissions:[{key,resource,action,allowed}], allowed:[...]} | `api.get(endpoints.auth.me, ...)` (different!) | `api.get(ENDPOINTS.PERMISSIONS)` | **Major** — Nitesh doesn't have /auth/permissions |
| Tenant | GET /tenant | Returns {slug, name, status} | `api.get(endpoints.tenant)` | `api.get(ENDPOINTS.TENANT)` | Compatible |
| List roles | GET /rbac/roles | Returns {roles: [...]} | `api.get(endpoints.roles.list, {tenantSlug})` | `api.get(ENDPOINTS.RBAC_ROLES)` | Compatible |
| Get role | GET /rbac/roles/:roleId | Returns {role: {...}} | `api.get(endpoints.roles.detail(roleId), ...)` | `api.get(ENDPOINTS.roleById(roleId))` | Compatible |
| Create role | POST /rbac/roles | Returns {role: created} | `api.post(endpoints.roles.list, {key,name,description}, {tenantSlug, mockOnly:true})` | `api.post(ENDPOINTS.RBAC_ROLES, {...})` | Minor — expectedRevision missing |
| Update role | PATCH /rbac/roles/:roleId | Returns {role: updated} | `api.put(endpoints.roles.detail(roleId), command, {tenantSlug, mockOnly:true})` | `api.patch(ENDPOINTS.roleById(roleId), {...})` | **Major** — PUT vs PATCH, expectedRevision missing |
| Delete role | DELETE /rbac/roles/:roleId | Returns {role: deleted} | `api.delete(endpoints.roles.detail(roleId), {tenantSlug, mockOnly:true, body:{expectedRevision}})` | `api.delete(ENDPOINTS.roleById(roleId))` | Major — expectedRevision missing |
| Assign permissions | POST /rbac/roles/:roleId/permissions | Returns {role: updated} | `api.put(endpoints.roles.detail(roleId), command, ...)` | `api.post(ENDPOINTS.assignPermissions(roleId), {...})` | **Major** — PUT vs POST, different endpoint shape |
| Remove permission | DELETE /rbac/roles/:roleId/permissions/:permissionId | Returns {role: updated} | `api.delete(endpoints.roles.detail(roleId), ...)` | `api.delete(ENDPOINTS.removePermission(roleId, permId))` | **Major** — Different endpoint shape |
| List memberships | GET /rbac/memberships | Returns {memberships: [], roles: [...]} | `api.get(endpoints.users.list, {query:{search,status}, tenantSlug})` | `api.get(ENDPOINTS.RBAC_MEMBERSHIPS)` | **Major** — Different endpoint |
| Get membership | GET /rbac/memberships/:userId | Returns {membership: {...}} | N/A | `api.get(ENDPOINTS.memberById(userId))` | Missing in Nitesh |
| Change member role | PATCH /rbac/memberships/:userId/role | Returns {membership: {...}} | `api.patch(endpoints.users.detail(userId), {roleId, expectedRole}, {tenantSlug, mockOnly:true})` | `api.patch(ENDPOINTS.changeMemberRole(userId), {roleKey})` | **Major** — Different endpoint shape, roleId vs roleKey |

### Critical API Contract Mismatches

1. **Update role:** Backend uses `PATCH /rbac/roles/:roleId` with `{name, description, expectedRevision}`. Nitesh uses `PUT /roles/:id` with command-based body.
2. **Assign permissions:** Backend uses `POST /rbac/roles/:roleId/permissions` with `{permissionIds: [...], expectedRevision}`. Nitesh uses `PUT /roles/:id` with command-based body.
3. **Remove permission:** Backend uses `DELETE /rbac/roles/:roleId/permissions/:permissionId` with `expectedRevision`. Nitesh uses `DELETE /roles/:id` with different body shape.
4. **Memberships:** Backend uses `/rbac/memberships/:userId/role` with `{roleKey, expectedRole}`. Nitesh uses `/users/:id` with `{roleId, expectedRole}`.
5. **Expected revision:** Backend requires `expectedRevision` for optimistic concurrency on role updates, deletes, permission assignments/removals, and membership role changes. Nitesh's mock handles revision internally but the frontend doesn't always pass it.
6. **Tenant slug:** Nitesh's services pass `tenantSlug` to API calls. Backend resolves tenant from Host header, not from request body/query.

---

## 7. Potential Conflicts

| Conflict Area | Description | Severity |
|---------------|-------------|----------|
| HTTP method mismatch | Nitesh uses PUT for role updates; backend uses PATCH | High |
| Endpoint path mismatch | Nitesh uses `/users/:id`; backend uses `/rbac/memberships/:userId/role` | High |
| Expected revision missing | Current Phase 3 frontend doesn't send `expectedRevision`; backend requires it | High |
| Tenant slug resolution | Nitesh passes `tenantSlug` to API; backend resolves from Host header | Medium |
| Styling system clash | Nitesh has full CSS system; current has none | Low (additive) |
| Component library clash | Nitesh has custom components; current has inline styles | Low (additive) |
| Mock infrastructure | Nitesh has complete mock; current has none | Low (additive) |
| Auth response shape | Nitesh expects `{accessToken, tokenType, expiresIn, user}`; current expects `{data: {user}}` | Medium |

---

## 8. Recommended Implementation Sequence

| Step | Action | Files Affected |
|------|--------|----------------|
| 1 | Copy Nitesh's component library (AppShell, Sidebar, Topbar, Primitives, Icons, Toast, Dialogs, etc.) | `frontend/src/components/*` |
| 2 | Copy Nitesh's styling system | `frontend/src/styles/*` |
| 3 | Copy Nitesh's API client enhancements (featureApi, apiError) | `frontend/src/services/apiClient.js`, `apiError.js` |
| 4 | Merge endpoint definitions | `frontend/src/services/endpoints.js` |
| 5 | Enhance AuthContext with Nitesh's auth service patterns | `frontend/src/contexts/AuthContext.jsx` |
| 6 | Enhance TenantContext with Nitesh's hostname utilities | `frontend/src/contexts/TenantContext.jsx` |
| 7 | Replace RBAC pages with Nitesh's UI, adapted to Phase 3 API contracts | `frontend/src/features/rbac/pages/*` |
| 8 | Add dashboard, billing, branding, help-centre pages | `frontend/src/features/*` |
| 9 | Add mock infrastructure | `frontend/src/services/mock/*` |
| 10 | Add Nitesh's test suite | `frontend/tests/*` |
| 11 | Update package.json, vite.config.js | `frontend/package.json`, `vite.config.js` |
| 12 | Run `npm install`, `npm run build`, `npm test` | `frontend/` |

---

## 9. What Must Be Tested Before Acceptance

| Test Area | Description |
|-----------|-------------|
| Frontend production build | `cd frontend && npm run build` — must succeed without errors |
| Frontend unit tests | `cd frontend && npm test` — all vitest tests must pass |
| Login flow | End-to-end: login → access token stored → redirects to dashboard |
| Logout flow | Logout → token cleared → redirect to login → BroadcastChannel notifies other tabs |
| Refresh flow | Expired access token → refresh via HttpOnly cookie → new token obtained |
| Tenant resolution | Hostname `<slug>.localhost` → correct tenant loaded |
| Protected route access | Unauthenticated → redirect to login; unauthorized permission → 403 page |
| Role management | Create role → assign permissions → update role → delete role (with expectedRevision) |
| Permission management | View permission catalogue → assign to role → remove from role |
| Membership management | View members → change role → suspend/activate → remove |
| Mock mode | `VITE_USE_MOCKS=true` → all API calls route through mock handlers |
| Production mode | `VITE_USE_MOCKS=false` → all API calls route through backend; mocks disabled |
| Cross-tab logout | Logout in one tab → other tabs receive BroadcastChannel and clear session |
| Error handling | 401 → logout; 403 → permission denied message; 404 → not found |
| Form validation | Invalid email/password → field errors; missing fields → validation errors |

---

**FINAL VERDICT: REQUIRES ARCHITECTURAL DECISIONS**

The Nitesh frontend is a mature, complete application with a full design system, component library, mock infrastructure, and test suite. The current Phase 3 frontend is a minimal skeleton. The recommended approach is to preserve Nitesh's frontend as the foundation and integrate Phase 3's authentication/RBAC functionality into it, adapting API calls to match the Phase 3 backend contracts. This is not a trivial drop-in replacement — it requires careful integration of two different frontend architectures.
