# Week 3 + Week 4 sprint · M3 Day 1 frontend plan

**Decision** — reuse the shipped structures and the uncommitted Phase 5/6 work. Keep Day 1 isolated to the contract review, documentation and regression tests. [Permission matrix](WEEK3_DAY1_PERMISSION_MATRIX.md) · [Contract matrix](WEEK3_DAY1_CONTRACT_MATRIX.md) · [Day-end report](WEEK3_DAY1_MEMBER3_REPORT.md)

## Repository evidence

Read-only git ls-remote confirmed the following heads on Zek-Vampire/TenantOS. Local teammate tracking refs were older. Inspected teammate files through GitHub at the pinned SHAs without updating local refs or combining branches.

| Owner | SHA | Evidence |
|---|---|---|
| M3 Nitesh | a4b8c189121dd937f1ce1fcd72df292a8e3173bf | Local working tree, frontend/AGENTS.md, FRONTEND_PHASE6_REPORT, FRONTEND_PHASE6_API_MATRIX, FRONTEND_PHASE6_TEAM_HANDOFF, FRONTEND_PHASE5_REPORT and FRONTEND_INTEGRATION |
| M1 Godson | b871f0c08a78924d7d754b7cd48b3d1cd76a3c6d | backend/src/middleware/permission.middleware.js, routes/index.js, auth.routes.js, tenant.routes.js, docs/API_CONTRACT.md and AUTH_CONTRACT.md |
| M2 Siddharth | e5820ee9e2e563a279841b1f5788e6d07d2ef798 | backend/src/modules/rbac policy.js, permission.service.js, role.service.js and records.js, docs/RBAC_SERVICE_CONTRACT.md, RBAC_CROSS_BRANCH_HANDOFFS.md and RBAC_PERMISSION_DECISIONS.md |
| M4 Rojin | 3baf52cc06a9c18243c6c34151fa9970dc6cf053 | database/RBAC_DATABASE_DESIGN.md §16 supersedes embedded permission arrays |

Baseline on Nitesh was 367 passing tests in 33 files and a successful production build. Both baseline and final builds emitted CSS minification warnings at generated line 8605. The frontend currently has no approved granular live source. M1 routes mount health, tenant and authentication. API_CONTRACT §4.2's older statement about requireRole being unmounted conflicts with the actual frontend-origin PATCH owner/admin guard. That exact-role rule authorizes no frontend RBAC features. M2's Week 3 service contract supersedes older provisional definitions. The existence of middleware, service methods and proposed records on different heads does not imply runtime integration.

## Four required structures reviewed

All paths below are relative to frontend/src.

| Deliverable | Current implementation | Gap and proposed adaptation |
|---|---|---|
| Role management dashboard | features/roles/pages/RolesPage.jsx loads roles and catalogue concurrently, maintains selection, creation and deletion, checks mock mode and custom_roles | Keep list and editor. Separate read, create, update, grant and delete controls. Avoid failing authorized role reads solely because the grant catalogue is unavailable. |
| Roles and Permissions | RoleEditor.jsx shows permission deltas, PermissionSelector.jsx groups checkboxes and supports indeterminate selection. roles.service.js sends name, description and permission keys together. permissions.service.js returns grouped items. | Demo protects system names and deletion but permits description and grant edits. Target must lock all system definitions. Add immutable key, active state, revision and explicit associations after agreement. Separate empty creation from grants. |
| User management table | features/users/pages/UsersPage.jsx and services/users.service.js retain search, status and role filters, sorting, pagination, saved views, member details, selection, bulk demo actions and invite dialog | Current user.id, roleId, email self-checks and invited marker differ from proposed membership. Adapt identity fields and use stable userId for selection and self checks. Keep bulk tools demo-only. |
| Role assignment | UsersPage inline select uses role.id for values, role.name for labels and PATCH with roleId. InviteUserDialog defaults to demo role-viewer when available. | Resolve by authorized local key, use expectedRole and filter eligible targets. Do not reuse invitation defaults for Member or expose owner transfer. Resolve how invite/assign actors discover eligible roles without roles.read. |

## Permission source and visibility review

- utils/authorization.js, hooks/usePermission.js and contexts/AuthContext.jsx already provide a single can check. hasPermission permits nullish requirements and otherwise requires explicit demo mode and an exact entry in user.permissions. TenantContext.jsx suppresses old workspace state during switches. Mock handlers resolve demo roles from the tenant database. No new source abstraction is needed today.
- app/router.jsx supplies a denying empty key for unknown guarded routes. ProtectedRoute.jsx waits for authentication and distinguishes pending permissions. Sidebar.jsx and Topbar.jsx use routePermissions. Topbar filters commands, gates user actions and rechecks the permission at execution. QuickJump.jsx presents results. Explicitly classify every new navigation item because an unmapped key can be nullish.
- DashboardPage.jsx gates shortcuts by users.read, roles.manage, branding.update and billing.read. The invite prompt uses users.read for navigation even if the invite action is denied. The role shortcut omits read-only reviewers. Future presentation should distinguish review from administration and label read-only links accordingly.
- BrandingSettingsPage.jsx combines branding and flag editing. Billing reads and derived reporting do not imply usage or billing-write approval. NotificationCentre.jsx checks action permissions. Keep source data filtered before generating notices. tour.js checks permission and visible targets. helpTopics.js allows a missing can callback, so future protected topics must receive a real checker and deny missing access. Local guidance cannot authorize operations.
- services/endpoints.js marks the nine relevant operations demo-only. apiClient.js exposes confirmed-only featureApi. Keep pending operations out of live transport and never fall back from failed writes. No role label maps to live permissions.

## Day 2 preparation only

Use test fixtures for proposed public projections, key validation, immutable system controls, read/write separation, inactive roles, grant differences and stale revision recovery. Review assignment eligibility, missing identity fields and denial states with M1/M2. Preserve all current demo workflows. Do not connect a route on the strength of an internal service signature.

## Day 3 prerequisites

M1 must expose the runtime provider, protected REST routes, current-user permissions, final DTO/error envelopes and HTTP security tests. M2 must integrate the M4 provider, confirm Member compatibility, invitation authority, delegation and final business rules. M4 must supply tenant-local Role, Permission and RolePermission models and repositories, idempotent seeds, revision transactions, assignment predicates and deletion/reference race protection.

Only after approval, bind a snapshot to verified tenant, authenticated user ID and session generation. Start denied. Abort old reads and reject stale completions after account changes, logout or tenant switch. Clear privileges on invalid, unavailable or denied data. Revalidate after role changes and discard superseded reads. Deduplicate concurrent reads, bound retries, prevent recursive refresh and never replay destructive actions. Enforce authorization again on the server.

Carry forward every [Phase 6 handoff gate](FRONTEND_PHASE6_TEAM_HANDOFF.md), including tenant-aware preflight and exact Origin, CSRF, logout-all query and session handoff, frontend-origin query validation and stale tests, runtime/registry fixtures, provisioning and index conflicts, suspension races, session retention, password-reset invalidation and database verification. Live authentication history remains prior evidence. No new live security certification today. Week 4 preparation is limited to the [billing decisions](WEEK3_DAY1_CONTRACT_MATRIX.md#week-4-proposals-only).
