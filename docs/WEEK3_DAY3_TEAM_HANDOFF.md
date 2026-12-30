# Combined Week 3 + Week 4 Sprint — Day 3 Team Handoff & Blockers

Date: 2026-12-30  
Prepared by: Member 3 — Nitesh (`Nitesh` @ `e323b5510464f844e0405564161b816bdc8b68b7`)

## Action Items by Owner

### Godson (Backend / HTTP Contracts — `origin/Godson` @ `2a40498`)
1. **Reconcile membership HTTP contract (`PATCH /api/v1/tenant/memberships/:userId`):** Agree with Siddharth and Rojin on whether `expectedRevision` is required, use integer vs string consistently, and align permission check (`roles.assign` vs `users.update`).
2. **Fix `findRolePermissions` shadowing bug** in `backend/src/modules/rbac/role.service.js` (local `const permissions` shadows imported `permissions` helper).
3. **Fix `roleIdParamSchema`** in `backend/src/routes/tenant.routes.js` so digit-leading MongoDB ObjectIds pass validation.
4. **Expose permission IDs** in `GET /api/v1/tenant/permissions` so clients can submit `permissionIds` safely without guessing or synthesizing IDs.
5. **Add or confirm HTTP permission-removal route** (`DELETE /api/v1/tenant/roles/:roleId/permissions/:permissionId` or agreed equivalent).
6. **Confirm current-user granular permission endpoint** for authoritative live frontend gating.
7. **Align owner-demotion fixtures** with canonical `ROLE_PROTECTED` rules and run integrated negative authorization tests.

### Siddharth (Domain Policy & RBAC Service — `origin/Siddharth` @ `f9ca6e6`)
1. **Reconcile `assignRole` preconditions** with Godson and Rojin: `expectedRole` only vs `expectedRole + expectedRevision`, and whether `actingUserId` is mandatory.
2. **Clarify delegation & seniority ceiling:** Confirm whether `actorSeniority <= targetSeniority` (strictly lower targets only) or `<` (peer assignment permitted) applies, and document custom-role assignment authority.
3. **Confirm custom-role eligibility & owner/last-admin protection rules** for both membership assignment and future invitations.

### Rojin (Database & Transactions — `origin/Rojin` @ `7bfb3b4`)
1. **Decide on atomic membership `revision` field:** Either adopt `expectedRevision` atomically in `membership.repository.js` `updateRole` (matching Godson) or standardize on `expectedRole` precondition across all layers.
2. **Confirm transactional fencing** for concurrent role assignment vs role deletion and tenant-local role reference validation.

### Nitesh (Frontend — Member 3)
1. **Completed:** Strict DTO normalizers (`rbacContract.js`), gated live adapter (`LIVE_RBAC_ENABLED = false`), role-assignment confirmation dialog, full 10-code conflict handling with reload & no silent retry, enhanced `InviteUserDialog`, hardened `FeatureFlagsPanel` / `BrandingSettingsPage`, Day 3 regression tests, and visual evidence.
2. **Blocked until teammate convergence:** Activating live RBAC routes in `endpoints.js`, fetching authoritative live current-user permissions, live invitations, live permission removal, and integrated end-to-end backend RBAC tests.
