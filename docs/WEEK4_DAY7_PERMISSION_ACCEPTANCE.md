# Combined Week 3 + Week 4 Sprint — Day 7 Permission Acceptance Matrix

Date: 2027-01-01  
**Frontend Presentation Enforcement:** **PASS (Demo + Unit + 3-Engine Playwright)**  
**Live Authoritative Server Enforcement (`U35`):** **BLOCKED**

## 1. Three-Role Frontend Acceptance Matrix (Verified in Chromium `160.0.8195.19`, Firefox `162.0`, WebKit `27.2` × Acme & Globex)
| Role | Demo Permissions (`mockDb.js`) | Visible Sidebar Links | Direct `/billing` Navigation | Overflow (`320`–`1440px`) |
|---|---|---|---|---|
| **Admin** | All 9 catalogue keys (`users.*`, `roles.*`, `branding.update`, `billing.read`) | Dashboard, Users, Roles, Branding, Billing | Allowed (demo fixture; mutations gated `LIVE_BILLING_ENABLED=false`) | `0px` |
| **Manager** | `users.*`, `roles.read`, `roles.assign`, `branding.update` | Dashboard, Users, Roles, Branding | **Denied** (`alert` naming `billing.read`) | `0px` |
| **Viewer** | `users.read`, `roles.read` | Dashboard, Users, Roles | **Denied** (`alert` naming `billing.read`) | `0px` |
| **Billing Manager (custom, unit-tested)** | `users.read`, `billing.read` | Dashboard, Users, Billing | Allowed (read-only) | Unit verified |

Total cross-browser role verification runs executed in Day 7: **18/18 PASS** (`scripts/check-day6-readiness.mjs`, exit `0`).

## 2. Six-Layer Authorization Coverage Audit
1. **Navigation visibility:** `Sidebar.jsx` (desktop expanded/collapsed, mobile drawer), `Topbar.jsx` (`QuickJump`), `DashboardPage.jsx` quick actions & `StatsCards` links. Sliding active indicator updates on `visibleNavKey`.
2. **Direct route protection:** `ProtectedRoute.jsx` checks canonical `routePermissions` (`users.read`, `roles.read`, `branding.update`, `billing.read`). Live mode (`demo = false`) **fails closed** even for Admin.
3. **Mutation action visibility:** `UsersPage.jsx` (`users.invite`, `users.update`, `users.remove`, `roles.assign`), `BrandingSettingsPage.jsx` (`branding.update`), `BillingPage.jsx` (`billing.update` separate from `LIVE_BILLING_ENABLED = false`).
4. **Handler-level permission revalidation:** `UsersPage.jsx` rechecks `!canAssign` in `confirmRoleChange` and `!canUpdate` in `toggleMembership`; `Topbar.jsx` rechecks `command.permission && !can(command.permission)` in `QuickJump` `onSelect`.
5. **Mid-session / open-dialog / active-tour revocation:** `AssistContext.jsx` stops/filters unauthorized guided-tour steps immediately when `can` or `user` changes; `QuickJump` blocks execution if permission is revoked while open.
6. **Protected dashboard resource fetching:** `DemoDashboard` fetches usage/subscription only when `canReadBilling === true`, scoped to `[slug, userKey, mode, sessionGeneration, canReadBilling]`. Live `AccountOverview` makes zero protected billing/stats requests.

## 3. Auth Security & Storage Verification
- Verified via `check-auth-contract.mjs`, `check-cookie-session.mjs`, `check-phase4-verification.mjs`, and `check-live-boundary.mjs` (all exit `0`):
  - Zero credentials in `localStorage`, `sessionStorage`, `BroadcastChannel`, logs, URL params, or screenshots.
  - Cross-tab refresh coordination, tab-close safety, logout propagation, and no-Web-Locks fallback all PASS.
  - Session-generation isolation prevents post-logout same-account stale billing responses (unit-tested in `tests/day5Usage.test.jsx`).
  - Failed live requests never fall back to demo/mock data.

## 4. Remaining Server-Side Verification Blockers (`U35`)
- Reconcile M1 `role` vs M2/M4 `roleKey` and `expectedRevision` string vs number.
- Expose permission IDs or switch `POST /roles/:roleId/permissions` to canonical keys.
- Add or formally reject HTTP permission-removal route.
- Approve and mount authoritative current-user granular permission source.
- Execute live HTTP allow/deny matrix (Admin, Manager, Viewer, Owner, cross-tenant IDs, stale revisions, concurrent updates, revocation) on an isolated disposable deployment.
