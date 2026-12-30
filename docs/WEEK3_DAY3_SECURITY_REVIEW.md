# Combined Week 3 + Week 4 Sprint — Day 3 Security Review

Date: 2026-12-30  
Branch: `Nitesh`

## 1. Verified Frontend Security Boundaries
- **No client-derived live authority:** `AuthContext.can` delegates to `hasPermission(user, permission, mockMode)`. In live mode (`mockMode === false`), granular permissions return `false` even if `user.role === 'owner'`, `user.permissions` contains keys, or `localStorage` holds seeded mock roles (`tests/day3Rbac.test.jsx` verified).
- **No mock fallback on live failure:** `gatedLiveRbacAdapter` throws `RBAC_CONTRACT_PENDING` (status `501`, `source: 'live'`) while `LIVE_RBAC_ENABLED === false`. `endpoints.js` keeps all RBAC, invitation, and feature-flag routes at `live: false`.
- **Tenant isolation & stale-response fencing:**
  - `UsersPage.jsx` tracks `slugRef` and `actorRef`; responses arriving after tenant switching or user changes are discarded and pending confirmation dialogs clear automatically.
  - `InviteUserDialog.jsx` tracks `slugRef` and clears stale role selections removed from `roles`.
  - `BrandingSettingsPage.jsx` tracks `flagSeqRef` and `slugRef` so delayed feature-flag responses cannot mutate or toast another tenant.
  - `mockHandlers.js` scopes every user/role lookup strictly to the requested tenant DB.
- **Role assignment safeguards (presentation only; server remains authoritative):**
  - Explicit confirmation dialog (`ConfirmDialog`) required before submitting role changes; Cancel leaves role untouched.
  - Owner assignment and ordinary owner demotion blocked (`ROLE_PROTECTED`).
  - Self-assignment/self-demotion blocked in UI and action handlers.
  - Suspended/inactive memberships blocked (`MEMBERSHIP_INACTIVE`).
  - Inactive/deleted roles excluded from dropdowns and rejected by handlers (`ROLE_NOT_FOUND`).
  - Conflicts (`MEMBERSHIP_ROLE_CONFLICT`, `MEMBERSHIP_REVISION_CONFLICT`, `ROLE_NOT_FOUND`, `MEMBERSHIP_NOT_FOUND`, `MEMBERSHIP_INACTIVE`) halt mutation, reload memberships and roles, never silently retry, and hide raw driver details.
- **Invitations & feature flags:**
  - Demo invitations explicitly state no email is sent and no confirmed live membership is created.
  - Feature flags explicitly state demo-only browser state and cannot confer permissions.
- **Cross-tab session security:** Existing `AuthContext.jsx` `BroadcastChannel` logout propagation, token generation fencing, and cookie rotation logic remain untouched and verified (`check-auth-contract.mjs`, `check-cookie-session.mjs`, `check-live-boundary.mjs`).

## 2. Backend Defects & Policy Risks Observed (Read-Only Audit)
1. **TDZ Bug — Godson `role.service.js` (`findRolePermissions`):** `const permissions = [...permissionMap.values()].filter(Boolean);` shadows the module-level `permissions` helper, throwing a `ReferenceError` at runtime whenever a role has ≥ 1 permission.
2. **Param Validator Bug — Godson `tenant.routes.js` (`roleIdParamSchema`):** Pattern `/^[a-z][a-z0-9_-]{0,63}$/` rejects MongoDB ObjectIds starting with digits (`0–9`).
3. **Seniority Edge Case — Godson `role.service.js` (`assignRole`):** `if (actorSeniority < targetSeniority)` allows peer-level role assignment (e.g., `admin` assigning `admin` or `manager` assigning `manager`). Confirm intended policy with Siddharth.
4. **Permission Gate Alignment — Godson `tenant.routes.js`:**
   - `PATCH /memberships/:userId` checks `users.update` instead of `roles.assign`.
   - `POST /roles/:roleId/permissions` checks `roles.assign` instead of `roles.update` / delegation policy.
5. **Catalogue ID Gap:** `GET /api/v1/tenant/permissions` returns `{ key, resource, action }` without permission IDs, while `POST /roles/:roleId/permissions` expects `permissionIds`.
6. **Missing HTTP Permission Removal Route:** No `DELETE` route exists for removing individual role permissions.
7. **Owner Demotion Discrepancy:** Verify Godson's test fixtures match canonical owner-protection rules (`ROLE_PROTECTED` on owner assignment and ordinary demotion).
