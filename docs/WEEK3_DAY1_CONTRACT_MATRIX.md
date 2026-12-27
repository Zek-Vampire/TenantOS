# M3 · Day 1 contract matrix

The status applies to the specific layer in each row. No Week 3 HTTP operation is enabled. See [source revisions and implementation plan](WEEK3_DAY1_FRONTEND_PLAN.md).

| Status | Boundary | Evidence and decision |
|---|---|---|
| IMPLEMENTED AND VERIFIED | Frontend presentation and transport gates | Current tests and intercepted browser checks. Phase 6 previously exercised real tenant discovery, login, me, refresh and logout. Keep the public auth user {id,email,role} and cookie/session logic unchanged. |
| EXISTING DEMO | Role, catalogue and member services | GET/POST /roles, PUT/DELETE /roles/:id, GET /permissions, GET /users, PATCH/DELETE /users/:id and POST /users/invitations are mock registry paths. They establish no server contract. |
| APPROVED DESIGN | M2 policy and M4 §16 | One local role per membership, explicit RolePermission associations, immutable keys and revision-checked mutation. |
| APPROVED DESIGN | Internal evaluator and role service | M1 middleware and M2 service code exist on separate branches. No integrated runtime claim. |
| PROPOSED PUBLIC DTO | Role, Permission, Membership and Invitation | Examples below. Public field selection, nullability, identifiers and envelopes pending. |
| PROPOSED HTTP CONTRACT | Role CRUD, grant operations, member listing and assignment, invitations, current-user grants | Capabilities only. M1 must confirm routes, verbs, bodies, pagination, error mapping, revision transport and authorization. No assumed URI. |
| NOT IMPLEMENTED | Invitation storage, delivery and acceptance | No persistence or mail guarantee. Demo invites are local. |
| BLOCKED | Live RBAC and adjacent features | No approved grant read, role administration, member management, suspension, invitations, flags, analytics, audit, billing or export contract. Registration and recovery stay closed. No logout-all or frontend-origin activation. |

## Trust and data boundaries

M1 resolves verified Host and registry, authenticates, matches tenant, then uses server-selected resource/action. The tenant container supplies permissionService.evaluate({principal:{userId,tenantId,role},resource,action}). Only a boolean allowed property is valid. This internal call is never a browser request. M2 re-reads active local membership and role, bounds system grants by policy, requires a local association and checks for change during evaluation. A read check cannot guarantee a later write. Never trust a browser principal, role label, JWT grant array, client tenant override or demo storage.

M4 §16 supersedes embedded grants. Tenant-local Role stores _id, key, name, description, isSystem, isActive, revision, createdAt, updatedAt and deletedAt. Permission stores _id, key, resource and action. RolePermission stores roleId and permissionId with unique pairs. Role and permission keys are tenant-unique. The resource/action pair is unique. New repositories return {ok:true,data} on success. Preserve existing auth repository returns. M2 records.js projects Role as _id, key, name, description, isSystem, isActive, revision and deletedAt. Neither storage nor service projection defines the HTTP shape.

### Proposed public DTO examples

```json
{
  "role": {
    "id":"role-001","key":"manager","name":"Manager","description":"Operational management",
    "isSystem":true,"isActive":true,"revision":0,
    "permissions":["users.read","roles.read","projects.read","projects.create","projects.update","tenant_settings.read"],
    "createdAt":"2026-12-28T09:00:00Z","updatedAt":"2026-12-28T09:00:00Z"
  },
  "permission":{"id":"permission-001","key":"users.invite","resource":"users","action":"invite","name":"Invite users"},
  "membership":{"userId":"user-001","name":"Alex Morgan","email":"alex@example.com","role":"manager","status":"active"}
}
```

This groups independent examples for reading. It is not a response envelope. The server must select and serialize public IDs. The frontend should validate the approved shape before binding it. Keep role.id for record mutations and role.key for membership assignment. Never slugify the display name. Treat timestamps, embedded grant keys, member counts and permission names as unconfirmed. Do not interpret a missing grant list as an empty list. Resolve grants through an approved tenant-scoped projection, build key ↔ ID maps, and group permissions by resource with an authorized name or key as label. Reject unknown, duplicated or cross-tenant references. Disable editing on incomplete data.

Global Identity supplies optional authorized name and email. Local Membership has userId, one string role matching Role.key, and active or suspended status. Use userId for selection, self checks and writes. Missing identity fields need neutral labels, not fabricated addresses. Demo user.id and roleId cannot be assumed to be live userId or roleKey. Resolve the selected local role ID to its active key and retain the original membership role separately. For example, changing viewer to manager submits the service inputs {"userId":"user-001","roleKey":"manager","expectedRole":"viewer"}. Never use a role revision in place of expectedRole.

## Approved service inputs and concurrency

| M2 method | Arguments | Frontend preparation |
|---|---|---|
| create | key, name, optional description | Validate immutable key, create empty custom role, then obtain revision before granting. |
| update | roleId, name, optional description, expectedRevision | Metadata only. Never send lifecycle, system or key fields. |
| delete | roleId, expectedRevision | Confirm logical deletion of unassigned custom role. Active and suspended references both block. Deleted keys remain reserved. |
| assignPermissions | roleId, permissionIds, expectedRevision | Nonempty additive batch of distinct, recognized active tenant-local IDs. Duplicate inputs are invalid. |
| removePermission | roleId, permissionId, expectedRevision | Separate removal per local association, including revocation of a disabled grant. |
| assignRole | userId, roleKey, expectedRole | Active local target role and active membership. Compare original string exactly. |

Keys match `^[a-z][a-z0-9_-]{0,63}$`. Reserve owner, admin, manager, viewer and member. System definitions cannot be edited or deleted through custom-role operations. Assignment to or from owner is protected, including the last owner. No ownership transfer here. Prevent self-escalation, including indirect changes through a role held by the actor. Block uncertain delegations pending M2 policy on custom actors, grant ceilings and last-administrator protection. Server enforcement is mandatory.

Revision is a nonnegative safe integer. Diff a complete authorized snapshot against the draft. Submit deliberate changes sequentially using each returned revision. Each changed operation increments once. Already-applied additions or absent removals can retain revision, but even no-ops require the current revision. Never assume a multi-request diff is atomic. On partial success or conflict, stop, preserve the draft within the current identity and tenant, explain what changed, fetch authorized state, compare and require explicit review before retry. Never silently overwrite or replay destructive writes. Clear drafts on logout or workspace change.

## Invitation proposal

Request example `{"email":"alex@example.com","roleKey":"member","message":"Welcome to our workspace"}`. Proposed response fields are id, email, roleKey, status, deliveryStatus, createdAt, expiresAt, acceptedAt and revokedAt. Pending can become accepted, expired or revoked. Expiry, allowed roles, message support, delivery, acceptance and DTO remain undecided. The demo invited marker is not a Membership status. Keep the existing local dialog and never imply mail delivery or activate public registration, recovery or acceptance.

## Error handling pending M1 envelope

| Status and internal codes | Intended UI |
|---|---|
| 400 INVALID_RBAC_INPUT | Retain draft and focus the first invalid field. |
| 401 AUTHENTICATION_REQUIRED | Reuse coordinated session handling. Never loop or automatically replay destructive writes. |
| 403 PERMISSION_DENIED, TENANT_CONTEXT_REQUIRED, TENANT_SCOPE_VIOLATION, ROLE_PROTECTED | Deny the action, clear untrusted access and show safe context or protected-role feedback. |
| 404 ROLE_NOT_FOUND, MEMBERSHIP_NOT_FOUND, PERMISSION_NOT_FOUND | Invalidate stale selection and refresh authorized lists. |
| 409 ROLE_IN_USE | Explain assignment references, including suspended members. Require reassignment before another delete attempt. |
| 409 ROLE_REVISION_CONFLICT, MEMBERSHIP_ROLE_CONFLICT | Preserve intent and reload the latest revision or role for review. |
| 409 DUPLICATE_RECORD | Explain the occupied key or duplicate input. Never invent an alternative key. |
| 500 AUTHORIZATION_SERVICE_ERROR | Fail closed on missing, malformed or failed evaluation. |
| 503 DATABASE_OPERATION_FAILED | Show temporary unavailability and offer a read retry. Check state before resubmitting. |

Reconcile codes with M1 before parsing them as public errors. Reuse apiError.js for normalization, StateFeedback for denial and recovery, ConfirmDialog for destructive intent and ToastProvider for confirmed outcomes. Hide driver messages and tenant internals. Never convert a failed live write into mock success.

## Week 4 proposals only

M4 proposed UsageRecord, BillingRecord, a subscription summary, daily usage and billing history. Use integer amountMinor with ISO currency code, UTC ISO timestamps and date strings for daily aggregates if approved. Resolve metric IDs, corrections, period boundaries, pricing, currency-specific minor units, subscription statuses, Stripe sync status, invoice pagination and public Stripe fields before integration. No billing API, new dashboard, package or Stripe implementation today.
