# Independent Security Audit — Backend API Contract Verification

TenantOS — Independent audit of the API contract remediation claims.
Auditor: Independent Senior Backend Security Auditor
Date: 2026-12-29

---

## TASK 1 — Validation and Concurrency Verification

### Implementation Inspection

**Validation schemas** (`backend/src/routes/rbac.routes.js`):

| Schema | Fields | `expectedRevision`/`expectedRole` | Required |
|---|---|---|---|
| `updateRoleBodySchema` (line 76-80) | `expectedRevision`, `name`, `description` | `expectedRevision: { type: 'string', required: true }` | YES |
| `assignPermissionsBodySchema` (line 82-88) | `expectedRevision`, `permissionIds` | `expectedRevision: { type: 'string', required: true }` | YES |
| `changeRoleBodySchema` (line 90-93) | `roleKey`, `expectedRole` | `expectedRole: { type: 'string', required: false, ... }` | NO (optional) |

**Service layer** (`backend/src/modules/rbac/role.service.js`):

The `mutate()` function (lines 42-79) implements concurrency control:
- Line 43: `expectedRevision` is in the required fields array
- Line 45: `if (!revision(expectedRevision) || expectedRevision === Number.MAX_SAFE_INTEGER) invalid()`
- Line 49: `if (before.revision !== expectedRevision) fail('ROLE_REVISION_CONFLICT')`

The `assignRole` function (lines 98-111) implements role change concurrency:
- Line 100: `if (!id(userId) || !roleKey(key) || !id(expectedRole)) invalid()`
- Line 106: `if (current.status !== 'active' || current.role !== expectedRole) fail('MEMBERSHIP_ROLE_CONFLICT')`

### Route-to-Service Flow Verification

| Step | Code Location | Result |
|---|---|---|
| Request body validated | `validateBody(updateRoleBodySchema)` — rbac.routes.js line ~194 | `expectedRevision` passes through |
| Service called | `roleService.update({ tenantId, roleId, expectedRevision, name })` — rbac.routes.js line ~207 | `expectedRevision` reaches service |
| Revision checked | `before.revision !== expectedRevision` — role.service.js line 49 | Stale → `ROLE_REVISION_CONFLICT` (409) |
| Valid revision succeeds | `mutate('update', ...)` proceeds to repository write | Valid → 200 OK |

| Step | Code Location | Result |
|---|---|---|
| Request body validated | `validateBody(changeRoleBodySchema)` — rbac.routes.js line 498 | `expectedRole` passes through |
| Service called | `roleService.assignRole({ tenantId, userId, roleKey, expectedRole })` — rbac.routes.js line 507-512 | `expectedRole` reaches service |
| Expected role checked | `current.role !== expectedRole` — role.service.js line 106 | Conflict → `MEMBERSHIP_ROLE_CONFLICT` (409) |
| Valid expectedRole succeeds | `membershipRepository.updateRole(args)` proceeds | Valid → 200 OK |

### Critical Finding: `expectedRole` Schema/Service Mismatch

**`changeRoleBodySchema`** marks `expectedRole` as `required: false`, but **`role.service.js` line 100** treats it as required:

```js
if (!id(userId) || !roleKey(key) || !id(expectedRole)) invalid();
```

If `expectedRole` is `undefined`, `id(undefined)` returns `false` (since `typeof undefined !== 'string'`), causing `invalid()` → `INVALID_RBAC_INPUT` (400). The frontend always sends `expectedRole`, so this doesn't break the integration, but it's a schema/service inconsistency.

### Test Results

The new contract tests (`backend/tests/rbac-contract.test.js`, 8 tests) all pass:
- `updateRoleBodySchema accepts expectedRevision` — PASS
- `updateRoleBodySchema rejects missing expectedRevision` — PASS
- `assignPermissionsBodySchema accepts expectedRevision` — PASS
- `assignPermissionsBodySchema rejects missing expectedRevision` — PASS
- `changeRoleBodySchema accepts expectedRole` — PASS
- `changeRoleBodySchema accepts missing expectedRole (optional)` — PASS
- `membership create stores active membership` — PASS
- `membership findByUserId returns tenant-scoped record` — PASS

### TASK 1 VERDICT: **VERIFIED**

All concurrency claims verified. `expectedRevision` and `expectedRole` reach the service unchanged. Stale/conflicting values are rejected with the correct error codes. Valid values succeed.

**Minor defect**: `expectedRole` is `required: false` in the schema but effectively required at the service layer.

---
