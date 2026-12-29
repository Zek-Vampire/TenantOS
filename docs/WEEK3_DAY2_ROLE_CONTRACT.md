# Day 2 · Role management contract

See the [pinned team sources](WEEK3_DAY2_FRONTEND_PLAN.md) and [exact permission matrix](WEEK3_DAY1_PERMISSION_MATRIX.md). The [Day 1 matrix](WEEK3_DAY1_CONTRACT_MATRIX.md) describes the previous demo. This document supersedes its description of combined writes.

## IMPLEMENTED AND VERIFIED · Presentation boundary

The shared [rolePolicy.js](../frontend/src/features/roles/rolePolicy.js) is the only executable seed reference. Day 1 tests import it. The 20 keys cover Users, Roles, Projects, Branding, Billing, Audit Logs and Tenant Settings. Owner and Admin have 20 explicit design grants, Manager six, Viewer four and provisional Member zero. Those arrays never authorize a request. Existing Member authentication and session semantics are unchanged. Projects appear as catalogue data only.

AuthContext.can still denies granular live permissions. RolesPage stays behind roles.read. The custom_roles feature switch can further restrict demo writes. There is no new route, profile field, API registration, fallback from a failed live mutation, or live permission lookup.

| Operation | Presentation rule |
|---|---|
| List and inspect | roles.read. Readers can inspect locked fields and checked grants. |
| Create | roles.create. Choose a permanent key and independent display name. |
| Change metadata | roles.update for an active custom role with valid revision. |
| Delegate | Requires update eligibility and explicit demo management eligibility. Ordinary update and possession of a grant cannot confer delegation. Live delegation is blocked. |
| Delete | roles.delete independently of update. ConfirmDialog starts on Cancel. Active and suspended references prevent deletion. |
| Assign | roles.assign on the member screen, independent of role edits. Self, owner and inactive targets excluded. |

For the existing demo only, roles.manage preserves legacy creation, editing, delegation and deletion. It never supplies role assignment or read access. The original mock accounts retain their existing grants and IDs. In particular, the legacy demo Manager and Admin differ from the target seeds. No automatic migration of demo grants. The extra roles.manage checkbox is labelled demo-only and disabled. Group selection handles indeterminate state and selects eligible keys only. Demo assignment is a local simulation, not a security boundary.

## DEMO COMPLETE · Local command semantics

The v2 demo database retains tenant-local user and role links. Missing keys derive from stable built-in IDs or a legacy custom record ID, never an editable display name. Old records receive active state and revision zero in memory. The next explicit save persists the upgrade. Local member counts are computed from the tenant fixture. Timestamps are not manufactured.

- Custom keys must match `^[a-z][a-z0-9_-]{0,63}$` literally. Never trim, change case or rewrite them. Reject the five system keys. M2 also rejects a trimmed display name matching a system key after NFKC normalization and lowercasing. Key mutation and ordinary system-role mutations are rejected in the mock handler as well as the UI.
- Existing demo POST /roles accepts key, name and description and creates an empty role. The user then chooses permissions. No assignment is implicit.
- The existing demo PUT /roles/:id carries local commands only. Metadata, one additive batch of permissionIds and each explicit permissionId removal are separate steps. Permission IDs here are synthetic tenant-scoped values. Reject empty batches, duplicate IDs, unknown keys, foreign IDs and the legacy management key. No new endpoint was invented.
- A changed command advances the nonnegative safe integer revision exactly once. Duplicate additions and absent removals retain revision only after checking expectedRevision. Deletion checks the same precondition, removes the role from demo listings and retains the retired key. This simulates logical deletion without storing a MongoDB tombstone.
- applyRoleDraft sequences only actual differences. Every planned change must confirm the same role ID and the next revision. A failed step stops the sequence and retains confirmed outcomes. After partial success reload the latest record and rebase only the explicit edits. There is no whole-batch success, automatic destructive retry or rollback claim.
- ROLE_REVISION_CONFLICT keeps the draft and offers Load latest role. The user compares saved details and grants with the rebased draft, acknowledges the review and submits again. Unedited fields follow the latest record. A successful subsequent reload supersedes the temporary conflict snapshot.
- ROLE_IN_USE retains the editor and explains reassignment. ROLE_PROTECTED and PERMISSION_DENIED reject the write. INVALID_RBAC_INPUT, DUPLICATE_RECORD, ROLE_NOT_FOUND and DATABASE_OPERATION_FAILED use safe messages rather than raw driver text. FieldFeedback, existing StateFeedback, PageBoundary, ConfirmDialog, ToastProvider and ApiError remain in use.

## PROPOSED CONTRACT · No HTTP approval

M4 §16 keeps Role, Permission and RolePermission separate. M2 projects _id, key, name, description, isSystem, isActive, revision and deletedAt. Public id, embedded permission keys, optional timestamps, permission labels and member count projections require M1 agreement. Do not infer a missing grant list is empty. Only a complete authorized snapshot can drive a diff. Proposed service inputs follow.

| Method | Business inputs |
|---|---|
| create | key, name, optional description |
| update | roleId, name, optional description, expectedRevision |
| delete | roleId, expectedRevision |
| assignPermissions | roleId, permissionIds, expectedRevision |
| removePermission | roleId, permissionId, expectedRevision |
| assignRole | userId, roleKey, expectedRole |

A membership has one string Role.key. Resolve the target from the authorized local option by ID. For demo user usr-3 moving from role-viewer to role-manager, the proposed assignment projection is {"userId":"usr-3","roleKey":"manager","expectedRole":"viewer"}. The retained demo PATCH uses the existing user ID path and roleId plus the original key as expectedRole. An explicit MEMBERSHIP_ROLE_CONFLICT reloads the list and requires a new choice. Legacy roleId-only edits of invited demo rows remain compatible with existing fixtures. Invited is not a confirmed live membership status. The UI does not turn invitations into a new membership API.

## BLOCKED and NOT TESTED

M1 must confirm methods, paths, public DTOs and errors, authenticated tenant binding, current-user grants, negative HTTP cases and runtime provider integration. M2 must confirm repository composition, delegation limits, last-admin rules, Member compatibility and invitation eligibility. M4 must supply tenant-local associations, seeding, unique keys and atomic revision/reference checks including concurrent assignment and deletion. Browser storage does not guarantee atomicity. Two-tab stale reads can demonstrate conflicts but cannot prove database isolation.

No real RBAC calls, database transactions, new auth operations, billing changes or Day 3 assignment integration were tested or enabled. All Phase 6 release gates remain in place.
