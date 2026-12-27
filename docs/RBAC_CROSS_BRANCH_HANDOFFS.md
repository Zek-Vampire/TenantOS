# RBAC cross-branch integration

Inspected Siddharth a057004, Godson b871f0c and Rojin 3baf52c. M2 tested actual middleware with controlled storage. No deployed route or MongoDB RBAC integration is certified.

## Godson · runtime and routes

In backend/src/integration/tenant-registry.adapter.js, buildApplicationContainer currently returns a frozen tenant/auth wrapper. In its authenticated composition pass the following dependency into createServices alongside the tenant and branding repositories. Use the existing trusted master provider, tenant provider and validated master database name. Variable names below describe dependencies.

```js
const { createRbacRepositoryProvider } = require('../modules/rbac/repositories');
const rbacRepositoryProvider = createRbacRepositoryProvider({
  database, master, provider, masterName,
});
const composed = services.createServices({ ...repositories, rbacRepositoryProvider }, auth);
```

Include permissionService: composed.permissionService in the returned frozen container. Keep the existing wrapped tenantService and authService. Expose roleService only to trusted controllers. Coordinate the same injection in M2's tenant-integration.js buildContainer when the tenant model registry is available. Use the existing process-wide appRuntime. Do not retain any tenant-specific repository there.

Mount verified Host resolution and registry lookup, authenticate, tenant match, then requirePermission({ resource, action }) before protected handlers. Pass the exact principal projection { userId, tenantId, role } to evaluate with the server-selected resource and action. Require roles.read/create/update/delete/assign as appropriate. Gate role grant changes at least as strictly as role updates. Agree delegation limits before exposing writes to custom actors to prevent self-escalation. Keep ownership transfer separate. Never use request data to populate the principal or tenant.

Expect boolean allowed only. Preserve AUTHENTICATION_REQUIRED 401, TENANT_CONTEXT_REQUIRED and PERMISSION_DENIED 403, and AUTHORIZATION_SERVICE_ERROR 500. Test a real protected HTTP route with a stale Manager principal, a revoked grant, suspended membership, wrong tenant, missing service and persistence failure. Test Member profile/session access separately.

## Rojin · repository and seeding requirements

At 3baf52c the auth model list exports Membership and Session. The three RBAC factories are absent. Implement the following provisional adapter conventions or agree the projection changes before enabling the provider.

- Register Role, Permission and RolePermission with the existing tenant model registry. Export createRoleRepository({ tenantId, Role }), createPermissionRepository({ tenantId, Permission }), createRolePermissionRepository({ tenantId, RolePermission, Role, Permission }) and extend createMembershipRepository({ tenantId, Membership }). Obtain any additional transaction participants only from the same trusted connection.
- Each new method accepts one object with tenantId plus the named arguments below. New operations return { ok: true, data }. Absent single lookups return null inside data. Lists return arrays. Throw typed codes from the [service contract](RBAC_SERVICE_CONTRACT.md). Existing findByUserId retains the raw auth projection.
- Role repository methods are findById(roleId), findByKey(key), findAll(), create(key, name, description), update(roleId, name, description, expectedRevision), delete(roleId, expectedRevision). Return a post-write Role projection including string _id, key, name, description, isSystem, isActive, revision and deletedAt (Date or null). Keep createdAt and updatedAt in persistence. Reserve retired keys forever, including against historical role labels.
- Permission repository methods are findByKey(key), findByResourceAndAction(resource, action), findAll(), findByIds(permissionIds). Project string _id, key, resource and action. Optional isActive false or non-active status denies. Only seed approved definitions.
- RolePermission repository methods are findPermissionsByRoleId(roleId) returning an array of { roleId, permissionId } with string IDs, assignPermissions(roleId, permissionIds, expectedRevision) and removePermission(roleId, permissionId, expectedRevision). Both writes return the post-operation Role. Atomically increment revision once per changed operation. Check stale revisions even on idempotent repeats.
- Extend Membership with findByUserAndTenant(userId), findMembersByTenant() including suspended rows, and updateRole(userId, roleKey, expectedRole). Return { userId, role, status } projections. Keep role as the exact existing string. Recheck active tenant, membership, expected role, target activity and Owner restrictions at commit.
- Serialize membership assignment against deletion using a common write fence and transactions. Delete only unreferenced custom roles logically. Ensure competing grants cannot lose updates. A prior M2 read is insufficient.
- Unique indexes cover roles.key, permissions.key, permissions(resource, action), rolepermissions(roleId, permissionId) and memberships.userId. Add a nonunique memberships(role, status) index. Tenant databases are isolated.
- Consume catalogue and defaultRoles from backend/src/modules/rbac/policy.js. Seed 20 permissions and five protected roles using stable IDs and upsert local associations. No embedded grants. Repeat without duplication or changes to custom roles or historical memberships. Confirm provisional Member compatibility before rollout.

## Day 3 verification

First verify M4 exports, index options and repeat seeding with two tenant databases on a disposable transaction-capable MongoDB instance. Run competing revision writes, duplicate IDs, foreign IDs, stale expectedRole, assigned deletion, assignment versus deletion, suspended references and rollback tests. Then wire both composition paths and run real HTTP tests through authenticated protected routes. Verify immediate denial after demotion without changing tokens. Run the full auth suite and verify Member compatibility before enabling grants.

For today's middleware contract check, assemble Godson backend/src and overlay Siddharth backend/src, backend/tests and backend/integration in a private temporary directory. Use the locked backend dependencies. Run `CLIENT_URL=http://tenantos.local:5173 node integration/rbac-middleware.js` there. This uses real authentication and permission middleware plus M2 services and a test-only provider. It does not mount a production route or connect to MongoDB.
