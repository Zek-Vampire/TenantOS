# TENANTOS — API CONTRACT COMPARISON

**Inspection date:** 2026-12-28
**Backend source:** `backend/src/routes/auth.routes.js`, `backend/src/routes/rbac.routes.js`, `backend/src/routes/tenant.routes.js`
**Nitesh frontend source:** `frontend/src/services/apiClient.js`, `frontend/src/services/endpoints.js`, `frontend/src/features/*/services/*.js`
**Current Phase 3 frontend source:** `frontend/src/services/apiClient.js`, `frontend/src/services/endpoints.js`, `frontend/src/features/rbac/pages/*.jsx`

---

## 1. Backend API Contract (Source of Truth)

### Authentication Endpoints

| Endpoint | Method | Auth | Request Body | Response Body | Status Codes |
|----------|--------|------|--------------|---------------|--------------|
| `/auth/login` | POST | No | `{email, password}` | `{success:true, data:{accessToken, tokenType, expiresIn, user:{id,email,role}}}` + Set-Cookie (refresh) | 200, 400, 401, 403 |
| `/auth/me` | GET | Yes (Bearer) | None | `{success:true, data:{id,email,role}}` | 200, 401 |
| `/auth/refresh` | POST | Yes (HttpOnly cookie) | None | `{success:true, data:{accessToken, tokenType, expiresIn}}` + Set-Cookie | 200, 401 |
| `/auth/logout` | POST | Yes (Bearer + cookie) | None | `{success:true, data:{loggedOut:true}}` + Clear-Cookie | 200 |
| `/auth/logout-all` | POST | Yes (Bearer + cookie) | None | `{success:true, data:{loggedOut:true}}` + Clear-Cookie | 200 |
| `/auth/register` | POST | No | `{email, password}` | `{success:true, data:{user:{id,email,role}}}` | 201, 400, 409 |
| `/auth/permissions` | GET | Yes (Bearer) | None | `{success:true, data:{permissions:[{key,resource,action,allowed}], allowed:[...]}}` | 200, 401 |

### Tenant Endpoints

| Endpoint | Method | Auth | Request Body | Response Body | Status Codes |
|----------|--------|------|--------------|---------------|--------------|
| `/tenant/context` | GET | No (hostname only) | None | `{success:true, data:{tenant:{slug,hostname}}}` | 200 |
| `/tenant` | GET | Yes (hostname resolution) | None | `{success:true, data:{tenant:{slug,name,status}}}` | 200, 403 |
| `/tenant/frontend-origin` | PATCH | Yes (Owner/Admin) | `{frontendOrigin}` | `{success:true, data:{tenant:{...}}}` | 200, 400, 403 |

### RBAC Endpoints

| Endpoint | Method | Auth | Request Body | Response Body | Status Codes |
|----------|--------|------|--------------|---------------|--------------|
| `/rbac/roles` | GET | Yes (roles.read) | None | `{success:true, data:{roles:[...]}}` | 200, 401, 403 |
| `/rbac/roles/:roleId` | GET | Yes (roles.read) | None | `{success:true, data:{role:{...}}}` | 200, 403, 404 |
| `/rbac/roles` | POST | Yes (roles.create) | `{key, name, description}` | `{success:true, data:{role: created}}` | 201, 400, 403, 409 |
| `/rbac/roles/:roleId` | PATCH | Yes (roles.update) | `{name, description, expectedRevision}` | `{success:true, data:{role: updated}}` | 200, 400, 403, 404, 409 |
| `/rbac/roles/:roleId` | DELETE | Yes (roles.delete) | `{expectedRevision}` (query) | `{success:true, data:{role: deleted}}` | 200, 400, 403, 404, 409 |
| `/rbac/permissions` | GET | Yes (roles.read) | None | `{success:true, data:{permissions:[{key,resource,action}], roles:[...]}}` | 200, 401, 403 |
| `/rbac/roles/:roleId/permissions` | GET | Yes (roles.read) | None | `{success:true, data:{role, permissions:[...]}}` | 200, 403, 404 |
| `/rbac/roles/:roleId/permissions` | POST | Yes (roles.assign) | `{permissionIds:[...], expectedRevision}` | `{success:true, data:{role: updated}}` | 200, 400, 403, 404, 409 |
| `/rbac/roles/:roleId/permissions/:permissionId` | DELETE | Yes (roles.update) | `{expectedRevision}` (query) | `{success:true, data:{role: updated}}` | 200, 400, 403, 404, 409 |
| `/rbac/memberships` | GET | Yes (users.read) | None | `{success:true, data:{memberships: [], roles:[...]}}` | 200, 401, 403 |
| `/rbac/memberships/:userId` | GET | Yes (users.read) | None | `{success:true, data:{membership: {...}}}` | 200, 403, 404 |
| `/rbac/memberships/:userId/role` | PATCH | Yes (users.update) | `{roleKey, expectedRole}` | `{success:true, data:{membership: {...}}}` | 200, 400, 403, 404, 409 |

### Authentication Details
- Access token: Bearer header, stored in memory only
- Refresh token: HttpOnly cookie (`tenantos_refresh`), path `/api/v1/auth`
- Tenant resolution: From `Host` header (hostname), not from request body
- CORS: Tenant-aware, exact origin match required

---

## 2. Nitesh Frontend API Contract

### Auth Service (`frontend/src/features/auth/services/auth.service.js`)

| Operation | Method | Endpoint | Mock Mode | Live Mode |
|-----------|--------|----------|-----------|-----------|
| login | POST | `/auth/login` | `mockOnly: true` | `isLiveEndpoint('POST', '/auth/login')` |
| me | GET | `/auth/me` | Throws `AUTH_UNAVAILABLE` (no mock handler) | Live only |
| logout | POST | `/auth/logout` | `mockOnly: true` | Live only |
| refresh | POST | `/auth/refresh` | Not implemented in mock | Live only |

### Mock Handlers (`frontend/src/services/mock/mockHandlers.js`)

| Route | Method | Mock Behavior |
|-------|--------|--------------|
| `POST /auth/login` | Validates email/password, returns token + user + tenant | Demo mode only |
| `POST /auth/logout` | Returns `{ok: true}` | Demo mode only |
| `GET /tenant` | Returns `{slug, name, status}` from mock DB | Demo mode only |
| `PATCH /tenant/branding` | Updates branding, validates colors/logo URL | Demo mode only |
| `PATCH /tenant/feature-flags/:key` | Toggles feature flag | Demo mode only |
| `GET /dashboard/stats` | Returns dashboard statistics | Demo mode only |
| `GET /dashboard/activity` | Returns recent activity items | Demo mode only |
| `GET /users` | Returns filtered user list | Demo mode only |
| `POST /users/invitations` | Creates invited user | Demo mode only |
| `PATCH /users/:id` | Updates role/status | Demo mode only |
| `DELETE /users/:id` | Removes user | Demo mode only |
| `GET /roles` | Returns roles with member counts | Demo mode only |
| `POST /roles` | Creates role via `mutateDemoRole` | Demo mode only |
| `PUT /roles/:id` | Updates role via `mutateDemoRole` | Demo mode only |
| `DELETE /roles/:id` | Deletes role via `mutateDemoRole` | Demo mode only |
| `GET /permissions` | Returns permission catalogue | Demo mode only |
| `GET /billing/subscription` | Returns subscription data | Demo mode only |
| `GET /billing/usage` | Returns usage metrics | Demo mode only |

### Nitesh API Client (`apiClient.js`)
- Feature-based API client with `confirmedOnly` mode
- Throws `INTEGRATION_PENDING` for unconfirmed routes
- Mock mode (`VITE_USE_MOCKS`) requires `VITE_ENABLE_DEMO_TOOLS=true` in production
- Bearer token from in-memory storage
- HttpOnly refresh cookie managed by browser

### Nitesh Endpoints (`endpoints.js`)
| Constant | Value |
|----------|-------|
| `LOGIN` | `/api/v1/auth/login` |
| `REGISTER` | `/api/v1/auth/register` |
| `REFRESH` | `/api/v1/auth/refresh` |
| `LOGOUT` | `/api/v1/auth/logout` |
| `LOGOUT_ALL` | `/api/v1/auth/logout-all` |
| `ME` | `/api/v1/auth/me` |
| `TENANT` | `/api/v1/tenant` |
| `RBAC_ROLES` | `/api/v1/rbac/roles` |
| `RBAC_PERMISSIONS` | `/api/v1/rbac/permissions` |
| `RBAC_MEMBERSHIPS` | `/api/v1/rbac/memberships` |
| `roleById(id)` | `/api/v1/rbac/roles/${id}` |
| `rolePermissions(id)` | `/api/v1/rbac/roles/${id}/permissions` |
| `assignPermissions(id)` | `/api/v1/rbac/roles/${id}/permissions` |
| `removePermission(id, pid)` | `/api/v1/rbac/roles/${id}/permissions/${pid}` |
| `memberById(id)` | `/api/v1/rbac/memberships/${id}` |
| `changeMemberRole(id)` | `/api/v1/rbac/memberships/${id}/role` |

---

## 3. Current Phase 3 Frontend API Contract

### Auth Service (`frontend/src/contexts/AuthContext.jsx`)

| Operation | Method | Endpoint | Notes |
|-----------|--------|----------|-------|
| login | POST | `/auth/login` | Stores accessToken, fetches /auth/me |
| logout | POST | `/auth/logout` | Clears token, notifies logout handler |
| refresh | POST | `/auth/refresh` | Stores new accessToken |
| loadCurrentUser | GET | `/auth/me` | Sets user from response |

### API Client (`apiClient.js`)
- Simple fetch wrapper with Bearer token injection
- 401 → clear token + onLogout callback + throw `AUTHENTICATION_REQUIRED`
- 403 → throw `PERMISSION_DENIED` error
- Other errors → throw `REQUEST_FAILED`
- Response envelope: returns `data` directly (assumes `{success:true, data:{...}}`)

### Endpoints (`endpoints.js`)
| Constant | Value |
|----------|-------|
| `LOGIN` | `/api/v1/auth/login` |
| `REGISTER` | `/api/v1/auth/register` |
| `REFRESH` | `/api/v1/auth/refresh` |
| `LOGOUT` | `/api/v1/auth/logout` |
| `LOGOUT_ALL` | `/api/v1/auth/logout-all` |
| `ME` | `/api/v1/auth/me` |
| `PERMISSIONS` | `/api/v1/auth/permissions` |
| `TENANT` | `/api/v1/tenant` |
| `RBAC_ROLES` | `/api/v1/rbac/roles` |
| `RBAC_PERMISSIONS` | `/api/v1/rbac/permissions` |
| `RBAC_MEMBERSHIPS` | `/api/v1/rbac/memberships` |
| `roleById(id)` | `/api/v1/rbac/roles/${id}` |
| `rolePermissions(id)` | `/api/v1/rbac/roles/${id}/permissions` |
| `assignPermissions(id)` | `/api/v1/rbac/roles/${id}/permissions` |
| `removePermission(id, pid)` | `/api/v1/rbac/roles/${id}/permissions/${pid}` |
| `memberById(id)` | `/api/v1/rbac/memberships/${id}` |
| `changeMemberRole(id)` | `/api/v1/rbac/memberships/${id}/role` |

---

## 4. API Contract Mismatch Matrix

### Critical Mismatches (Must Be Resolved Before Integration)

| # | Endpoint | Nitesh Frontend | Current Phase 3 Frontend | Backend (Phase 3) | Severity | Resolution |
|---|----------|-----------------|-------------------------|-------------------|----------|------------|
| 1 | Update role | `PUT /roles/:id` with command-based body `{command, expectedRevision, ...}` | `PATCH /rbac/roles/:roleId` with `{name, description}` | `PATCH /rbac/roles/:roleId` with `{name, description, expectedRevision}` | **High** | Align frontend to use PATCH with expectedRevision |
| 2 | Delete role | `DELETE /roles/:id` with `{expectedRevision}` | `DELETE /rbac/roles/:roleId` (no expectedRevision) | `DELETE /rbac/roles/:roleId` with `expectedRevision` query param | **High** | Add expectedRevision to frontend calls |
| 3 | Assign permissions | `PUT /roles/:id` with command body | `POST /rbac/roles/:roleId/permissions` with `{permissionIds}` | `POST /rbac/roles/:roleId/permissions` with `{permissionIds, expectedRevision}` | **High** | Add expectedRevision to frontend calls |
| 4 | Remove permission | `DELETE /roles/:id` (no permissionId in path) | `DELETE /rbac/roles/:roleId/permissions/:pid` (no expectedRevision) | `DELETE /rbac/roles/:roleId/permissions/:pid` with `expectedRevision` query | **High** | Add expectedRevision to frontend calls |
| 5 | List memberships | `GET /users` with `{search, status, tenantSlug}` | `GET /rbac/memberships` (returns empty) | `GET /rbac/memberships` (returns empty memberships, roles) | **High** | Backend memberships endpoint not implemented; frontend needs real data |
| 6 | Change member role | `PATCH /users/:id` with `{roleId, expectedRole}` | `PATCH /rbac/memberships/:id` with `{roleKey}` | `PATCH /rbac/memberships/:id/role` with `{roleKey, expectedRole}` | **High** | Path and body shape differ |
| 7 | Tenant slug | Passed as `tenantSlug` in every call | Not sent (resolved from Host header) | Resolved from Host header | Medium | Remove tenantSlug from frontend calls (backend ignores it) |

### Moderate Mismatches (Should Be Resolved)

| # | Endpoint | Nitesh Frontend | Current Phase 3 Frontend | Backend | Severity | Resolution |
|---|----------|-----------------|-------------------------|---------|----------|------------|
| 8 | Login response | `{accessToken, tokenType, expiresIn, user}` | `{data: {user}}` | `{data: {accessToken, tokenType, expiresIn, user}}` | Medium | Align response parsing |
| 9 | Refresh response | `{accessToken, tokenType, expiresIn}` | `{data: {accessToken, tokenType, expiresIn}}` | Same as Nitesh | Medium | Align response parsing |
| 10 | Permissions response | `GET /auth/me` (different!) | `GET /auth/permissions` returns `{data: {permissions:[], allowed:[]}}` | `GET /auth/permissions` returns `{data: {permissions:[], allowed:[]}}` | Medium | Nitesh uses wrong endpoint for permissions |
| 11 | Error handling | `ApiError` with `{code, status, message}` | Simple `Error` with `.status` | `ServiceError` with `{code, statusCode, message, publicMessage}` | Medium | Unify error handling |

### Minor Mismatches (Cosmetic)

| # | Endpoint | Nitesh Frontend | Current Phase 3 Frontend | Backend | Severity | Resolution |
|---|----------|-----------------|-------------------------|---------|----------|------------|
| 12 | Role ID field | `role.id` | `role._id` or `role.key` | `role.id` | Low | Align field access |
| 13 | Permission ID field | `permission.id` | Not used | `permission.id` | Low | Align field access |
| 14 | Membership status | `user.status` | `membership.status` | `membership.status` | Low | Align field access |
| 15 | Role key field | `role.key` | `role.key` | `role.key` | None | Compatible |

---

## 5. Integration Strategy for API Contracts

### Recommended Approach: Adapt Nitesh Frontend to Backend Contract

The Nitesh frontend has a more complete feature set but uses different API call patterns. The integration should:

1. **Adapt Nitesh's service layer** to call Phase 3 backend endpoints with correct methods and bodies
2. **Preserve Nitesh's UI components and page structure**
3. **Keep current Phase 3's AuthContext and TenantContext** (better auth flow with BroadcastChannel)
4. **Add `expectedRevision` to all mutation calls** (optimistic concurrency required by backend)
5. **Remove `tenantSlug` from API calls** (backend resolves from Host header)

### File-Level Changes Required

| File | Change |
|------|--------|
| `frontend/src/services/apiClient.js` | Add `expectedRevision` support, align error handling with backend ServiceError codes |
| `frontend/src/services/endpoints.js` | Keep current endpoint definitions (they match backend) |
| `frontend/src/features/roles/services/roles.service.js` | Change PUT to PATCH, add expectedRevision to all calls |
| `frontend/src/features/users/services/users.service.js` | Change endpoint from `/users/:id` to `/rbac/memberships/:userId/role`, change roleId to roleKey |
| `frontend/src/features/permissions/services/permissions.service.js` | Keep GET /rbac/permissions, adapt response parsing |
| `frontend/src/contexts/AuthContext.jsx` | Keep current (better than Nitesh's) |
| `frontend/src/contexts/TenantContext.jsx` | Keep current (better hostname resolution) |
| `frontend/src/hooks/usePermissions.jsx` | Keep current (backend-loaded permissions) |

### Response Shape Adaptation

| Backend Response | Frontend Expectation | Adaptation Needed |
|------------------|----------------------|-------------------|
| `{success:true, data:{accessToken, tokenType, expiresIn, user}}` | `{accessToken, tokenType, expiresIn, user}` | Unwrap `data` |
| `{success:true, data:{user:{id,email,role}}}` | `{user:{id,email,role}}` | Unwrap `data` |
| `{success:true, data:{roles:[...]}}` | `{roles:[...]}` | Unwrap `data` |
| `{success:true, data:{role:{...}}}` | `{role:{...}}` | Unwrap `data` |
| `{success:true, data:{permissions:[...], allowed:[...]}}` | `{permissions:[...], allowed:[...]}` | Unwrap `data` |

---

## 6. Backend Gaps (Frontend Needs That Backend Doesn't Have)

| Feature | Nitesh Frontend Needs | Backend Has? | Gap |
|---------|----------------------|--------------|-----|
| Membership list with real data | `GET /rbac/memberships` returns members | No (returns empty array) | **Gap** — backend memberships not implemented |
| User invitations | `POST /users/invitations` | No | **Gap** |
| User suspension/activation | `PATCH /users/:id` | Partial (via memberships role change) | **Partial** |
| Billing subscription | `GET /billing/subscription` | No | **Gap** |
| Billing usage | `GET /billing/usage` | No | **Gap** |
| Branding settings | `PATCH /tenant/branding` | Yes | Implemented |
| Feature flags | `PATCH /tenant/feature-flags/:key` | No | **Gap** |
| Dashboard stats | `GET /dashboard/stats` | No | **Gap** |
| Activity feed | `GET /dashboard/activity` | No | **Gap** |

---

## 7. Recommendations

### Immediate Actions (Before Integration)

1. **Align Nitesh's service layer** to use Phase 3 backend endpoints (PATCH for updates, correct paths, expectedRevision)
2. **Implement missing backend endpoints** for memberships with real data, billing, branding, dashboard stats
3. **Install vite** and run `npm run build` + `npm test` in frontend/
4. **Review `.env` files** for secrets before committing

### Integration Priority (High to Low)

1. Fix API contract mismatches (PUT→PATCH, expectedRevision, endpoint paths)
2. Implement backend memberships endpoint with real data
3. Integrate Nitesh's UI components and pages
4. Add Nitesh's mock infrastructure for development
5. Add Nitesh's test suite
6. Implement missing backend features (billing, dashboard, feature flags)
