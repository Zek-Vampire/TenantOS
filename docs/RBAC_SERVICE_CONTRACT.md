# Week 3 Day 2 and Day 3 RBAC services

M2 implements policy and business rules. The production startup hooks require RBAC persistence. Standalone service composition remains opt-in. No new HTTP endpoints are exposed. The [handoffs](RBAC_CROSS_BRANCH_HANDOFFS.md) identify the remaining persistence, runtime and route work. Section 16 of Rojin's RBAC_DATABASE_DESIGN.md at 3baf52c supersedes the earlier embedded-grant proposal.

## Catalogue and seed input

The sole policy source is [policy.js](../backend/src/modules/rbac/policy.js). Its frozen exports are PERMISSIONS (keys), catalogue (key, resource, action), systemKeys and defaultRoles. Each key is resource joined to action by one dot. M4 should consume the definitions as seed input, translating permissionKeys to local associations. Never persist permissionKeys on Role.

| Resource | Exact actions |
|---|---|
| users | read, invite, update, remove |
| roles | read, create, update, delete, assign |
| projects | read, create, update, delete |
| branding | read, update |
| billing | read, update |
| audit_logs | read |
| tenant_settings | read, update |

| System key | Grants |
|---|---|
| owner | All 20 catalogue entries |
| admin | All 20 catalogue entries |
| manager | users.read, roles.read, projects.read, projects.create, projects.update, tenant_settings.read |
| viewer | users.read, roles.read, projects.read, tenant_settings.read |
| member | Empty array pending workspace compatibility verification |

Each role has an explicit frozen array. No wildcard, hierarchy or automatic grants. The system matrix bounds permitted grants if seed records drift. A grant still needs a live tenant-local association. Owner and Admin differ in protected ownership operations. All ordinary Owner assignments and demotions are blocked, including when multiple owners exist.

## Composition and decisions

Pass rbacRepositoryProvider on the first argument of createServices(repositories, auth). Without that property standalone callers retain the previous service shape. Production hooks reject absent dependencies before publishing the container. No in-memory fallback exists. With the property, the returned object includes permissionService and roleService alongside the previous services. Missing dependencies cannot authorize requests.

```js
await permissionService.evaluate({
  principal: { userId, tenantId, role },
  resource: 'users',
  action: 'invite',
});
```

Only authenticated middleware may build this input. The supplied role must be a syntactically valid role key. A valid stale role carries no authority. It must first match the principal tenant to the verified Host tenant. The evaluator receives no session or token and cannot authenticate a caller itself. It validates the principal projection, resolves an active tenant and rereads Membership.role on every decision. It follows Role.key to active Role, then RolePermission.roleId to permission IDs and exact Permission records. It checks role revision, activity and membership again before allowing. These reads do not serialize a subsequent write against later revocation.

Return only { allowed: true } or { allowed: false }. Invalid inputs, unknown pairs, missing membership, suspension, missing or disabled roles, and absent or disabled grants deny. Scope violations, malformed projections, unavailable providers and driver failures raise a sanitized AUTHORIZATION_SERVICE_ERROR. A matching historical label is never lowercased or converted to an ID.

## Management

All roleService methods accept one plain object containing trusted tenantId and the following additional fields. Controllers must authorize the actor before invoking any method. userId identifies the managed membership. No input may override storage selection.

| Method | Additional fields | Success data |
|---|---|---|
| list | none | Array excluding deleted roles |
| findById | roleId | Role |
| findByKey | key | Role |
| create | key, name, optional description | New custom Role without grants |
| update | roleId, name, optional description, expectedRevision | Updated Role |
| delete | roleId, expectedRevision | Disabled Role with deletedAt |
| assignPermissions | roleId, permissionIds, expectedRevision | Role after addition |
| removePermission | roleId, permissionId, expectedRevision | Role after removal |
| assignRole | userId, roleKey, expectedRole | userId, role, status |

Success is { ok: true, data }. Returned roles include _id, key, name, description, isSystem, isActive, revision and deletedAt. Other storage fields are omitted. Keys match `^[a-z][a-z0-9_-]{0,63}$`. Names are trimmed. System keys and equivalent display names are reserved. Metadata cannot carry grants, lifecycle state or role identity. The role key remains reserved after deletion. Both suspended and active references prevent deletion.

New custom roles start at revision zero. Revision is a nonnegative safe integer. Repeating unchanged metadata after name trimming and description preservation still requires a conditional repository call and returns the existing revision. Each changed write must return exactly the next revision. A duplicate-free, nonempty grant batch adds to existing grants. Already applied additions and absent association removals with the current revision are no-ops returning the same revision. Duplicate input IDs are rejected. All permission IDs must resolve locally. Only recognized active entries can be added. Removal can revoke an existing disabled grant. M4 owns atomicity and uniqueness. Membership assignment requires active membership, active local role and exact string expectedRole. Current membership reads and prechecks do not replace transactional predicates.

## Errors and compatibility

| Management code | Status |
|---|---|
| INVALID_RBAC_INPUT | 400 |
| ROLE_PROTECTED, TENANT_SCOPE_VIOLATION | 403 |
| ROLE_NOT_FOUND, MEMBERSHIP_NOT_FOUND, PERMISSION_NOT_FOUND | 404 |
| ROLE_IN_USE, ROLE_REVISION_CONFLICT, MEMBERSHIP_ROLE_CONFLICT, DUPLICATE_RECORD | 409 |
| DATABASE_OPERATION_FAILED | 503 |

Duplicate permission keys or resource/action pairs in one resolution are malformed storage results. Tenant scope metadata, when present, must be an own data property. Storage errors do not expose driver text or private tenant assignments. Existing authentication uses findByUserId and its raw projection unchanged. Login, me, refresh, logout, trusted provisioning and the five-field principal remain separate from the new permission decisions. Owner/Admin frontend-origin access remains an exact route rule. Existing Member profile and session access must remain available. Verify project and workspace actions with M1 and M3 before finalizing Member seeding. Do not reinterpret existing membership labels or grant an unrecognized label access.
