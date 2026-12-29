# API Contract Matrix

TenantOS — Frontend-to-Backend API contract alignment matrix after remediation.
All paths are relative to `/api/v1` mount prefix (`backend/src/config/env.js:293`).

---

## Authentication

| Frontend Call | Backend Endpoint | Method | Request Payload | Response Envelope | Auth | Tenant Context | Status |
|---|---|---|---|---|---|---|---|
| Login | `POST /auth/login` | POST | `{email, password}` | `{success, data}` | None | Host header | Verified |
| Session | `GET /auth/me` | GET | — | `{success, data: {id, email, role}}` | Session cookie | Host header | Verified |
| Refresh | `POST /auth/refresh` | POST | — | `{success, data}` | Refresh cookie | Host header | Verified |
| Logout | `POST /auth/logout` | POST | — | `{success, data}` | Session cookie | Host header | Verified |
| Logout All | `POST /auth/logout-all` | POST | — | `{success, data}` | Session cookie | Host header | Verified |

---

## RBAC — Roles

| Frontend Call | Backend Endpoint | Method | Request Payload | Response | Auth | Concurrency | Status |
|---|---|---|---|---|---|---|---|
| List roles | `GET /rbac/roles` | GET | — | `{success, data: {items, total}}` | `roles.read` | N/A | Verified |
| Read role | `GET /rbac/roles/:roleId` | GET | — | `{success, data}` | `roles.read` | N/A | Verified |
| Create role | `POST /rbac/roles` | POST | `{key, name, description}` | `{success, data}` | `roles.create` | N/A | Verified |
| Update role | `PATCH /rbac/roles/:roleId` | PATCH | `{expectedRevision, name, description}` | `{success, data}` | `roles.update` | `expectedRevision` → 409 `ROLE_REVISION_CONFLICT` | **Remediated** |
| Delete role | `DELETE /rbac/roles/:roleId?expectedRevision=` | DELETE | — | `{success, data}` | `roles.delete` | `expectedRevision` query → 409 | Verified |
| Assign permissions | `POST /rbac/roles/:roleId/permissions` | POST | `{expectedRevision, permissionIds}` | `{success, data}` | `roles.assign` | `expectedRevision` → 409 | **Remediated** |
| Remove permission | `DELETE /rbac/roles/:roleId/permissions/:pid?expectedRevision=` | DELETE | — | `{success, data}` | `roles.update` | `expectedRevision` query → 409 | Verified |
| List permissions | `GET /rbac/permissions` | GET | — | `{success, data: {items, groups}}` | `roles.read` | N/A | Verified |

---

## RBAC — Memberships

| Frontend Call | Backend Endpoint | Method | Request Payload | Response | Auth | Concurrency | Status |
|---|---|---|---|---|---|---|---|
| List memberships | `GET /rbac/memberships` | GET | `?search=...&status=...` | `{success, data: {items, total}}` | `users.read` | N/A | **Remediated** |
| Read membership | `GET /rbac/memberships/:userId` | GET | — | `{success, data}` | `users.read` | N/A | Verified |
| Invite user | `POST /rbac/users/invitations` | POST | `{email, roleKey}` | `{success, data: {user}}` | `users.invite` | N/A | **Implemented** |
| Change member role | `PATCH /rbac/memberships/:userId/role` | PATCH | `{roleKey, expectedRole}` | `{success, data}` | `users.update` | `expectedRole` → 409 `MEMBERSHIP_ROLE_CONFLICT` | **Remediated** |
| Change membership status | `PATCH /rbac/memberships/:userId` | PATCH | `{status}` | `{success, data: {membership}}` | `users.update` | N/A | **Implemented** |
| Remove member | `DELETE /rbac/memberships/:userId` | DELETE | — | `{success, data: {ok: true}}` | `users.remove` | N/A | **Implemented** |

---

## Tenant Management

| Frontend Call | Backend Endpoint | Method | Request Payload | Response | Status |
|---|---|---|---|---|---|
| Tenant identity | `GET /api/v1/tenant` | GET | — | `{success, data: {slug, name, status}}` | Verified |
| Branding settings | `PATCH /api/v1/tenant/frontend-origin` | PATCH | `{frontendOrigin}` | `{success, data}` | Verified |

---

## Missing Backend Endpoints (documented gaps)

| Frontend Endpoint | Consumer | Backend Status | Frontend Behavior |
|---|---|---|---|
| `GET /api/v1/dashboard/stats` | Dashboard | Missing | `optionalPanel` — "unavailable" |
| `GET /api/v1/dashboard/activity` | Dashboard | Missing | `optionalPanel` — "unavailable" |
| `GET /api/v1/billing/subscription` | Billing | Missing | `optionalPanel` — "unavailable" |
| `GET /api/v1/billing/usage` | Billing | Missing | `optionalPanel` — "unavailable" |

These are NOT implemented as fake production APIs. They are reported as missing backend functionality.

---

## Error Response Contract

All backend errors use the envelope format:
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Public-safe message",
    "statusCode": 400
  }
}
```

HTTP status codes used:
- 400: `VALIDATION_ERROR`, `INVALID_RBAC_INPUT`, `INVALID_TENANT_SLUG`, `UNTRUSTED_API_ORIGIN`
- 401: `UNAUTHORIZED`, `AUTH_INVALID_CREDENTIALS`, `TENANT_INACTIVE`, `TENANT_NOT_FOUND`
- 403: `FORBIDDEN`, `ROLE_PROTECTED`, `TENANT_SCOPE_VIOLATION`
- 404: `ROLE_NOT_FOUND`, `MEMBERSHIP_NOT_FOUND`, `USER_NOT_FOUND`
- 409: `ROLE_REVISION_CONFLICT`, `MEMBERSHIP_ROLE_CONFLICT`, `DUPLICATE_RECORD`

---

## Mock Safety

| Property | Value | Enforcement |
|---|---|---|
| `VITE_USE_MOCKS` default | `false` | `.env.example` |
| Production mock requirement | `VITE_USE_MOCKS=true` AND `VITE_ENABLE_DEMO_TOOLS=true` | `resolveMockMode()` |
| Auth routes mockable | No | `isMockSupported()` returns false for `/auth/*` |
| tokenStore scope | In-memory, generation-scoped, never localStorage | `tokenStore.js` |
| Test environment mocks | `VITE_USE_MOCKS=false` | `vite.config.js` |
