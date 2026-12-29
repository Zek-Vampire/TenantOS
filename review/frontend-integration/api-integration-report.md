# Frontend Integration — API Integration Report

Alignment of Nitesh's frontend API calls to the TenantOS backend contracts.
Backend routes are mounted under `/api/v1` (`backend/src/config/env.js:293`, `apiPrefix`).

## 1. Backend routes verified as present

| Backend method + path | Frontend consumer | Status |
|---|---|---|
| `GET /api/v1/auth/login` | auth login | live |
| `POST /api/v1/auth/me` | session/membership/permissions | live |
| `POST /api/v1/auth/logout` | auth logout | live |
| `POST /api/v1/auth/refresh` | refresh cookie | live |
| `GET /api/v1/tenant` | tenant identity | live |
| `GET /api/v1/rbac/roles` | role list | live |
| `POST /api/v1/rbac/roles` | create role | live |
| `PATCH /api/v1/rbac/roles/:roleId` | update role (+ expectedRevision) | live |
| `DELETE /api/v1/rbac/roles/:roleId?expectedRevision=` | delete role | live |
| `POST /api/v1/rbac/roles/:roleId/permissions` | assign permissions (+ expectedRevision) | live |
| `DELETE /api/v1/rbac/roles/:roleId/permissions/:pid?expectedRevision=` | remove permission | live |
| `GET /api/v1/rbac/permissions` | permission catalogue | live |
| `GET /api/v1/rbac/memberships` | membership list | live |
| `GET /api/v1/rbac/memberships/:userId` | membership detail | live |
| `PATCH /api/v1/rbac/memberships/:userId/role` | change member role (+ expectedRole) | live |

## 2. Endpoint/method corrections applied (frontend)

`frontend/src/services/endpoints.js` and the feature services were changed so calls match the backend:

- `roles.list`: `/roles` → `/rbac/roles`
- `roles.detail`: `/roles/:id` → `/rbac/roles/:roleId`
- `roles.assignPermissions`: new → `/rbac/roles/:roleId/permissions`
- `roles.removePermission`: new → `/rbac/roles/:roleId/permissions/:pid`
- `permissions.list`: `/permissions` → `/rbac/permissions`
- `users.list`: `/users` → `/rbac/memberships`
- `users.detail`: `/users/:id` → `/rbac/memberships/:userId`
- `users.changeRole`: new → `/rbac/memberships/:userId/role`
- Role update: `PUT` → `PATCH`, sends `{name, description, expectedRevision}`
- Role delete: `expectedRevision` sent as query param
- Change member role: body uses `roleKey` (role key, not role id) + `expectedRole`

The `OPERATIONS` capability registry in `endpoints.js` was retargeted to the same `/rbac/...` paths and methods so live/mock/pending classification tracks the real backend contracts.

## 3. PUT vs PATCH and expectedRevision

- Role update is now `PATCH /rbac/roles/:roleId` with `{name, description, expectedRevision}`. `applyRoleDraft` routes metadata edits through `updateRole` (PATCH) and permission add/remove through `assignPermissions`/`removePermission`, each carrying `expectedRevision`.
- Role delete sends `expectedRevision` as a query parameter.
- Assign/remove permissions carry `expectedRevision`.
- Stale client JWT role/permission claims are never trusted; membership/permissions are re-derived from `/auth/me`.

## 4. Response envelopes and error codes

Responses use the `{success, data}` envelope; `authContract.js` validates login/me shapes. `apiClient.js` normalizes HTTP 400/401/403/404/409 into `ApiError` with domain codes (`INVALID_RBAC_INPUT`, `ROLE_REVISION_CONFLICT`, `ROLE_PROTECTED`, `ROLE_IN_USE`, `MEMBERSHIP_ROLE_CONFLICT`, `TENANT_NOT_FOUND`, `TENANT_INACTIVE`, `USER_EXISTS`, etc.). No error is swallowed by mocks.

## 5. Backend endpoints ABSENT (reported, not invented)

Per Phase 5, the following frontend-called endpoints have no matching backend route. They remain mock-only / gaps and are NOT implemented as fake production APIs:

| Frontend endpoint | Consumer | Backend status |
|---|---|---|
| `GET /api/v1/dashboard/stats` | Dashboard | absent |
| `GET /api/v1/dashboard/activity` | Dashboard | absent |
| `GET /api/v1/billing/subscription` | Billing | absent |
| `GET /api/v1/billing/usage` | Billing (metered) | absent |
| `DELETE /api/v1/rbac/memberships/:userId` | user removal | absent |
| `PATCH /api/v1/rbac/memberships/:userId` status/suspend | membership status | absent |
| `POST /api/v1/users/invitations` | invite recording | absent |

Nitesh's Dashboard and Billing UI are preserved. Billing/dashboard degrade gracefully via `optionalPanel` ("unavailable" / "awaiting integration") rather than fabricating metered billing data. Metered billing backend functionality is absent and reported here.

## 6. Mock safety

`resolveMockMode` only enables mocks when `VITE_USE_MOCKS=true` AND (in production) `VITE_ENABLE_DEMO_TOOLS=true`. `VITE_USE_MOCKS` defaults to `false`; tests run with `VITE_USE_MOCKS=false`. Production cannot silently fall back to mocks, and no mock authentication can grant production privileges.
