# Combined Week 3 + Week 4 Sprint — Day 6 Permission Matrix & Audit

Date: 2026-12-31  
Rule: **Live permission evaluation (`hasPermission(..., demo = false)`) fails closed** until an authoritative live permission endpoint is approved. Presentation safeguards never replace server authorization.

## 1. Canonical Route Permissions (`src/utils/authorization.js`)
| Route | Required Permission | Enforcement |
|---|---|---|
| `/dashboard` | Authenticated user | ProtectedRoute (no feature perm); billing widgets/calls gated by `billing.read` |
| `/users` | `users.read` | ProtectedRoute, Sidebar, QuickJump, Dashboard quick actions |
| `/roles` | `roles.read` | ProtectedRoute, Sidebar, QuickJump (`DashboardPage` quick action uses stricter `roles.manage`) |
| `/settings` | `branding.update` | ProtectedRoute, Sidebar, QuickJump, Dashboard quick actions |
| `/billing` | `billing.read` | ProtectedRoute, Sidebar, QuickJump, Dashboard quick actions, StatsCards link |

## 2. Demo Role Navigation Matrix (`src/services/mock/mockDb.js`)
| Role | Demo Permissions | Visible Sidebar Links |
|---|---|---|
| Admin | All 9 catalogue keys (`users.*`, `roles.*`, `branding.update`, `billing.read`) | Dashboard, Users, Roles, Branding, Billing |
| Manager | `users.*`, `roles.read`, `roles.assign`, `branding.update` | Dashboard, Users, Roles, Branding |
| Viewer | `users.read`, `roles.read` | Dashboard, Users, Roles |
| Billing Manager (custom) | `users.read`, `billing.read` | Dashboard, Users, Billing |

## 3. Navigation & Action Audit Findings (All 6 Coverage Areas)
1. **Navigation visibility:** `Sidebar.jsx` (expanded, collapsed, mobile drawer), `Topbar.jsx` (`QuickJump`), `DashboardPage.jsx` quick actions & `StatsCards` links all filter by canonical `routePermissions` / permissions. **Fixed (`Sidebar.jsx:49`):** sliding active indicator `useLayoutEffect` now depends on `visibleNavKey`.
2. **Direct route protection:** `ProtectedRoute` enforces `routePermissions` on `/users`, `/roles`, `/settings`, `/billing`; live mode fails closed even for Admin (`day6IntegrationReadiness.test.jsx`, `check-day6-readiness.mjs`).
3. **Mutation action visibility:** `UsersPage.jsx` (`users.invite`, `users.update`, `users.remove`, `roles.assign`), `BrandingSettingsPage.jsx` (`branding.update`), and `BillingPage.jsx` (`billing.update` separate from `LIVE_BILLING_ENABLED = false`).
4. **Handler-level permission revalidation:** `UsersPage.jsx:221` (`!canAssign` inside `confirmRoleChange`), `UsersPage.jsx:244` (`!canUpdate` inside `toggleMembership`), and `Topbar.jsx:183` (`command.permission && !can(command.permission)` in `QuickJump` `onSelect`).
5. **Permission revocation during open dialog / active tour:** `AssistContext.jsx` stops/filters unauthorized guided-tour steps immediately when `can` changes mid-tour; `QuickJump` revalidation blocks execution if permission is revoked while the command palette is open (covered in `tests/day6IntegrationReadiness.test.jsx`).
6. **Protected dashboard resource fetching:** `DemoDashboard` only calls `billingService.getUsageMetrics` and `billingService.getSubscription` when `canReadBilling` is true (`DashboardPage.jsx:151-156`), and scopes `useApiResource` to `[slug, userKey, mode, sessionGeneration, canReadBilling]`. Live `AccountOverview` does not fetch protected billing or stats endpoints.
