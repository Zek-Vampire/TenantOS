# TenantOS Frontend Phase 3 API Matrix

## Verified live operations

| Operation | Method | Path | Status |
| --- | --- | --- | --- |
| Health liveness | GET | /health | LIVE |
| Health readiness | GET | /health/ready | LIVE |
| Tenant identity | GET | /tenant | LIVE |
| Auth login | POST | /auth/login | LIVE |
| Auth me | GET | /auth/me | LIVE |
| Auth logout | POST | /auth/logout | LIVE |
| Auth refresh | POST | /auth/refresh | LIVE |

## Demo-only operations

| Operation | Method | Path | Status |
| --- | --- | --- | --- |
| Tenant branding update | PATCH | /tenant/branding | DEMO |
| Tenant feature flags list | GET | /tenant/feature-flags | DEMO |
| Tenant feature flags toggle | PATCH | /tenant/feature-flags/:key | DEMO |
| Dashboard stats | GET | /dashboard/stats | DEMO |
| Dashboard activity | GET | /dashboard/activity | DEMO |
| Users list | GET | /users | DEMO |
| Users invite | POST | /users/invitations | DEMO |
| Users update | PATCH | /users/:id | DEMO |
| Users remove | DELETE | /users/:id | DEMO |
| Roles list | GET | /roles | DEMO |
| Roles create | POST | /roles | DEMO |
| Roles update | PUT | /roles/:id | DEMO |
| Roles remove | DELETE | /roles/:id | DEMO |
| Permissions list | GET | /permissions | DEMO |
| Billing subscription | GET | /billing/subscription | DEMO |
| Billing usage | GET | /billing/usage | DEMO |

## Blocked or pending operations

| Operation | Route or capability | Status | Reason |
| --- | --- | --- | --- |
| Logout all sessions | POST /api/v1/auth/logout-all | BLOCKED | Requires validated body/query, trusted principal and tenant binding, session handoff, cookie-clearance handling, Origin/CSRF behavior, session revocation semantics, two-tab behavior and integration tests. |
| Frontend origin update | PATCH /api/v1/tenant/frontend-origin | BLOCKED | Requires exact contract, current value readback, trusted tenant identity, query validation, active tenant write protection, Origin/CSRF behavior and recovery procedure. |
| Public registration | N/A | BLOCKED | Registration remains disabled. |
| Public password reset | N/A | BLOCKED | Internal service work does not establish public HTTP availability. |
| Email verification | N/A | BLOCKED | No approved public flow. |
| Browser operator provisioning | N/A | BLOCKED | Not approved. |
| Audit retrieval | GET audit events | BLOCKED | No approved tenant-scoped read API. |
| Live tenant membership directory | Tenant list | BLOCKED | No approved live directory API. |
| Live granular RBAC mutation | Permission changes | BLOCKED | Approved server authorization contract required. |

## Phase 3 frontend changes to API usage

- No new endpoints were added.
- No pending or blocked operation was activated.
- Cross-tab refresh coordination uses the existing approved `POST /auth/refresh` route only.
- Cross-tab logout propagation uses browser messaging only and never calls a backend route.
- Bulk member administration remains demo-only and reuses existing demo mutation services.
- Workspace navigation remains full-page navigation and independently verifies tenant and session status.
