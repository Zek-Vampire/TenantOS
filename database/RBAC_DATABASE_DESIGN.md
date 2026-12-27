# TenantOS RBAC Database Design

## Sprint Day 1

Date: 27 December 2026
Owner: M4 - Rojin
Branch: Rojin
Status: Architecture direction approved by M2; final repository contract and explicit seed matrix pending alignment
Baseline: 7e893c6

## 1. Objective

Design tenant-isolated role and permission persistence
without breaking the existing authentication contract.

Day 1 is architecture and contract design only.

## 2. Existing architecture

Master database:
- Tenant registry
- Global Identity records

Individual tenant databases:
- Membership records
- Session records

Membership currently contains:
- userId
- role
- status
- createdAt
- updatedAt

The existing unique userId index enforces one membership
per identity within each tenant database.

## 3. Proposed Role schema

Collection: roles
Location: individual tenant database

Fields:

| Field | Type | Requirement |
|---|---|---|
| key | String | Required, immutable, tenant-unique |
| name | String | Required, human-readable |
| description | String | Optional |
| kind | String | system or custom |
| permissionKeys | Array of strings | Required, distinct recognized permission keys |
| status | String | active or disabled |
| revision | Number | Nonnegative integer for conditional updates |
| createdAt | Date | Managed timestamp |
| updatedAt | Date | Managed timestamp |

New role keys should use a canonical lowercase format.

Existing membership role values must continue to use
exact matching. No automatic privilege-changing
normalization of historical role values is permitted.

System role protection and allowed modifications require
agreement with the service owner.

## 4. Proposed Permission schema

Collection: permissions
Location: individual tenant database

Fields:

| Field | Type | Requirement |
|---|---|---|
| key | String | Required, immutable, tenant-unique |
| resource | String | Required, immutable, recognized resource |
| action | String | Required, immutable, recognized action |
| name | String | Required |
| description | String | Optional |
| status | String | active or disabled |
| createdAt | Date | Managed timestamp |
| updatedAt | Date | Managed timestamp |

The recognized permission catalogue is defined by an
approved server-side policy, not by clients.

Tenants may assign recognized permissions to custom
roles but must not invent permission identifiers that
implicitly authorize backend operations.

Permission names and initial grants require M2 agreement.

## 5. User-role mapping

Reuse the existing Membership.role field as a reference
to Role.key within the same tenant database.

Relationship:

Identity -> Membership -> Role -> Permission

Cardinality:

- One identity can have memberships in multiple tenants.
- One membership has one current role.
- One role can be assigned to multiple memberships.
- One role can contain multiple permission keys.
- One permission can appear in multiple roles.

A separate UserRole collection is not currently required.

Preserve the existing five-field authentication principal.
Do not introduce multiple simultaneous roles without
a coordinated contract change.

## 6. Tenant isolation

Role and Permission models will be registered on each
tenant's trusted Mongoose connection.

All repository calls must use the verified tenant scope.

Rules:

- Never resolve tenant databases from client-supplied names.
- Never search another tenant's collections for a role.
- Identical role keys may exist in different tenants.
- Role assignments must resolve locally.
- Missing, disabled or unknown roles grant no new permissions.
- Unknown or disabled permissions grant no authority.
- Authorization-time storage errors must fail closed.

## 7. Required indexes

| Collection | Index | Options | Purpose |
|---|---|---|---|
| roles | { key: 1 } | unique | Stable role identity per tenant |
| permissions | { key: 1 } | unique | Permission identity per tenant |
| permissions | { resource: 1, action: 1 } | unique | Prevent ambiguous permission pairs |
| memberships | { userId: 1 } | unique, existing | One membership per tenant user |
| memberships | { role: 1, status: 1 } | non-unique | Role assignment lookup and deletion checks |

No duplicate compound tenantId indexes are needed for
collections physically isolated by tenant database.

Additional indexes should be justified by actual queries.

Permission array uniqueness is validated within each
role document, not through a unique multikey index.

## 8. Existing role compatibility

Existing roles:
- owner
- admin
- member

New sprint roles:
- admin
- manager
- viewer
- custom roles

Preserve existing owner and member semantics.

Do not automatically migrate historical memberships,
grant owner privileges to admin, or expand member
permissions without an approved policy.

The final default role and permission matrix must be
agreed with M2.

## 9. Data-integrity requirements

MongoDB does not automatically enforce references
between these collections.

Repository operations must ensure:

- Assigned roles exist, are active and belong to the
  resolved tenant.
- Role permissions reference recognized active permissions.
- Permission keys are unique within each role.
- Concurrent role updates use revision checks.
- Role assignment and deletion cannot create dangling
  references through concurrent writes.
- Roles referenced by active or suspended memberships
  cannot be deleted without a coordinated reassignment.
- Retired role keys must not be reused in ways that
  reactivate historical membership assignments.
- Sensitive writes must revalidate the active tenant.

Use transactional protection where required by
cross-document consistency.

## 10. Proposed repository service boundary

Role repository:
- findByKey
- list
- create
- update
- disable

Permission repository:
- findByKey
- list
- resolveRecognizedKeys

Membership repository extension:
- assignRole

Proposed database permission lookup:
- findByResourceAction({ tenantId, resource, action })

Confirmed M1 middleware boundary (Godson b871f0c):

permissionService.evaluate({
  principal: { userId, tenantId, role },
  resource,
  action
})

The service returns an object containing a boolean
allowed field.

The database must support exact resource/action lookup,
current membership resolution and recognized permission
references.

No implicit role hierarchy or wildcard grants.
The service must resolve current membership and role
state rather than trusting stale role claims.

The permission key encoding and exact resource/action
catalogue remain subject to M2 agreement.

The service layer owns authorization decisions and
permission policies. The database owns persistence,
reference integrity and tenant isolation.

Final method inputs, outputs and error contracts
require agreement with M2.

## 11. Day 2 implementation plan

After contract alignment:

- Implement Role model.
- Implement Permission model.
- Register both on tenant connections.
- Implement role-permission persistence.
- Implement tenant-specific membership role assignment.
- Add approved default role seed data.

## 12. Day 3 verification plan

- Role and permission CRUD persistence.
- Cross-tenant isolation.
- Duplicate key rejection.
- Invalid permission rejection.
- Role assignment integrity.
- Concurrent assignment and role deletion.
- Idempotent default role seeding.
- Index and relationship verification.
- Existing authentication regression.

## 13. Pending integration decisions

- Final permission catalogue and exact identifiers.
- Default Admin, Manager and Viewer capabilities.
- Owner and member compatibility.
- Protected system role behavior.
- Repository input and output contracts.
- Role deletion and reassignment behavior.
- Immediate permission revocation semantics.

No new authorization grants are enabled by this design.

## 14. Cross-branch review

Reviewed Godson commit b871f0c:
Add Express permission authorization middleware.

The middleware uses verified tenant context and invokes
the permission evaluator with principal, resource and
action.

Database design updated to support both stable permission
keys and unique resource/action pairs.

Reviewed Siddharth commit a057004 and existing RBAC
decision documents.

Existing owner/admin/member behavior remains preserved.

Pending: M2 confirmation of the final permission
catalogue, role matrix and persistence interfaces.

Day 1 changes are documentation only. No existing
model, repository or authorization behavior is changed.

## 15. M2 Approved Decisions

Date: 27 December 2026

M2 approved the overall database design direction,
subject to the following implementation requirements.

These decisions supersede conflicting proposals in
earlier sections of this document.

### 15.1 Approved permission catalogue

| Resource | Actions |
|---|---|
| users | read, invite, update, remove |
| roles | read, create, update, delete, assign |
| projects | read, create, update, delete |
| branding | read, update |
| billing | read, update |
| audit_logs | read |
| tenant_settings | read, update |

Total: 20 permissions.

Permission keys use the exact resource.action format.

Both permission key and resource/action pair must be
unique within each tenant database.

No additional permission identifiers may be introduced
without M1 and M2 coordination.

### 15.2 Default roles

System role keys:

- owner
- admin
- manager
- viewer
- member

Owner is the highest tenant-level role.
Admin supports organization and user/role management,
excluding ownership transfer.
Manager supports operational project management and
appropriate read access.
Viewer has read-only capabilities.
Member preserves existing workspace membership behavior.

All permissions must be explicitly assigned.

No role hierarchy, wildcard grants or implicit inheritance.

The exact permission arrays require M2 confirmation,
particularly historical Member and project capabilities.
Do not infer sensitive billing or audit permissions
from a general read-only role description.

### 15.3 Membership compatibility

The current Membership.role field is a required string,
not an ObjectId reference.

M4 proposes retaining the existing string representation
and resolving it against the tenant-local Role.key.

- No destructive membership migration.
- No automatic role conversion.
- Preserve existing owner/admin/member values.
- Preserve existing authentication principal format.
- New role assignments require an existing active
  tenant-local role.
- Unknown roles grant no new fine-grained permissions.

Historical role-only authorization remains unchanged
until coordinated backend integration.

### 15.4 Role protections

- Owner cannot be deleted.
- Default Admin, Manager and Viewer cannot be deleted.
- Default system role definitions cannot be changed
  through ordinary custom-role management.
- Custom roles assigned to memberships cannot be deleted.
- Check both active and suspended memberships.
- Ownership transfer is a separate restricted operation.
- The final Owner cannot be removed or demoted.
- Custom roles receive explicit permissions only.

M4 additionally proposes protecting the default Member
role from deletion to preserve historical memberships.
This conservative rule requires M2 confirmation.

Ordinary membership role updates must not perform
ownership transfers.

### 15.5 Proposed exact Role repository contracts

findById({ tenantId, roleId })

findByKey({ tenantId, key })

findAll({ tenantId })

create({
  tenantId,
  key,
  name,
  description
})

update({
  tenantId,
  roleId,
  name,
  description,
  expectedRevision
})

delete({
  tenantId,
  roleId,
  expectedRevision
})

Role creation through the ordinary repository creates
custom roles only. System role creation is restricted
to approved internal seeding.

Ordinary metadata updates cannot modify permission grants,
role key, role kind or system status.

M4 proposes logical deletion of eligible custom roles,
retaining a disabled role record and its reserved key.

### 15.6 Proposed exact Permission repository contracts

findByKey({ tenantId, key })

findByResourceAndAction({
  tenantId,
  resource,
  action
})

findAll({ tenantId })

findByIds({ tenantId, permissionIds })

Permission records are created through the approved
catalogue seeding process, not arbitrary client requests.

### 15.7 Proposed role-permission repository contracts

findPermissionsByRoleId({
  tenantId,
  roleId
})

assignPermissions({
  tenantId,
  roleId,
  permissionIds,
  expectedRevision
})

removePermission({
  tenantId,
  roleId,
  permissionId,
  expectedRevision
})

M4 proposes storing canonical permission keys inside
the Role document.

Permission IDs supplied to assignment operations must
resolve to recognized active permissions within the
same tenant.

assignPermissions adds distinct permissions without
creating duplicates. removePermission removes a
specific permission.

Permission mutations are protected by the role revision.

The storage design does not implement a separate
permission evaluator.

### 15.8 Proposed Membership repository contracts

findByUserAndTenant({
  tenantId,
  userId
})

updateRole({
  tenantId,
  userId,
  roleKey,
  expectedRole
})

findMembersByTenant({ tenantId })

Preserve the existing findByUserId method for compatibility.

Membership role updates must verify the target role,
current membership and active tenant scope.

Concurrent assignment and role deletion must be
serialized through suitable transaction and write-fencing
controls, rather than an unprotected read-then-write.

### 15.9 Implementation acceptance requirements

Before Day 2 is considered complete:

- Final schema definitions and relationships.
- Exact Membership.role compatibility behavior.
- Agreed repository method signatures.
- Approved explicit default role seed data.
- Required unique indexes.
- Cross-tenant isolation tests.
- Duplicate permission tests.
- Protected role tests.
- Role deletion tests.
- Membership assignment tests.

M2 owns permission policy and evaluation.
M4 owns schema design, persistence and integrity.

No M1 middleware or M2 service code is modified
by the M4 database implementation.

### 15.10 Outstanding confirmation

- Exact explicit permission arrays for all five roles.
- Existing Member and project behavior.
- Final repository signatures and mutation semantics.
- Default Member deletion protection.
- Logical custom-role deletion and permanent key reservation.
- Repository record shapes and error codes.

Day 1 remains design-only work.
Model implementation begins on Day 2.
