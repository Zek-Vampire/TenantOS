# Combined Week 3 + Week 4 Sprint — Day 3 API Contract Matrix

Date: 2026-12-30  
Status: **All candidate RBAC HTTP routes remain GATED (`live: false` / `LIVE_RBAC_ENABLED = false`).**

## 1. Candidate Backend Routes (`origin/Godson` @ `2a40498edacc4aa28eec5d737a53cd7b7d18d330`) vs Demo Endpoints

| Capability | Candidate Live Route | Demo Route (`endpoints.js`) | Request DTO (Candidate) | Response DTO (Candidate) | Required Permission (Route) | Validation / Error Notes | Availability |
|---|---|---|---|---|---|---|---|
| List roles | `GET /api/v1/tenant/roles` | `GET /roles` | None (tenant from Host) | `{ success: true, data: { roles: Role[] } }` | `roles.read` | `Role`: `_id, key, name, description, isSystem, isActive, revision, deletedAt` | **BLOCKED** (integration pending) |
| Get role | `GET /api/v1/tenant/roles/:roleId` | — | Param `roleId` | `{ success: true, data: { role: Role } }` | `roles.read` | **Bug:** `roleIdParamSchema` uses `/^[a-z][a-z0-9_-]{0,63}$/`, rejecting hex ObjectIds starting with digits | **BLOCKED** |
| Create role | `POST /api/v1/tenant/roles` | `POST /roles` | `{ key, name, description? }` | `{ success: true, data: { role: Role } }` | `roles.create` | Literal key pattern; rejects system keys | **BLOCKED** |
| Update role metadata | `PATCH /api/v1/tenant/roles/:roleId` | `PUT /roles/:id` | `{ name, description?, expectedRevision }` | `{ success: true, data: { role: Role } }` | `roles.update` | **Mismatch:** HTTP `PATCH` vs demo `PUT`; `roleIdParamSchema` rejects digit-leading IDs | **BLOCKED** |
| Delete role | `DELETE /api/v1/tenant/roles/:roleId` | `DELETE /roles/:id` | Query `expectedRevision` | `{ success: true, data: { role: Role } }` | `roles.delete` | **Mismatch:** query string `expectedRevision` vs demo JSON body | **BLOCKED** |
| List permissions | `GET /api/v1/tenant/permissions` | `GET /permissions` | None | `{ success: true, data: { permissions: [{ key, resource, action }] } }` | `roles.read` | **Blocker:** omits `id` / `_id`, cannot map to `permissionIds` mutations | **BLOCKED** |
| Role permissions | `GET /api/v1/tenant/roles/:roleId/permissions` | — | Param `roleId` | `{ roleId, permissions }` | `roles.read` | **Confirmed Bug:** Godson `role.service.js` line 172 shadows `permissions` helper (`const permissions = ...`), causing TDZ `ReferenceError` | **BLOCKED** |
| Assign permissions | `POST /api/v1/tenant/roles/:roleId/permissions` | `PUT /roles/:id` (`command: 'add'`) | `{ permissionIds: string[], expectedRevision }` | `{ success: true, data: { role: Role } }` | `roles.assign` | **Mismatch:** Day 2 design separates `roles.assign` (membership) from `roles.update` (grants); no IDs from catalogue | **BLOCKED** |
| Remove permission | **MISSING** | `PUT /roles/:id` (`command: 'remove'`) | — | — | — | No confirmed HTTP permission-removal endpoint on `origin/Godson` | **BLOCKED** |
| List memberships | `GET /api/v1/tenant/memberships` | `GET /users` | None | `{ success: true, data: { memberships: [{ userId, role, status, revision? }] } }` | `users.read` | No `email`, `displayName`, or invitation data returned | **BLOCKED** |
| Assign role | `PATCH /api/v1/tenant/memberships/:userId` | `PATCH /users/:id` | `{ role, expectedRole, expectedRevision }` (string revision coerced via `Number()`) | `{ success: true, data: { membership } }` | `users.update` | **Three-way mismatch** (see Section 2) + route checks `users.update` rather than `roles.assign` | **BLOCKED** |
| Current-user grants | **UNCONFIRMED** | Demo `login`/`mockDb` | — | — | Authenticated | No approved HTTP endpoint for authoritative live granular permissions | **BLOCKED** |
| Invitations | **NOT IMPLEMENTED** | `POST /users/invitations` | — | — | — | Demo-only local storage; no mail delivery or live membership record | **BLOCKED** |
| Feature flags | **NOT IMPLEMENTED** | `GET/PATCH /tenant/feature-flags` | — | — | — | Demo-only browser state; flags never grant authorization | **BLOCKED** |

## 2. Three-Way Membership Assignment Contract Mismatch

| Layer / Owner | Required Inputs | Revision Field | Notes |
|---|---|---|---|
| Godson HTTP (`tenant.routes.js`) | Param `userId`; body `{ role, expectedRole, expectedRevision }` | String `expectedRevision` (coerced with `Number()`) | Requires `users.update` instead of `roles.assign` |
| Godson Service (`role.service.js`) | `tenantId, userId, roleKey, expectedRole, expectedRevision, actingUserId` | Safe integer `expectedRevision` | Checks `actorSeniority < targetSeniority` (strict `<` may allow peer self-tier assignment) |
| Siddharth Service (`role.service.js`) | `tenantId, userId, roleKey, expectedRole` | **None** | No `expectedRevision`, no `actingUserId` |
| Rojin Repository (`membership.repository.js`) | `userId, roleKey, expectedRole` | **None** | Transactional `findOneAndUpdate` predicated on `{ userId, role: expectedRole, status: 'active' }` |
| Frontend Demo (`users.service.js`) | `PATCH /users/:id` `{ roleId, expectedRole }` (+ optional `expectedRevision` tested) | Optional integer | Resolves `roleId` to active tenant-local role; preserves legacy invited-row edits |

## 3. Known Error Codes Normalized by `rbacContract.js`
`MEMBERSHIP_ROLE_CONFLICT`, `MEMBERSHIP_REVISION_CONFLICT`, `ROLE_NOT_FOUND`, `MEMBERSHIP_NOT_FOUND`, `ROLE_PROTECTED`, `MEMBERSHIP_INACTIVE`, `INSUFFICIENT_AUTHORITY`, `PERMISSION_DENIED`, `INVALID_RBAC_INPUT`, `AUTHORIZATION_SERVICE_ERROR`, `ROLE_IN_USE`, `ROLE_REVISION_CONFLICT`, `DUPLICATE_RECORD`, `RBAC_CONTRACT_PENDING`.
