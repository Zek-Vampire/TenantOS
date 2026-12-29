# Membership Lifecycle Audit

TenantOS — Independent audit of membership listing, invitation, status change, and removal endpoints.
Auditor: Independent Senior Backend Security Auditor
Date: 2026-12-29

---

## TASK 2 — Membership Listing Verification (`GET /rbac/memberships`)

### Implementation Inspection

**Route** (`backend/src/routes/rbac.routes.js` lines 397-440):

```js
router.get(
  '/memberships',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext,
  ...requireUsersRead(),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const scoped = container && container.rbacRepositoryProvider;
    if (!scoped) {
      throw serviceUnavailableError();
    }

    const call = await scoped({ tenantId: req.actor.tenantId });
    const members = await call('membershipRepository', 'findMembersByTenant', {});

    const search = String(req.query?.search || '')
      .trim()
      .toLowerCase();
    let items = members.map(member => ({
      id: member.userId,
      userId: member.userId,
      role: member.role,
      status: member.status,
    }));

    if (search) {
      items = items.filter(item =>
        `${item.userId} ${item.role} ${item.status}`.toLowerCase().includes(search)
      );
    }
    if (req.query?.status) {
      items = items.filter(item => item.status === req.query.status);
    }

    res.status(200).json({
      success: true,
      data: { items, total: items.length },
    });
  }
);
```

### Verification Results

| Property | Status | Evidence |
|---|---|---|
| Database-backed | VERIFIED | Uses `membershipRepository.findMembersByTenant()` → `rbac-storage.read()` → actual MongoDB `memberships.find({})` |
| Tenant filtering | VERIFIED | `scoped({ tenantId: req.actor.tenantId })` binds to actor's tenant; `rbac-storage.verifyBinding()` checks tenant against master registry |
| Search behavior | VERIFIED | Client-side filtering on `userId`, `role`, `status` via `req.query.search` |
| Status filtering | VERIFIED | `items.filter(item => item.status === req.query.status)` |
| Pagination | NOT IMPLEMENTED | No `limit`/`skip`/`page` parameters; returns all results |
| Empty result format | VERIFIED | `{ items: [], total: 0 }` |
| Response envelope | VERIFIED | `{ success: true, data: { items, total } }` |
| Authorization | VERIFIED | `requireUsersRead()` evaluates `users.read` permission via `permissionService.evaluate()` |
| Cross-tenant isolation | VERIFIED | Tenant from `Host` header only (via `tenant-resolution.middleware.js`), never client-supplied |

### Cross-Tenant Isolation Proof

Two tenants cannot see each other's memberships because:

1. `tenant-resolution.middleware.js` extracts the tenant slug from the raw `Host` header only
2. `registryTenantResolution` looks up the tenant in the master registry via `tenantService.getActiveTenant()`
3. `actorContext` builds a verified actor with `tenantId` from authentication, cross-checked against the tenant context
4. `rbac-storage.createRbacStorage()` rejects if `tenantId` is not a valid 24-char hex string
5. `rbac-storage.verifyBinding()` queries the master `tenants` collection for `_id: ObjectId(tenantId)` AND `status: 'active'` AND `'_internal.database': databaseName`
6. `scoped()` in `repositories.js` checks `checkScope(row, tenantId)` on every returned row

A request for tenant A's `Host` header cannot resolve to tenant B's database.

### TASK 2 VERDICT: **VERIFIED**

Membership listing returns real, tenant-scoped database records with correct response envelope, search, status filtering, and authorization. No pagination implemented (returns all results).

---

## TASK 3 — Invitation Security Audit (`POST /rbac/users/invitations`)

### Implementation Inspection

**Route** (`backend/src/routes/rbac.routes.js` lines 553-588):

```js
router.post(
  '/users/invitations',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext,
  ...requireUsersInvite(),
  validateBody(inviteBodySchema),
  async (req, res) => {
    const call = await scoped({ tenantId: req.actor.tenantId });
    const created = await call('membershipRepository', 'createInvitation', {
      userId: req.validated.body.email.toLowerCase(),
      roleKey: req.validated.body.roleKey,
    });

    res.status(201).json({
      success: true,
      data: {
        user: {
          userId: created.data.userId,
          email: created.data.userId,
          role: created.data.role,
          status: created.data.status,
        },
      },
    });
  }
);
```

**Repository** (`database/src/repositories/membership.repository.js` lines 390-426):

```js
async function createInvitation(input = {}) {
  return getRbacStorage().write(
    input,
    async ({ memberships, roles }) => {
      const userId = validateRbacUserId(input.userId);
      const targetKey = roleKey(input.roleKey);

      const existing = await memberships.findOne({ userId });
      if (existing) {
        reject('DUPLICATE_RECORD');
      }

      const target = roleRecord(
        await roles.findOne({ key: targetKey })
      );
      if (!target || !target.isActive) {
        reject('ROLE_NOT_FOUND');
      }

      const now = new Date();
      const membership = new Membership({
        userId,
        role: targetKey,
        status: 'invited',
        createdAt: now,
        updatedAt: now,
      });

      await membership.validate();

      const record = membership.toObject();
      await memberships.insertOne(record);

      return success(toMembershipRecord(record));
    }
  );
}
```

### Verification Results

| Property | Status | Evidence |
|---|---|---|
| Who can invite | VERIFIED | `requireUsersInvite()` evaluates `users.invite` permission |
| Tenant association | VERIFIED | `scoped({ tenantId: req.actor.tenantId })` |
| Email validation | PARTIAL | Schema: string, 1-254 chars. No email format validation (no `@` check, no domain check) |
| Duplicate handling | VERIFIED | `memberships.findOne({ userId })` → `DUPLICATE_RECORD` (409) |
| Invitation token | NOT IMPLEMENTED | No token generated, no token field |
| Token storage | NOT IMPLEMENTED | No token storage mechanism |
| Token expiry | NOT IMPLEMENTED | No expiry field |
| Invitation acceptance | NOT IMPLEMENTED | No acceptance endpoint, no acceptance flow |
| Role assignment restrictions | VERIFIED | Checks target role exists and is active (`target.isActive`) |
| Suspended tenant | VERIFIED | `registryTenantResolution` rejects suspended tenants with 403 |
| Auditability | NOT IMPLEMENTED | No audit logging, no `invitedBy`, no `invitedAt` separate from `createdAt` |

### Critical Finding: Incomplete Invitation System

The invitation endpoint creates a membership record with `status: 'invited'`, but this is NOT a complete invitation system:

1. **No invitation token** — No secure, unguessable token is generated
2. **No token storage** — No place to store a token for later validation
3. **No token expiry** — No expiration mechanism
4. **No acceptance flow** — No endpoint to accept an invitation and activate the membership
5. **No invitee tracking** — No `invitedBy` field to track who sent the invitation
6. **No email format validation** — Any string 1-254 chars is accepted as an "email"

A database record with `status: 'invited'` is just a stored record, not a functional invitation system. There is no way for an invited user to securely accept the invitation.

### TASK 3 VERDICT: **INCOMPLETE**

Invitation endpoint is partially implemented (creates a membership record with `status: 'invited'`), but lacks all security-critical invitation infrastructure: token generation, storage, expiry, and acceptance flow.

---

## TASK 4 — Membership Status Change Audit (`PATCH /rbac/memberships/:userId`)

### Implementation Inspection

**Route** (`backend/src/routes/rbac.routes.js` lines 590-619):

```js
router.patch(
  '/memberships/:userId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext,
  ...requireUsersUpdate(),
  validateParams(userIdParamSchema),
  validateBody(membershipStatusBodySchema),
  async (req, res) => {
    const call = await scoped({ tenantId: req.actor.tenantId });
    const updated = await call('membershipRepository', 'updateStatus', {
      userId: req.params.userId,
      status: req.validated.body.status,
    });

    res.status(200).json({
      success: true,
      data: { membership: updated.data },
    });
  }
);
```

**Repository** (`database/src/repositories/membership.repository.js` lines 428-462):

```js
async function updateStatus(input = {}) {
  return getRbacStorage().write(
    input,
    async ({ memberships }) => {
      const userId = validateRbacUserId(input.userId);

      const status = input.status;
      if (!['active', 'suspended'].includes(status)) {
        reject('INVALID_RBAC_INPUT');
      }

      const row = await memberships.findOne({ userId });
      if (!row) {
        reject('MEMBERSHIP_NOT_FOUND');
      }

      const current = toMembershipRecord(row);
      if (current.status === status) {
        return success(toMembershipRecord(current));
      }

      const updated = await memberships.findOneAndUpdate(
        { userId },
        { $set: { status, updatedAt: new Date() } },
        { returnDocument: 'after' }
      );

      if (!updated) {
        reject('MEMBERSHIP_NOT_FOUND');
      }

      return success(toMembershipRecord(updated));
    }
  );
}
```

### Verification Results

| Property | Status | Evidence |
|---|---|---|
| Authorized actors | VERIFIED | `requireUsersUpdate()` evaluates `users.update` permission |
| Allowed transitions | VERIFIED | `active` ↔ `suspended` only (validated in `updateStatus`) |
| Suspended membership | VERIFIED | Can be suspended and reactivated |
| Reactivation | VERIFIED | `status: 'active'` transitions suspended → active |
| Self-suspension | NOT PROTECTED | No check preventing a user from suspending themselves |
| Privilege escalation | NOT APPLICABLE | Status change doesn't change role; no direct escalation path |
| Tenant isolation | VERIFIED | `scoped()` binds to actor's tenant; `verifyBinding()` checks master registry |
| Persistence | VERIFIED | `findOneAndUpdate` persists to MongoDB |
| Session invalidation | NOT IMPLEMENTED | Suspension does not invalidate existing sessions |

### Critical Findings

1. **No self-suspension protection**: A user with `users.update` permission can suspend their own membership, potentially locking themselves out.

2. **No session invalidation**: When a membership is suspended, existing sessions/tokens are not revoked. A suspended user may continue to access the system with their existing session until it expires.

3. **`membershipStatusBodySchema` allows any string 1-64 chars**: The schema validates `status` as a string with minLength 1, maxLength 64, but does NOT restrict to `['active', 'suspended']`. The restriction is only in the repository handler. This means invalid status values pass route validation but are rejected at the repository layer with `INVALID_RBAC_INPUT` (400). This is defense-in-depth but the schema should match the business rule.

### TASK 4 VERDICT: **PARTIALLY IMPLEMENTED**

Status change works correctly for authorized actors with proper tenant isolation, but lacks self-suspension protection and session invalidation on suspension.

---

## TASK 5 — Membership Removal Audit (`DELETE /rbac/memberships/:userId`)

### Implementation Inspection

**Route** (`backend/src/routes/rbac.routes.js` lines 621-648):

```js
router.delete(
  '/memberships/:userId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext,
  ...requireUsersRemove(),
  validateParams(userIdParamSchema),
  async (req, res) => {
    const call = await scoped({ tenantId: req.actor.tenantId });
    await call('membershipRepository', 'remove', {
      userId: req.params.userId,
    });

    res.status(200).json({
      success: true,
      data: { ok: true },
    });
  }
);
```

**Repository** (`database/src/repositories/membership.repository.js` lines 464-480):

```js
async function remove(input = {}) {
  return getRbacStorage().write(
    input,
    async ({ memberships }) => {
      const userId = validateRbacUserId(input.userId);

      const row = await memberships.findOne({ userId });
      if (!row) {
        reject('MEMBERSHIP_NOT_FOUND');
      }

      await memberships.deleteOne({ userId });

      return success({ ok: true });
    }
  );
}
```

### Verification Results

| Property | Status | Evidence |
|---|---|---|
| Authorization | VERIFIED | `requireUsersRemove()` evaluates `users.remove` permission |
| Tenant isolation | VERIFIED | `scoped()` binds to actor's tenant |
| Soft vs permanent | PERMANENT | Hard `deleteOne({ userId })` — record is permanently removed |
| Audit history | NOT IMPLEMENTED | No audit trail, no `deletedAt`, no soft delete |
| Self-removal | NOT PROTECTED | No check preventing a user from removing themselves |
| Last-owner protection | NOT IMPLEMENTED | No check if the user is the last owner/admin |
| Session revocation | NOT IMPLEMENTED | No session/token revocation on removal |
| Role consistency | NOT CHECKED | No verification that removing this user won't leave roles without members |

### Critical Findings

1. **Hard deletion**: Memberships are permanently deleted with `deleteOne()`. No soft delete, no `deletedAt` timestamp, no audit trail.

2. **No last-owner protection**: The last owner/admin of a tenant can be removed, potentially leaving the tenant with no authorized administrators.

3. **No self-removal protection**: A user can remove their own membership.

4. **No session revocation**: Removed members' existing sessions are not revoked.

### TASK 5 VERDICT: **PARTIALLY IMPLEMENTED**

Removal works for authorized actors with proper tenant isolation, but uses hard deletion with no protections: no last-owner protection, no self-removal protection, no session revocation, no audit history.

---

## Summary Table — Membership Lifecycle

| Endpoint | Status | Security Gaps |
|---|---|---|
| `GET /rbac/memberships` | VERIFIED | No pagination |
| `POST /rbac/users/invitations` | INCOMPLETE | No token, no expiry, no acceptance flow, no email validation |
| `PATCH /rbac/memberships/:userId` | PARTIAL | No self-suspension protection, no session invalidation |
| `DELETE /rbac/memberships/:userId` | PARTIAL | Hard delete, no last-owner protection, no self-removal protection, no session revocation, no audit trail |
