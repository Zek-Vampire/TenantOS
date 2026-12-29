# RBAC cross-branch integration

Inspected Siddharth 99b82bf plus the origin and drain changes, Godson b871f0c and Rojin 585cfa2. See the [integration report](ORIGIN_RBAC_READINESS.md). HTTP routes and live RBAC persistence remain open.

## Godson · runtime and routes

Use the canonical src/start.js lifecycle with createDatabaseHooks. It publishes both services on the frozen process container. The standalone src/server.js path uses your tenant-registry.adapter.js instead. Its registry-only builder has no authentication and must stay outside protected routes. Its authenticated buildApplicationContainer uses an auth-only registry and drops both services. Prefer reusing the canonical hooks. If retaining the alternate builder, use the combined model definitions and the same M2 validation before publishing readiness.

```js
const { runtimeRbacProvider } = require('../modules/rbac/repositories');
const rbacRepositoryProvider = runtimeRbacProvider(
  { database, master, provider, masterName }, modelDefinitions, true
);
const composed = services.createServices({ ...repositories, rbacRepositoryProvider }, auth);
```

Include both composed.permissionService and composed.roleService alongside your wrapped tenantService and authService. Keep the provider private and stop new requests on drain. Do not cache a tenant repository on appRuntime.

```js
const { permissionService, roleService } = appRuntime.getTenantContainer();
const { allowed } = await permissionService.evaluate({
  principal: { userId: req.auth.userId, tenantId: req.auth.tenantId, role: req.auth.role },
  resource: 'roles', action: 'read',
});
```

Mount verified Host resolution and registry lookup, authenticate, tenant match, then requirePermission({ resource, action }) before protected handlers. Pass the exact principal projection { userId, tenantId, role } to evaluate with the server-selected resource and action. Require roles.read/create/update/delete/assign as appropriate. Gate role grant changes at least as strictly as role updates. Agree delegation limits before exposing writes to custom actors to prevent self-escalation. Keep ownership transfer separate. Never use request data to populate the principal or tenant.

Expect boolean allowed only. Preserve AUTHENTICATION_REQUIRED 401, TENANT_CONTEXT_REQUIRED and PERMISSION_DENIED 403, and AUTHORIZATION_SERVICE_ERROR 500. Test a real protected HTTP route with a stale Manager principal, a revoked grant, suspended membership, wrong tenant, missing service and persistence failure. Test Member profile/session access separately.

## Rojin · repository and seeding requirements

At 585cfa2 only the tenant repository and its tests changed since 3baf52c. Section 16 of database/RBAC_DATABASE_DESIGN.md remains the approved design. The current database/src/index.js auth model list exports Membership and Session. There are no Role, Permission or RolePermission schemas, matching factories, combined tenant RBAC provider or seed implementation. The existing repositories/membership.repository.js exposes findByUserId, create and createForProvisioning only. Add the models under database/src/models and the repositories under database/src/repositories. Extend the existing Membership repository in place. The M2 adapter already constructs the provider. Expose the following factories and models through database/src/index.js. The default CLI consumes the existing authModelDefinitions array of { name, schema, collection? }. Extend it with the three tenant schemas alongside Membership and Session, exactly once each. An embedder may alternatively supply extra modelDefinitions to start. No new database export name is assumed.

The trusted injection alternative is rbacRepositoryProvider({ tenantId }) returning the four named repositories below, directly or via a promise. The runtime rechecks the active master assignment before calling it. A supplied provider must itself bind to that tenant only. Return matching tenantId metadata on the bundle and repositories where available. Repository projections with a conflicting tenantId are rejected. Keep the provider and connection private. Never derive a model, connection or database name from HTTP input.

- Register Role, Permission and RolePermission with the existing tenant model registry. Export createRoleRepository({ tenantId, Role }), createPermissionRepository({ tenantId, Permission }), createRolePermissionRepository({ tenantId, RolePermission, Role, Permission }) and extend createMembershipRepository({ tenantId, Membership }). Obtain any additional transaction participants only from the same trusted connection.
- Each new method accepts one object with tenantId plus the named arguments below. New operations return { ok: true, data }. Absent single lookups return null inside data. Lists return arrays. Throw typed codes from the [service contract](RBAC_SERVICE_CONTRACT.md). Existing findByUserId retains the raw auth projection.
- Role repository methods are findById(roleId), findByKey(key), findAll(), create(key, name, description), update(roleId, name, description, expectedRevision), delete(roleId, expectedRevision). Return a post-write Role projection including string _id, key, name, description, isSystem, isActive, revision and deletedAt (Date or null). Keep createdAt and updatedAt in persistence. Reserve retired keys forever, including against historical role labels.
- Permission repository methods are findByKey(key), findByResourceAndAction(resource, action), findAll(), findByIds(permissionIds). Project string _id, key, resource and action. Optional isActive false or non-active status denies. Only seed approved definitions.
- RolePermission repository methods are findPermissionsByRoleId(roleId) returning an array of { roleId, permissionId } with string IDs, assignPermissions(roleId, permissionIds, expectedRevision) and removePermission(roleId, permissionId, expectedRevision). Both writes return the post-operation Role. Atomically increment revision once per changed operation. Check stale revisions even on idempotent repeats.
- Extend Membership with findByUserAndTenant(userId), findMembersByTenant() including suspended rows, and updateRole(userId, roleKey, expectedRole). Return { userId, role, status } projections. Keep role as the exact existing string. Recheck active tenant, membership, expected role, target activity and Owner restrictions at commit.
- Serialize membership assignment against deletion using a common write fence and transactions. Delete only unreferenced custom roles logically. Ensure competing grants cannot lose updates. A prior M2 read is insufficient.
- Unique indexes cover roles.key, permissions.key, permissions(resource, action), rolepermissions(roleId, permissionId) and memberships.userId. Add a nonunique memberships(role, status) index. Tenant databases are isolated.
- Consume catalogue and defaultRoles from backend/src/modules/rbac/policy.js. Seed 20 permissions and five protected roles using stable IDs and upsert local associations. No embedded grants. Repeat without duplication or changes to custom roles or historical memberships. Confirm provisional Member compatibility before rollout.

Role creation starts active, custom, with revision zero, no grants and no deletion date. Validate exact tenant-local IDs for membership, role and permission reads and writes. One Membership.role string refers to Role.key. Keep ordinary Owner assignment and demotion prohibited. Changed metadata and logical deletion increment revision once. Unchanged metadata must still check expectedRevision atomically and return the existing revision. Repeated association additions and removal of absent associations at the current revision do not advance revision. No stale request can succeed. Protect system rows and prevent all deletion while referenced.

Use typed exceptions with codes ROLE_NOT_FOUND, ROLE_PROTECTED, ROLE_IN_USE, ROLE_REVISION_CONFLICT, PERMISSION_NOT_FOUND, MEMBERSHIP_NOT_FOUND, MEMBERSHIP_ROLE_CONFLICT, TENANT_SCOPE_VIOLATION, DUPLICATE_RECORD or DATABASE_OPERATION_FAILED. Never return driver text. M2 maps missing evaluation records to denial and other storage faults to AUTHORIZATION_SERVICE_ERROR.

## Required verification

Verify M4 exports, index options and repeat seeding with two tenant databases on a disposable transaction-capable MongoDB instance. Run competing revision writes, duplicate IDs, foreign IDs, stale expectedRole, assigned deletion, assignment versus deletion, suspended references and rollback tests. Then verify both composition paths and run real HTTP tests through authenticated protected routes. Verify immediate denial after demotion without changing tokens. Run the full auth suite and verify Member compatibility before enabling grants.

For today's middleware contract check, assemble Godson backend/src and overlay Siddharth backend/src, backend/tests and backend/integration in a private temporary directory. Use the locked backend dependencies. Run `CLIENT_URL=http://tenantos.local:5173 node integration/rbac-middleware.js` there. This exercises real middleware, direct service injection and hook composition with controlled storage. It does not mount a production route or connect to MongoDB.
