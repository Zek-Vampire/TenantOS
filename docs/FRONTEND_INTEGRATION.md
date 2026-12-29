## Current frontend verification · Nitesh

The role editor computes the permission delta from the current role and selection before submission. This review adds no authorization, token or persistence mechanism. It leaves permission enforcement to the existing protected flows and server. The launcher and sign-in copy distinguish the demo. Browser tests intercept contracts or use local mock hosts. Cookie rotation, reload, expiry, retry and logout were exercised with fixtures. No shared database harness ran. The unmodified local nginx template has an unexpected npm token on line 6. Validate a corrected deployment copy before deploying.

## Earlier project records

# TenantOS frontend integration through Phase 8C

Date: 2026-12-19
Owner: Nitesh (Member 3, React/Vite frontend)
Branch: `Nitesh`
See [Phase 8C](FRONTEND_INTEGRATION_PHASE_8C.md) for real local browser-to-MongoDB evidence, deployment constraints and the reusable runner. Earlier runtime-pending statements describe historical checks. See [Phase 8B](#17-phase-8b) for current authentication capabilities. Section 16 retains the configuration commands and historical 8A results. Earlier sections preserve historical check results. The 21 December handoff supersedes earlier authentication proposals.

## 1. Scope and evidence

- I checked the branch with `git branch --show-current` and got `Nitesh`.
- I checked the working tree with `git status --short` and it was clean.
- No staging, commit, push, reset, merge, rebase or cherry-pick was done.
- The only file added by this phase is `docs/FRONTEND_INTEGRATION.md`.
- Backend, database and other branches were not edited or checked out.
- No backend source is present next to `frontend/`. Live claims below come from
  the supplied cross-branch snapshot, not from running the backend.

### Cross-branch snapshot used (documents were absent)

- Godson owns Express, validation, HTTP contracts, middleware and enforcement.
  The router registers health, readiness and tenant routes.
- `GET /api/v1/tenant` on the tenant host returns HTTP 200
  `{"success":true,"data":{"slug":"acme","name":"Acme Technologies","status":"active"}}`
  with no `id`.
- `/tenant/context` is not proof of a tenant.
- Godson's auth HTTP endpoints are planned, not mounted.
- Siddharth owns credential checks, JWTs, sessions and revocation. His service
  and Express handoff describe a proposed HTTP mapping. The public service user
  is `{id,email,role}`. The five-field server principal is private.
- Refresh transport and CSRF are undecided.
- Rojin owns MongoDB identity, membership and session persistence. Persistence
  gaps were reported at his review date. Current evidence is required before
  claiming readiness.
- Nitesh owns React only.

### Documents checked

| Document | Result |
| --- | --- |
| `docs/API_CONTRACT.md` | Missing |
| `docs/AUTH_CONTRACT.md` | Missing |
| `docs/AUTH_EXPRESS_INTEGRATION.md` | Missing |
| `docs/AUTH_RBAC_SERVICE_CONTRACT.md` | Missing |
| `docs/AUTH_DATABASE_CONTRACT.md` | Missing |
| `docs/WEEK_1_FRONTEND_ROUTING.md` | Present. Conflicts with the snapshot: shows `id: "tenant-acme-001"` in the `GET /tenant` response and says the backend supplies `id`. |
| `docs/FRONTEND_DEMO_SCRIPT.md` | Present. Stale: says only `/health` and `/tenant/context` are live and that mocks are required. Conflicts with the Week 1 document and the snapshot. |
| `docs/ui-screenshots/README.md` | Present. Describes the offline screenshot gallery. |
| `README.md` (repo root) | Checked in an earlier session; not re-read this phase. |

## 2. Request trace (launcher → tenant → session → route → action)

1. **Launcher.** When the hostname gives no tenant slug, `router.jsx` renders
   `WorkspaceLauncherPage` for every path. The page lists `VITE_DEMO_TENANTS`
   (default `acme,globex`) as demo links. It makes no API call and says the links
   are not proof that a workspace exists.
2. **Tenant.** On a tenant host, `TenantContext` resolves the slug in the
   browser and calls `GET /tenant`. It requires `data.slug` and `data.name`. It
   accepts a missing `data.id` (`id: data.id` becomes `undefined`) and shows
   `—` on the dashboard. It rejects `data.status` only when it is present and
   not `active`. It does **not** check that `data.slug` equals the requested
   slug. Errors map to not-found (`TENANT_NOT_FOUND`), unavailable
   (`TENANT_INACTIVE` or any 403), invalid address, missing endpoint
   (`404 NOT_FOUND`) or service error. No workspace route renders before
   `status === 'ready'`.
3. **Session (Phase 3A).** Login and restoration require a verified tenant.
   Demo mode resolves the saved email against the workspace's mock accounts.
   Live auth remains disabled and a live reload starts anonymous. Logout
   clears local state immediately. The registered API failure handler ignores
   401 responses from other workspaces and superseded sessions.
4. **Route.** `/login` is public. All other tenant paths sit under
   `ProtectedRoute` → `AppShell`. `/dashboard` has no permission gate. `/users`,
   `/roles`, `/settings` and `/billing` need `users.read`, `roles.read`,
   `branding.update` and `billing.read`. Unknown paths inside the tenant show
   the in-app 404 page after sign-in. Unknown paths while signed out redirect to
   `/login`.
5. **Action.** Each page uses its feature service. Methods and payloads go
   through `apiClient`. It strips tenant identity fields, adds `X-Tenant-Slug`
   and `Authorization: Bearer <token>`, sets `credentials: 'include'`, and maps
   errors to `ApiError`. The client shows or hides controls with
   `usePermission`, which checks `user.permissions.includes(key)`. The server
   remains authoritative.

### Specific checks requested

| Check | Actual code | Result |
| --- | --- | --- |
| Optional `data.id` | `TenantContext.jsx` copies `data.id`; `DashboardPage.jsx` shows `tenant?.id \|\| '—'` | Safe when `id` is absent. Week 1 doc is wrong to promise `id`. |
| `status` check | `if (data.status && data.status !== 'active')` | Missing `status` is treated as active. Snapshot always sends `status`. Risk is low but should be tightened once the contract is fixed. |
| Returned slug check | Only `!data.slug` is checked | **Gap.** A response for another slug would be accepted. |
| `X-Tenant-Slug` | Sent on every request with a slug | Hint only. The dev Vite proxy rewrites `Host` from it; production relies on the `{tenant}` URL template. |
| Token/user storage | Tenant-scoped access tokens in memory and demo emails in `tenantos.demo.account.<slug>` | Startup removes legacy token, refresh and user keys. Live mode also removes demo references. |
| Mock re-login | With `VITE_USE_MOCKS=true`, a stored user is signed in again with `authService.login` and password `demo-password` | Works only against mock `/auth/login`. Never active in the live config. |
| Permissions arrays | `hasPermission` uses `user?.permissions?.includes(permission)` | Mocks provide arrays. The published live user `{id,email,role}` has none, so every gated route and control would be denied until the auth contract exposes permissions. |
| `/tenant/context` | Not called. Removed from `endpoints.js` | Correct. |
| `/health` | Defined in `endpoints.js`, no caller | Unused. |

## 3. Endpoint and service inventory

Classification:

- **Implemented HTTP:** in the snapshot's registered backend routes.
- **Approved but unverified:** agreed in principle, no mounted route or current evidence.
- **Proposed:** service or handoff code only.
- **Demo:** mock handler only, no backend contract.
- **Unavailable:** no code found.

All paths are relative to `VITE_API_BASE_URL` (for example
`http://{tenant}.tenantos.local:5000/api/v1`).

### 3.1 Tenant and health

| Source file / method | Method and path | Expected envelope | Actual source | Gaps | Owner | Acceptance test |
| --- | --- | --- | --- | --- | --- | --- |
| `TenantContext.jsx` `loadTenant` | `GET /tenant` | `{success:true,data:{slug,name,status,id?,branding?,featureFlags?,plan?}}` | Implemented HTTP | Returned slug not compared to the host slug. No live `branding`, `plan` or `featureFlags` in the response. | Godson (route), Nitesh (slug check) | On `acme.tenantos.local`, network shows one `GET /tenant` with `Host` = acme host and `200`; unknown slug shows `TENANT_NOT_FOUND`; suspended shows `TENANT_INACTIVE`. |
| `endpoints.health` | `GET /health` | `{success:true,data:{...}}` | Implemented HTTP, unused | No caller. No readiness check in the UI. | Godson | Confirm whether the frontend should call it. |
| none | `GET /tenant/context` | Legacy | Backend legacy only | Not called. Not proof. | Godson | Confirm eventual removal. |

### 3.2 Auth (`frontend/src/features/auth/services/auth.service.js`)

| Source file / method | Method and path | Expected envelope | Actual source | Gaps | Owner | Acceptance test |
| --- | --- | --- | --- | --- | --- | --- |
| `authService.login` via `AuthContext.login` | `POST /auth/login` | `{success:true,data:{accessToken\|token,refreshToken?,user:{id,email,name,role,roleId?,permissions:[]}}}` | Proposed | No mounted route. Response field names are guesses (`accessToken` or `token`). `user` must include display `name`, role text and `permissions[]`; public user has only `{id,email,role}`. No refresh or CSRF flow. | Godson (HTTP), Siddharth (tokens) | Sign in on `acme` host returns a token and a user with permissions; wrong password returns 401; token rejected on `globex` host returns 403. |
| `authService.me` via `AuthContext` mount | `GET /auth/me` | `{success:true,data:{user:{...same fields}}}` | Proposed | Same shape gap. A live session restore cannot render permissions from `{id,email,role}` alone. | Godson, Siddharth | Reload with a valid token shows the same user and permissions. A 401 clears token, refresh token and cached user and returns to `/login`. |
| `authService.logout` via `AuthContext.logout` | `POST /auth/logout` | Any success envelope | Proposed | Revocation and refresh-token invalidation are not defined. | Siddharth, Godson | Logout revokes the session on the server; the old token fails on the next request. |
| none | `POST /auth/refresh` | Undecided | Unavailable | No refresh token is stored. Transport (cookie or body) and CSRF are open. | Godson, Siddharth | Agree transport and CSRF; expired access token refreshes once, then a 401 signs the user out. |

### 3.3 Branding and feature flags (`frontend/src/features/branding/services/branding.service.js`)

| Source file / method | Method and path | Expected envelope | Actual source | Gaps | Owner | Acceptance test |
| --- | --- | --- | --- | --- | --- | --- |
| `brandingService.updateBranding` (`BrandingSettingsPage`) | `PATCH /tenant/branding` | Request `{displayName,primaryColor,secondaryColor,logoUrl}`; response `{success:true,data:{branding,tenant?}}` | Demo | No live route or contract. If live, `reloadTenant` calls `GET /tenant`, which currently returns no branding, so the saved values would not survive a reload. Validation rules in the UI match the mock, not a confirmed live validator. | Godson, Nitesh | As `branding.update`, save succeeds and survives reload; without the permission the server returns 403. |
| `brandingService.getFeatureFlags` | `GET /tenant/feature-flags` | `{success:true,data:{items:[{key,label,description,enabled}]}}` | Demo | No live route or contract. | Godson | Returns the same item shape; the UI renders switches. |
| `brandingService.toggleFeatureFlag` | `PATCH /tenant/feature-flags/:key` | Request `{enabled}`; response `{success:true,data:{item}}` | Demo | No live route or contract. | Godson | Toggle persists and appears after reload. |
| none | `GET` branding read | Undecided | Unavailable | There is no read route for branding. Live mode fills the settings form from defaults. | Godson, team | Agree whether `GET /tenant` includes `branding`/`plan`/`featureFlags` or a separate read route exists. |

### 3.4 Dashboard (inline `api.get` in `DashboardPage.jsx`)

| Source file / method | Method and path | Expected envelope | Actual source | Gaps | Owner | Acceptance test |
| --- | --- | --- | --- | --- | --- | --- |
| `DashboardPage` loader | `GET /dashboard/stats` | `{success:true,data:{totalUsers,activeUsers,pendingInvites,totalRoles,customRoles,enabledFlags,totalFlags}}` | Demo | No live route or contract. No permission gate on the route. | Godson | Authenticated user gets the counts for their tenant only. |
| `DashboardPage` loader | `GET /dashboard/activity` | `{success:true,data:{items:[{id,type,message,at}]}}` | Demo | No live route or contract. Errors are swallowed to an empty list. | Godson | Returns the item shape; unknown `type` falls back to a generic icon. |
| `DashboardPage` loader | `GET /billing/usage`, `GET /billing/subscription` | See billing | Demo | Only called with `billing.read`. Failures become `null` and hide the panels. | Godson | Same as billing. |

### 3.5 Users (`frontend/src/features/users/services/users.service.js`)

| Source file / method | Method and path | Expected envelope | Actual source | Gaps | Owner | Acceptance test |
| --- | --- | --- | --- | --- | --- | --- |
| `usersService.getUsers` | `GET /users?search=&status=` | `{success:true,data:{items:[{id,name,email,roleId,role,status,lastActiveAt}],total}}` | Demo | No live route or contract. | Godson | List for the host tenant only. |
| `usersService.inviteUser` | `POST /users/invitations` | Request `{email,roleId}`; response `{success:true,data:{user}}` | Demo | No live route. UI assumes `user.email` for the toast. | Godson | Conflict 409 returns a field error on `email`. |
| `usersService.updateUserRole` | `PATCH /users/:id` | Request `{roleId}`; response `{success:true,data:{user}}` | Demo | No live route. UI depends on `roles.assign`. | Godson | Role change appears after reload; server enforces `roles.assign`. |
| `usersService.removeUser` | `DELETE /users/:id` | `{success:true,data:{ok:true}}` | Demo | No live route. | Godson | Removal persists; server enforces `users.remove`. |

### 3.6 Roles and permissions

| Source file / method | Method and path | Expected envelope | Actual source | Gaps | Owner | Acceptance test |
| --- | --- | --- | --- | --- | --- | --- |
| `rolesService.getRoles` | `GET /roles` | `{success:true,data:{items:[{id,name,description,isSystem,permissions:[],memberCount}]}}` | Demo | No live route or contract. | Godson | Returns permissions as an array of known keys. |
| `rolesService.createRole` | `POST /roles` | Request `{name,description,permissions}`; response `{success:true,data:{role}}` | Demo | No live route. | Godson | New role appears with 0 members. |
| `rolesService.updateRole` | `PUT /roles/:id` | Request `{name,description,permissions}`; response `{success:true,data:{role}}` | Demo | No live route. | Godson | System role name change rejected; permissions saved. |
| `rolesService.deleteRole` | `DELETE /roles/:id` | `{success:true,data:{ok:true}}` | Demo | No live route. UI expects conflict for roles in use. | Godson | System role and in-use role return 403/409. |
| `permissionsService.getPermissions` | `GET /permissions` | `{success:true,data:{items:[...],groups:[{resource,label,permissions}]}}` | Demo | No live route. Permission keys are fixed in the mock. | Godson | Catalogue matches server-enforced keys and includes `branding.update` for settings access. |

### 3.7 Billing (`frontend/src/features/billing/services/billing.service.js`)

| Source file / method | Method and path | Expected envelope | Actual source | Gaps | Owner | Acceptance test |
| --- | --- | --- | --- | --- | --- | --- |
| `billingService.getSubscription` | `GET /billing/subscription` | `{success:true,data:{tier,planName,status,priceCents,currency,interval,seats,renewsOn,paymentMethod?:{brand,last4}}}` | Demo | No live route or contract. UI replaces `_` in status for display. | Godson | Returns the fields; `paymentMethod` may be null. |
| `billingService.getUsageMetrics` | `GET /billing/usage` | `{success:true,data:{periodStart,periodEnd,includedRequests,usedRequests,seatsUsed,seatsIncluded,daily:[{date,requests}],endpoints:[{method,path,requests}],syncStatus,lastSyncedAt}}` | Demo | No live route or contract. | Godson | Returns at least one daily point; charts render. |

### 3.8 Mock routes (`frontend/src/services/mock/mockHandlers.js`)

Mock handlers exist for every non-`/tenant` row above plus `GET /tenant`. The
mock `GET /tenant` returns active Acme and Globex, inactive `suspended` and
`TENANT_NOT_FOUND` for other slugs. Mock login accepts any password, picks the
role from the email prefix and creates a user record for an unknown email. Mock
data is stored in `localStorage` under `tenantos.mockdb.v2`.

`apiClient` rules:

- Live routes always try the server first.
- With `VITE_USE_MOCKS=true`, a pending route uses the mock first; a missing
  route (404 `NOT_FOUND` or 501) or transport failure falls back to the mock.
- Domain errors (`TENANT_NOT_FOUND`, `TENANT_INACTIVE`, any 403) never fall
  back to mocks.
- In live mode there is no mock fallback at all.

`frontend/.env` (live defaults): mocks false, base URL
`http://{tenant}.tenantos.local:5000/api/v1`. `frontend/.env.development`:
mocks true, base URL `/api/v1` through the Vite proxy. No secrets are stored in
these files; only `VITE_*` public build values.

## 4. Route inventory

| URL | Unauthenticated | Signed in |
| --- | --- | --- |
| Bare base domain, any path | Workspace launcher | Workspace launcher |
| `/login` on tenant host | Login shell | Redirect to `/dashboard` (or `from`) |
| `/` on tenant host | Redirect to `/login` | Redirect to `/dashboard` |
| `/dashboard` | Redirect to `/login` | Dashboard |
| `/users` | Redirect to `/login` | Users, needs `users.read` |
| `/roles` | Redirect to `/login` | Roles, needs `roles.read` |
| `/settings` | Redirect to `/login` | Branding & features, needs `branding.update` |
| `/billing` | Redirect to `/login` | Billing, needs `billing.read` |
| Unknown path on tenant host | Redirect to `/login` | In-app 404 page |
| Invalid, reserved or unknown tenant host | Tenant error page | Tenant error page |

Notes:

- `/settings` has no read-only view. A signed-in user without
  `branding.update` is denied the whole page.
- Client permission checks only control rendering. Backend authorization stays
  authoritative and is not verified by this audit.

## 5. Conflicting evidence for team agreement

1. `GET /tenant` shape: snapshot has no `id`; Week 1 doc shows `id`. The UI
   tolerates the absence. Owner: Godson, Nitesh.
2. Live backend routes: demo script says `/health` and `/tenant/context`; Week 1
   doc and snapshot say `/health` and `/tenant`. The UI follows the latter.
3. Auth user shape: snapshot public user is `{id,email,role}`; the UI needs
   `name`, role display text and `permissions[]`. Without an agreed HTTP shape,
   a live sign-in would lock users out of gated pages. Owners: Godson,
   Siddharth.
4. Refresh transport and CSRF remain undecided. Refresh is disabled.
   Owners: Godson, Siddharth.
5. Branding read: the settings page expects branding from `GET /tenant`, but
   the snapshot response has none and no read route is defined. Owner: Godson.
6. Persistence readiness: Rojin's handoff reports gaps at its review date.
   Owners: Rojin, team.

## 6. Prioritized gaps

### P0 — blocks live sign-in or safe multi-tenant behavior

1. **Auth HTTP contract missing.** No mounted login, me or logout routes and no
   agreed response shape. The UI cannot work live until login and me return a
   user with `name`, role display text and `permissions[]`, and a token field
   (`accessToken` or `token` must be fixed to one).
2. **Permission source.** The UI trusts `user.permissions` from the session
   response. The published public user lacks it. Agree whether `/auth/login`
   and `/auth/me` include the permission array, or whether the UI loads it
   through `/permissions` plus a user-permission route.
3. **Returned slug check.** `TenantContext` should reject a `GET /tenant`
   response whose `slug` differs from the host slug. Small frontend fix, after
   the contract is confirmed.
4. **Refresh, revocation and CSRF undecided.** Expired access tokens simply
   sign the user out; the stored refresh token is dead data. Define transport,
   CSRF and logout revocation before enabling live sessions.

### P1 — needed before live pages are trustworthy

5. **Branding and feature-flag live contract.** No live read route for branding
   and no route for flag reads or writes.
6. **No contracts for users, roles, permissions, dashboard stats/activity and
   billing.** All are mock-only. Freeze request and response shapes with Godson
   before removing mocks.
7. **Strict `status` check.** Treat a missing `status` on `GET /tenant` as an
   invalid response once the contract is frozen.
8. **Persistence evidence.** Ask Rojin for current evidence that identity,
   membership and session data persist before any readiness claim.

### P2 — hardening and cleanup

9. **Token storage.** Agree on refresh transport and CSRF protection before enabling persistent live sessions.
10. **Docs update.** Correct `WEEK_1_FRONTEND_ROUTING.md` (no `id`) and
    `FRONTEND_DEMO_SCRIPT.md` (live routes and mock defaults).
11. **Unused health endpoint.** Either use `GET /health` for a status check or
    remove it from `endpoints.js` once the team decides.
12. **Test gaps.** No tests for mock fallback rules, 401 clearing via the API
    client, tenant slug mismatch, role/name mapping from auth responses, or the
    Users/Roles pages.
13. **Demo-only behavior.** Mock login accepts any password and creates users.
    Keep it behind `VITE_USE_MOCKS=true` only; never enable in production.

## 7. Phase checklist

- [x] Verify branch `Nitesh` with read-only local inspection.
- [x] Confirm working tree state; preserve existing edits.
- [x] Audit the frontend tree: source, routes, providers, hooks, services,
      mocks, tests, config, env key names, scripts and gallery metadata.
- [x] Read existing local docs and record the five missing contract documents.
- [x] Trace launcher → tenant → session → route → action.
- [x] Inventory all routes and service methods with classification.
- [x] Run baseline tests and build from `frontend/` and record results.
- [x] Write this report under `docs/` with no application edits.
- [ ] Team agreement on P0 contract points (Godson, Siddharth, Rojin).
- [ ] Live verification against a running backend (not possible this phase).
- [ ] Apply agreed frontend fixes in a later phase.

## 8. Baseline results (run this phase, 2026-12-19)

Run from `frontend/`:

### `npm test`

- Exit code: 0
- Test files: 7 passed (7)
- Tests: 55 passed (55)
- Duration: 9.63s
- Files: `tests/hostname.test.js` (15), `tests/apiClient.test.js` (3),
  `tests/usePermission.test.jsx` (4), `tests/authSession.test.jsx` (5),
  `tests/billingGating.test.jsx` (3), `tests/brandingValidation.test.jsx` (5),
  `tests/tenantRouting.test.jsx` (20)
- Stderr: React Router v7 future-flag warnings only.
- Note: tests run with `VITE_USE_MOCKS=false` and mock `fetch`. They do not
  prove live backend behavior.

### `npm run build`

- Exit code: 0
- Vite 5.4.21, 83 modules transformed, built in 1.55s
- `dist/index.html` 1.45 kB (gzip 0.77 kB)
- `dist/assets/index-l2bx4aEg.css` 60.63 kB (gzip 10.88 kB)
- `dist/assets/roles.service-D2onYga_.js` 0.38 kB (gzip 0.22 kB)
- `dist/assets/BillingPage-CRKmqYhf.js` 7.06 kB (gzip 2.10 kB)
- `dist/assets/RolesPage-2-n3dcJY.js` 8.82 kB (gzip 2.88 kB)
- `dist/assets/UsersPage-xWo3GiPj.js` 9.63 kB (gzip 3.32 kB)
- `dist/assets/BrandingSettingsPage-DZd27IQb.js` 10.53 kB (gzip 3.06 kB)
- `dist/assets/index-C5otwm_4.js` 238.38 kB (gzip 75.13 kB)

### Not run this phase

- `npm run ui:screenshots` (no UI change; existing gallery from
  2026-12-18 remains).
- No live API, browser or end-to-end check was run.
- No lint script exists in `package.json`.

## 9. Open decisions to raise with owners

| # | Question | Owner |
| --- | --- | --- |
| 1 | Exact auth HTTP routes and response shapes for login, me, logout and refresh. Must include display name, role text and `permissions[]`. | Godson, Siddharth |
| 2 | Token field name: `accessToken` or `token`? | Siddharth, Godson |
| 3 | Refresh transport (HttpOnly cookie or response body) and CSRF strategy. | Godson, Siddharth |
| 4 | Should `GET /tenant` confirm that the returned slug matches the host slug? Can the frontend enforce equality? | Godson |
| 5 | Does `GET /tenant` carry `branding`, `plan` and `featureFlags`, or is there a separate read route? | Godson |
| 6 | Should permissions come from the auth response or a separate endpoint? | Godson, Siddharth |
| 7 | Which live routes exist today for users, roles, permissions, flags, dashboard and billing? | Godson |
| 8 | Should the frontend call `GET /health` or readiness? | Godson |
| 9 | Current persistence evidence for identity, membership and sessions. | Rojin |
| 10 | Is logout revocation required on 401 and on token expiry? | Siddharth |

## 10. File ledger

### Application and config files (read only, not changed)

- `frontend/package.json`, `vite.config.js`, `index.html`, `AGENTS.md`,
  `.env.example`, `.env` (key names and public flags only), `.env.development`
  (public flags only), `nginx.conf.example`, `vercel.json`,
  `public/_redirects`, `.gitignore`
- `frontend/src/main.jsx`, `src/app/{App,providers,router}.jsx`
- `frontend/src/components/{AppShell,BrandMark,Icon,NotFoundPage,ProtectedRoute,Sidebar,StateFeedback,ToastProvider,Topbar}.jsx`
- `frontend/src/contexts/{AuthContext,TenantContext,ThemeContext}.jsx`
- `frontend/src/hooks/{useApiResource,useApiSources,useDialogFocus,usePermission,useTenant}.js`
- `frontend/src/services/{apiClient,apiError,endpoints,tokenStore}.js`,
  `services/mock/{mockDb,mockHandlers}.js`
- `frontend/src/utils/{format,hostname}.js`
- `frontend/src/features/auth/{pages/TenantLoginPage.jsx,services/auth.service.js}`
- `frontend/src/features/workspaces/pages/WorkspaceLauncherPage.jsx`
- `frontend/src/features/dashboard/{pages/DashboardPage.jsx,components/StatsCards.jsx,components/UsageTrend.jsx}`
- `frontend/src/features/users/{pages/UsersPage.jsx,components/InviteUserDialog.jsx,services/users.service.js}`
- `frontend/src/features/roles/{pages/RolesPage.jsx,components/RoleEditor.jsx,services/roles.service.js}`
- `frontend/src/features/permissions/{components/PermissionSelector.jsx,services/permissions.service.js}`
- `frontend/src/features/branding/{pages/BrandingSettingsPage.jsx,components/FeatureFlagsPanel.jsx,services/branding.service.js}`
- `frontend/src/features/billing/{pages/BillingPage.jsx,components/UsageMetrics.jsx,services/billing.service.js}`
- `frontend/src/styles/variables.css`; `global.css` checked for imports, external
  URLs and section structure (only inline data-URI SVGs, no network assets)
- `frontend/scripts/{capture-ui-screenshots,watch-ui-screenshots,gallery-template}.mjs`
- `frontend/tests/*.test.{js,jsx}` (all 7 files)

### Docs and metadata (read)

- `docs/WEEK_1_FRONTEND_ROUTING.md`, `docs/FRONTEND_DEMO_SCRIPT.md`
- `docs/ui-screenshots/README.md`, `docs/ui-screenshots/manifest.json`
  (generated 2026-12-18T15:12:36Z, mock mode, tenants acme/globex, 45 images)

### Generated assets (inventoried, not hand-edited)

- `frontend/node_modules/`, `frontend/dist/`, `frontend/.vite/` (gitignored build
  and dependency output)
- `frontend/.freebuff/` (local tool metadata)
- `docs/ui-screenshots/desktop/*.png`, `docs/ui-screenshots/mobile/*.png`,
  `docs/ui-screenshots/index.html` and `manifest.json` (generated by
  `npm run ui:screenshots`, mock mode only)

### Changed by this phase

- `docs/FRONTEND_INTEGRATION.md` (new, this report). No other file was edited.

## 11. Status summary

### Completed

- Branch and tree verification.
- Full frontend audit and request trace.
- Endpoint, route and service inventory with classification.
- Baseline test and build runs.
- This report.

### Pending (needs team input or later phase)

- Auth HTTP contract and user/permission shape agreement.
- Refresh, CSRF and revocation decisions.
- Live contracts for branding, flags, users, roles, permissions, dashboard and
  billing.
- Returned-slug check and strict status check in a later frontend change.
- Doc corrections for the two stale frontend docs.
- Live verification against a running backend.

### Unverified

- Any live API behavior beyond the supplied snapshot. No backend ran in this
  environment.
- Persistence readiness from Rojin's handoff.
- Screenshot regeneration (not needed for this no-UI-change phase).
- Backend authorization and validation behavior.

## 12. Phase 2A — Tenant identity, isolation and routing

Date: 2026-12-19
Status: Implemented and verified locally. Not committed.

### Issues discovered

1. `TenantContext` read `id`, `branding`, `featureFlags` and `plan` from
   `GET /tenant`. The public contract returns only `slug`, `name` and `status`.
2. The returned `slug` was never compared with the hostname slug.
3. A missing `status` was treated as active.
4. `apiClient` unwrapped the response before tenant validation, so the
   envelope could not be checked.
5. In mock mode, a failed live `/tenant` call could fall back to a mock success.
6. `AuthProvider` restored a stored session before tenant verification.
7. No stale-response guard existed for tenant switching.
8. `DashboardPage` showed `tenant.id`, which the backend does not supply.
9. Error states did not cover all agreed backend tenant error codes.

### Changes implemented

- **Strict tenant response validation** (`src/utils/tenantIdentity.js`):
  requires HTTP 200, `{success:true,data:{...}}`, object data with exactly
  `slug`, `name` and `status`, a valid non-reserved canonical slug, exact slug
  match with the hostname slug, a non-empty name and explicit `status: 'active'`.
  `id` and other unexpected fields are rejected. Missing status is an invalid
  response, never active. A valid non-active status maps to `TENANT_INACTIVE`.
- **Raw response option** in `apiClient.js` so tenant validation sees the
  envelope. Unrelated endpoints keep the existing unwrap behavior.
- **Isolated demo verification**: with `VITE_USE_MOCKS=true`, `GET /tenant`
  uses the mock only (`mockOnly: true`) and never tries or falls back to live.
  Mock `GET /tenant` now returns exactly `{slug,name,status}`.
- **Identity separate from workspace configuration**: `tenant` holds only
  `{slug,name,status}`. `workspaceConfig` holds branding, feature flags and
  plan. Live mode uses safe defaults (`branding:null`, `featureFlags:{}`,
  `plan:null`, source `none`). Explicit demo mode loads Acme/Globex demo config
  from `mockDb` (`getDemoTenantConfig`, source `demo`). Branding, flags and
  plan UI still work in demo mode.
- **Tenant isolation and stale responses**: `TenantContext` uses a request
  sequence counter and active-slug ref, clears tenant state before loading a
  new slug, cancels stale success and failure handling, and resets the palette
  and document title when no verified tenant is present.
- **Auth ordering**: `AuthProvider` restores a stored session only after
  `tenantStatus === 'ready'`. No `/auth/me` call or user restore happens while
  the tenant is loading or in error.
- **Error states**: mapped `TENANT_REQUIRED`, `INVALID_HOSTNAME`,
  `UNSUPPORTED_DOMAIN`, `MISSING_HOSTNAME`, `RESERVED_SUBDOMAIN`,
  `TENANT_NOT_FOUND`, `TENANT_INACTIVE`, `TENANT_CONTAINER_UNAVAILABLE`,
  `TENANT_REPOSITORY_FAILURE`, `INVALID_TENANT_RESPONSE` and network failures
  to distinct titles. Retry shows only for transient failures (network/timeout,
  503 container/repository and 5xx). Unsupported non-local hostnames now show
  the unsupported-domain state instead of the launcher.
- **Hostname rules**: existing parser already matched the required rules
  (case, ports, trailing dot, one subdomain, reserved labels, dev fallbacks
  disabled in production builds); no behavior change was needed.
- **Tenant-specific API requests**: unchanged reuse of `getApiBaseUrl` with the
  validated slug and `{tenant}` template. The browser never sets `Host`; the
  Vite dev proxy sets the canonical host for local development. Live
  compatibility needs the backend to accept the configured tenant host or a
  trusted proxy that sets it.

### Files created

- `frontend/src/utils/tenantIdentity.js`
- `frontend/tests/tenantIdentity.test.js`
- `frontend/tests/tenantIsolation.test.jsx`

### Files modified

- `frontend/src/contexts/TenantContext.jsx`
- `frontend/src/contexts/AuthContext.jsx`
- `frontend/src/app/router.jsx`
- `frontend/src/services/apiClient.js`
- `frontend/src/services/mock/mockHandlers.js`
- `frontend/src/services/mock/mockDb.js`
- `frontend/src/components/Sidebar.jsx`
- `frontend/src/components/Topbar.jsx`
- `frontend/src/features/dashboard/pages/DashboardPage.jsx`
- `frontend/src/features/branding/pages/BrandingSettingsPage.jsx`
- `frontend/src/features/auth/pages/TenantLoginPage.jsx`
- `frontend/tests/authSession.test.jsx`
- `frontend/tests/apiClient.test.js`
- `frontend/tests/tenantRouting.test.jsx`
- `docs/WEEK_1_FRONTEND_ROUTING.md`
- `docs/FRONTEND_DEMO_SCRIPT.md`
- `docs/FRONTEND_INTEGRATION.md`

### Tenant contract alignment

`GET /api/v1/tenant` (public, Host-derived tenant) returns HTTP 200
`{success:true,data:{slug,name,status}}` with no `id`, `tenantId`,
`databaseName`, branding, feature flags or plan. The frontend now enforces
this exact shape. Error codes follow the supplied backend contract.

### Remaining backend dependencies

- Live auth HTTP routes and the user/permission response shape.
- Live contracts for branding reads/writes, feature flags, users, roles,
  permissions, dashboard, and billing. These stay demo-only.
- Backend/proxy configuration so the tenant host resolves correctly in local
  live mode (for example `tenantos.local` or a proxy that sets `Host`).
- Refresh, CSRF and revocation decisions.
- Persistence evidence from Rojin.

### Test results

Run from `frontend/` on 2026-12-19:

- `npm test`: exit 0, 9 files, 85 tests passed (was 7 files, 55 tests).
- New coverage: 11 tenant identity validation tests, 6 tenant isolation
  tests, 1 auth-ordering test, 1 raw-response client test, and 11 additional
  routing/error tests. Existing 55 tests still pass.

### Verification status

- `npm test`: exit 0, 9 files, 85 tests passed, 7.89s. stderr only has the
  React Router v7 future-flag warnings.
- `npm run build`: exit 0, Vite 5.4.21, 84 modules transformed, built in 1.48s.
  `index` JS 241.61 kB (gzip 76.03 kB), CSS 60.63 kB (gzip 10.88 kB).
- `npm run ui:screenshots`: exit 0, 45 images across 23 views in 48.5s, no
  failures, mock mode, manifest generated 2026-12-19T13:10:34.632Z.
- Inspected screenshots: desktop workspace launcher, Acme login, Globex login,
  Acme dashboard, dark dashboard, dark login, dark branding, Globex dashboard,
  mobile launcher, mobile login, mobile dashboard, mobile Globex branding. All
  show correct tenant branding, the visible demo notice, the workspace slug
  row, light/dark themes and responsive mobile layout. The offline gallery is
  `docs/ui-screenshots/index.html` with 45 PNGs.
- Live backend verification: not run (no backend running in this workspace).
  Local hostname resolution does not prove live backend compatibility; the
  backend or local proxy must accept or set the tenant `Host`.

### Outstanding decisions

- Auth routes, token field name, refresh/CSRF/revocation and permission source.
- Separate live read endpoint or contract for branding and feature flags.
- Whether `GET /tenant` may remain strict on unexpected fields for versioning.
- Live routes for all non-tenant endpoints.

## 13. Phase 2B — Centralized API client and integration reliability

Date: 2026-12-19
Status: Implemented and verified locally. Not committed.

### 13.1 API client findings (root causes)

1. **Unsafe mock fallback.** With `VITE_USE_MOCKS=true`, any transport failure
   (network error, timeout, fetch rejection) fell back to mock data. A dev proxy
   answering 500/502/503/504 also fell back for any route. A failed live login,
   authentication call, tenant check or mutation could therefore become a mock
   success.
2. **Unsafe URL construction.** `getApiBaseUrl` replaced `{tenant}` without
   validating the slug. No check rejected untrusted absolute origins,
   credentials, protocol-relative URLs or missing/duplicate `/api/v1` prefixes.
   `X-Tenant-Slug` was sent on every request even though the backend contract
   derives the tenant from Host and no live contract requires the header.
3. **No caller cancellation.** Requests only had an internal timeout; callers
   could not pass an `AbortSignal`. Timeout and manual cancellation were not
   distinguished. The timeout was cleared before reading the response body.
   `useApiResource` ignored cancellation and kept previous tenant data during a
   tenant/dependency change until the new request resolved.
4. **Leaked source tracking.** `apiSources` was a global map keyed by
   `METHOD path` only. It was not tenant-scoped and never cleared on tenant
   change, logout or unmount, so Acme records could appear in Globex.
5. **Authentication failures were too broad.** A 401 from failed login cleared
   the stored token and dispatched an unauthorized event. Any 401 cleared the
   session even if it came from an older tenant request. `AuthContext` ignored
   the event's tenant slug, and `/auth/me` restore cleared stored tokens for any
   error, including network errors and 403 Forbidden.
6. **Response parsing gaps.** Malformed JSON on a successful response was
   returned as raw text. An HTTP 200 body with `success: false` was treated as
   data. Error normalization lacked 422/5xx mappings, retry eligibility,
   cancellation state and source information. Raw HTML/stack error text could
   reach the UI. `unwrap` accepted `{ data, error }` without checking `error`.
7. **Endpoint registry gaps.** The registry only listed live-route regexes for
   `GET /health` and `GET /tenant`. It could not show per-method live/demo/pending
   availability. Dynamic ID segments in `users.detail` and `roles.detail` were
   not URL-encoded.
8. **Inline API use.** `DashboardPage` called `api.get` directly instead of a
   feature service.
9. **Sanitization and config clarity.** `sanitizePayload` missed several tenant
   and database metadata keys. `.env.example` did not clearly explain live,
   demo and screenshot preview modes or the production mock guard.

### 13.2 Architecture before and after

| Area | Before (Phase 2A) | After (Phase 2B) |
| --- | --- | --- |
| Client shape | One module-level `request` with fixed behavior | `createApiClient(options)` factory. Default `api` export and all public method signatures unchanged. Raw and `mockOnly` options preserved. |
| URL building | String replace of `{tenant}`, no validation | Validated slug (`isValidSlug`, reserved rejected), trusted origin check (base domain or localhost dev), no credentials/protocol-relative URLs, relative `/api/v1` allowed for the Vite proxy, duplicate `/api/v1` prefix rejected. |
| Request paths | Used as-is | Must start with one `/`, no scheme/whitespace/backslash/hash; dynamic IDs encoded with `encodeURIComponent`. |
| Headers | `Accept`, optional `Content-Type`, `X-Tenant-Slug`, `Authorization` | `Accept`, optional `Content-Type`, optional `Authorization`. `X-Tenant-Slug` removed; `Host` is never set by the browser. |
| Config | Env-only, no production guard | `resolveMockMode()` turns mocks off in a production build unless `VITE_ENABLE_DEMO_TOOLS=true` (screenshot/preview build). |
| Endpoints | `endpoints` object + `LIVE_ROUTES` regex list | `endpoints` preserved; `OPERATIONS` registry tracks each method + path with `live`, `mock`, `authRequired`, `sensitive`, `owner` and capability helpers. |
| Dashboard calls | Inline `api.get` in page | `dashboardService` (feature service) using the shared client. |
| Sanitization | Tenant ID and DB name keys | Extended tenant/database metadata keys (`tenantSlug`, `database`, connection strings, Mongo URIs) stripped recursively; business fields kept. |

### 13.3 Request lifecycle changes

- The API client supports an optional caller `signal`. Timeout cancellation
  (`TIMEOUT`, retryable) and manual/unmount cancellation (`CANCELLED`,
  `cancelled: true`, not retryable) are distinct errors.
- The timeout timer and external abort listener are always cleaned up in
  `finally`. The timer now covers both the fetch and response-body read.
- `useApiResource` creates one `AbortController` per effect, passes the signal
  to the loader, aborts on cleanup (unmount, dependency change, reload) and
  ignores responses/errors from an inactive request. Intentional cancellation
  never becomes an error state.
- `useApiResource` clears data when its dependencies change (for example a
  tenant or filter change), but keeps data during an explicit reload of the
  same query. A late Acme response or error cannot overwrite Globex data.
- Feature service read methods accept optional `{ signal }`: dashboard, users,
  roles, permissions, branding feature flags, billing and auth `me`.
- `TenantContext` aborts the previous tenant request on reload/unmount/switch,
  ignores cancelled results and clears old tenant source records on cleanup.
- Mutations are never retried automatically. Users trigger retries explicitly.

### 13.4 Mock and live policy (implemented)

| Mode | Behavior |
| --- | --- |
| LIVE (`VITE_USE_MOCKS=false`, or production without demo tools) | Confirmed live routes call the backend. Pending routes also call the backend (no mock); a missing route returns a normal error. No mock fallback exists. |
| DEMO (`VITE_USE_MOCKS=true`) | Pending routes use mock first. Explicit `mockOnly` calls use only the mock. Live routes try the backend first. A failed live request never becomes mock success except the narrow missing-route fallback below. |
| PENDING | No confirmed live route and no mock handler (for example `GET /auth/me`): returns a real error; no fake success. |

Eligible missing-route fallback: only when demo mocks are explicitly enabled,
the request is a non-sensitive `GET`, and the live route answered `404` with
code `NOT_FOUND` or `501`. Never used for tenant verification, any auth route,
any non-GET mutation, or any of these failures: invalid credentials, expired or
revoked session, 401, 403, suspended account, unknown tenant, inactive tenant,
cross-tenant failure, business validation, 409 conflict, 429 rate limit,
malformed response, timeout or network failure.

Production safety: `resolveMockMode()` returns `false` for a production build
unless `VITE_ENABLE_DEMO_TOOLS=true`. The screenshot build sets both
`VITE_USE_MOCKS=true` and `VITE_ENABLE_DEMO_TOOLS=true`, so the offline
gallery keeps working while a stray `VITE_USE_MOCKS=true` deploy cannot enable
demos.

### 13.5 Tenant-scoped source tracking

The source tracker records `{ tenantSlug, method, path, source, at }` under a
per-tenant key. Only successful live or mock responses are recorded; failed
requests are not. `useApiSources(tenantSlug)` filters by the current tenant.
`TenantContext` clears the old tenant's records on workspace change/unmount,
`AuthContext` clears them on logout and unauthorized events. A late response
from another tenant is recorded under that tenant's slug (or ignored) and
never appears in the active tenant's sidebar badge. A single successful
endpoint does not mark the whole app as live; the badge shows the count of
mock-sourced operations for the current tenant.

### 13.6 Error handling improvements

- `ApiError` now carries `status`, `code`, safe `message`, `details`,
  `requestId`, `retryable`, `cancelled` and `source`, with `isUnauthorized`,
  `isForbidden`, `isCancelled` and `fieldErrors` getters.
- Normalization handles 400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504,
  network failure (`NETWORK_ERROR`, status 0), timeout, cancellation, invalid
  JSON (`INVALID_RESPONSE`), malformed successful responses and semantic
  `success: false` bodies on HTTP 200.
- Retry eligibility is explicit: network, timeout, 429 and 5xx are retryable;
  validation, auth, forbidden, not-found and conflict are not. `StateFeedback`
  shows “Try again” only for retryable errors.
- Domain codes are preserved: `404 TENANT_NOT_FOUND` stays distinct from
  `404 NOT_FOUND`; `403 TENANT_INACTIVE` stays distinct from `403 FORBIDDEN`.
- Safe messages reject HTML, multi-line stack traces, bearer-token text and
  oversized blobs and fall back to a status-based message.
- Response handling: confirmed `{ success: true, data }`, legacy `{ data }`,
  distinct health payloads, `null` and empty 204 bodies are supported. Endpoint
  validators (for example `validateTenantIdentityResponse`) still enforce
  their own schemas; no universal response schema was forced on features.

### 13.7 Authentication preparation (Phase 3A/3B ready)

- Failed login (`POST /auth/login` 401) stays a login failure: it does not
  clear an existing token, dispatch an unauthorized event or call refresh.
- Session 401 (`GET /auth/me` and other non-login routes) clears the token only
  if the request token is still the current token, then notifies once per
  tenant + token. Duplicate concurrent 401s emit one notification.
- 403 Forbidden never clears the session or emits an unauthorized event.
- A stale 401 from an earlier token or another tenant does not clear the
  active session. `AuthContext` also ignores unauthorized events for another
  tenant slug and clears only the affected tenant's storage.
- A network or 403 failure during `/auth/me` restore keeps the stored token;
  only a 401 clears stored credentials.
- `setAuthFailureHandler(fn)` is the centralized integration point for Phase
  3A/3B. The default handler dispatches the existing `tenantos:unauthorized`
  event. No refresh endpoint, refresh rotation, cookie or JWT shape was
  invented; no `/auth/refresh` request exists.
- Demo login/logout and the demo session restore path are unchanged.

### 13.8 Files created

- `frontend/src/features/dashboard/services/dashboard.service.js`
- `frontend/tests/apiClientPhase2B.test.js`
- `frontend/tests/mockPolicy.test.js`
- `frontend/tests/requestLifecycle.test.jsx`

### 13.9 Files modified

- `frontend/src/services/apiClient.js`
- `frontend/src/services/apiError.js`
- `frontend/src/services/endpoints.js`
- `frontend/src/hooks/useApiResource.js`
- `frontend/src/hooks/useApiSources.js`
- `frontend/src/contexts/TenantContext.jsx`
- `frontend/src/contexts/AuthContext.jsx`
- `frontend/src/components/Sidebar.jsx`
- `frontend/src/components/StateFeedback.jsx`
- `frontend/src/features/auth/services/auth.service.js`
- `frontend/src/features/users/services/users.service.js`
- `frontend/src/features/roles/services/roles.service.js`
- `frontend/src/features/permissions/services/permissions.service.js`
- `frontend/src/features/branding/services/branding.service.js`
- `frontend/src/features/billing/services/billing.service.js`
- `frontend/src/features/dashboard/pages/DashboardPage.jsx`
- `frontend/src/features/users/pages/UsersPage.jsx`
- `frontend/src/features/roles/pages/RolesPage.jsx`
- `frontend/src/features/branding/pages/BrandingSettingsPage.jsx`
- `frontend/src/features/billing/pages/BillingPage.jsx`
- `frontend/vite.config.js`
- `frontend/.env.example`
- `frontend/tests/apiClient.test.js`
- `frontend/tests/authSession.test.jsx`
- `frontend/tests/billingGating.test.jsx`
- `frontend/tests/tenantIsolation.test.jsx`
- `frontend/tests/tenantRouting.test.jsx`
- `docs/FRONTEND_INTEGRATION.md`

Phase 2A files (`tenantIdentity.js`, mock fixtures, login/branding UI changes)
were preserved. Private `.env` and `.env.development` files were not modified.

### 13.10 Endpoint integration matrix

“Auth requirement” is marked only where confirmed or explicitly planned in the
supplied snapshot; `Not confirmed` means the contract is still unknown. No
endpoint below was verified against a running backend in this phase.

| Module | HTTP method | Endpoint | Confirmed backend availability | Mock availability | Auth requirement (if confirmed) | Current integration status | Remaining dependency | Responsible member |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| health | GET | `/api/v1/health` | Yes (snapshot) | No | No (confirmed public) | LIVE registry, no UI caller | Confirm whether UI should call liveness | Godson |
| health | GET | `/api/v1/health/ready` | Yes (snapshot) | No | No (confirmed public) | LIVE registry, no UI caller | Confirm whether UI should call readiness | Godson |
| tenant | GET | `/api/v1/tenant` | Yes (snapshot) | Yes (mock tenant fixtures) | No (confirmed public) | LIVE verified by Phase 2A strict validator; demo uses `mockOnly` | None for identity; Host configuration for local live | Godson (route), Nitesh (client) |
| auth | POST | `/api/v1/auth/login` | Implemented per 21 December handoff | Yes | No | Opt-in adapter and HTTP fixtures passed | Local 8C passed per configured origin. Deployment pending | Godson, Siddharth |
| auth | GET | `/api/v1/auth/me` | Implemented per 21 December handoff | No | Bearer | Opt-in flat profile adapter and HTTP fixtures passed | Local 8C passed per configured origin. Deployment pending | Godson, Siddharth |
| auth | POST | `/api/v1/auth/logout` | Implemented per 8B handoff | Yes | Bearer | Opt-in, empty body, confirmed logout | Local 8C passed per configured origin. Deployment pending | Godson, Siddharth |
| auth | POST | `/api/v1/auth/refresh` | Implemented per 8B handoff | Yes | HttpOnly cookie | Opt-in, empty JSON object, rotation | Local 8C passed per configured origin. Deployment pending | Godson, Siddharth |
| branding | PATCH | `/api/v1/tenant/branding` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm live route, read contract and validation rules | Godson |
| branding | GET | `/api/v1/tenant/feature-flags` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm live list route and item shape | Godson |
| branding | PATCH | `/api/v1/tenant/feature-flags/:key` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm live toggle route and persistence | Godson |
| dashboard | GET | `/api/v1/dashboard/stats` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm live stats contract and permission | Godson |
| dashboard | GET | `/api/v1/dashboard/activity` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm live activity contract and item shape | Godson |
| users | GET | `/api/v1/users?search=&status=` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm list contract, pagination and permissions | Godson |
| users | POST | `/api/v1/users/invitations` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm invite contract and conflict shape | Godson |
| users | PATCH | `/api/v1/users/:id` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm role update contract and authorization | Godson |
| users | DELETE | `/api/v1/users/:id` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm removal contract and authorization | Godson |
| roles | GET | `/api/v1/roles` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm role list contract and member counts | Godson |
| roles | POST | `/api/v1/roles` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm create contract and conflict shape | Godson |
| roles | PUT | `/api/v1/roles/:id` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm update contract and system-role rules | Godson |
| roles | DELETE | `/api/v1/roles/:id` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm delete contract and in-use conflict | Godson |
| permissions | GET | `/api/v1/permissions` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm permission catalogue and user permission source | Godson, Siddharth |
| billing | GET | `/api/v1/billing/subscription` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm billing provider contract and status shape | Godson |
| billing | GET | `/api/v1/billing/usage` | No — no confirmed route | Yes | Not confirmed | DEMO only; route marked pending until confirmed | Confirm usage metering contract and shape | Godson |

Moving an operation to live: confirm the backend method/path contract, set
`live: true` on its `OPERATIONS` entry in `frontend/src/services/endpoints.js`,
add service/contract tests, then update this matrix. A GET route being live does
not make POST/PUT/PATCH/DELETE on the same path live.

### 13.11 Tests executed (2026-12-19)

From `frontend/`:

- `npm test`: exit 0, **12 files, 128 tests passed** (baseline: 9 files, 85
  tests), duration 7.86s. stderr has only the React Router v7 future-flag
  warnings.
- New suites: `tests/apiClientPhase2B.test.js` (20), `tests/mockPolicy.test.js`
  (12), `tests/requestLifecycle.test.jsx` (6).
- Extended: `tests/apiClient.test.js` (4), `tests/authSession.test.jsx` (9),
  `tests/tenantIsolation.test.jsx` (8). Updated header/option expectations in
  `tests/tenantRouting.test.jsx` (31) and `tests/billingGating.test.jsx` (3).
  All 85 Phase 2A tests remain present and pass; only assertions that expected
  the removed `X-Tenant-Slug` header and positional service calls were updated.
- Coverage includes: live GET/mutation, query serialization, tenant URL,
  invalid slug, untrusted origin/path rejection, dynamic encoding, raw/unwrap,
  empty/null/health responses, malformed JSON, semantic HTTP 200 failure, safe
  error normalization, timeout, manual cancellation, timer cleanup, mock-only,
  demo mock, pending live, eligible missing-route fallback, production guard,
  missing mock handler, no fallback after login/401/403/TENANT_NOT_FOUND/
  TENANT_INACTIVE/conflict/validation/timeout/network, no false mutation,
  tenant source scoping and clearing, out-of-order responses, unmount abort,
  cancellation state, retry eligibility, stale tenant data reset, failed login
  distinction, 403 no logout, stale/other-tenant unauthorized isolation, and no
  `/auth/refresh` request.
- `npm run build`: exit 0, Vite 5.4.21, **85 modules transformed**, built in
  1.53s (baseline 84 modules). `index` JS 252.77 kB (gzip 79.07 kB), CSS
  60.63 kB (gzip 10.88 kB). One extra module is the new `dashboard.service`.
- `npm run ui:screenshots`: exit 0, **45 images across 23 views** in 45.5s,
  mock mode, `failures: []`, manifest generated `2026-12-19T14:24:10.050Z`,
  tenants acme/globex, themes light/dark, 6 responsive checks.
- Screenshots inspected: desktop workspace launcher, Acme login, Globex login,
  Acme dashboard, dashboard dark, Globex dashboard, users, roles, branding,
  billing dark, mobile dashboard, mobile Globex branding. All show correct
  tenant branding, demo notices, workspace slug row, per-tenant “Demo data”
  counts, light/dark themes and mobile layout, with no loading/error states.
- No lint script exists in `package.json`.
- Live backend verification: not run (no backend running in this workspace).

### 13.12 Remaining backend dependencies

- Confirmed auth HTTP routes and response shapes for login, me and logout,
  including token field name and user `{name, role, permissions}` shape.
- Refresh transport, CSRF strategy, revocation behavior and permission source.
- Confirmed live routes and contracts for branding, feature flags, dashboard,
  users, invitations, roles, permissions, billing and usage.
- Backend/proxy Host configuration for local live mode. The client no longer
  sends `X-Tenant-Slug`; the Vite dev proxy now derives the slug from the
  workspace hostname (`<slug>.localhost` or `<slug>.tenantos.local`). Local
  live mode must use a workspace hostname; `?tenant=<slug>` remains supported
  for dev routing and offline demo mode.
- Current persistence evidence from Rojin before any readiness claim.
- Decision on whether `GET /health` and `GET /health/ready` should have a UI
  caller.

### 13.13 Unresolved issues and Phase 3A prerequisites

- Live auth integration is still pending; all auth operations remain planned/
  demo until contracts and routes are confirmed.
- `GET /auth/me` has no mock handler; demo restoration uses a local account lookup.
- Local live mode with only `?tenant=` on `localhost` cannot set a tenant Host
  through the dev proxy without a workspace hostname (the old tenant hint header
  was removed). Use `acme.localhost` or `acme.tenantos.local` for live local
  proxy checks.
- Before enabling live authentication, confirm contracts and permission shape, mark confirmed
  auth operations live in `OPERATIONS`, define refresh/CSRF/revocation, decide
  single-flight refresh behavior and wire it through `setAuthFailureHandler`,
  and update the auth tests with the real live contracts.

### 13.14 Git confirmation

Read-only branch check confirms `Nitesh`. No branch switch, fetch, pull, merge,
rebase, cherry-pick, staging, commit or push was done. All Phase 2A and Phase 2B
changes remain uncommitted in the working tree.

## 14. Phase 3A authentication and session isolation

### Session lifecycle

- Tenant verification gates both login and restoration. While verification is
  pending or failed, the provider hides the previous user and permissions.
- The token store holds access tokens in a tenant-keyed memory map. Starting,
  replacing or clearing a session advances that tenant's generation, even
  when the replacement token has the same value.
- Startup removes legacy `tenantos.token.*`, `tenantos.refresh.*` and
  `tenantos.user.*` entries from local and session storage where accessible.
  Blocked storage does not prevent in-memory cleanup. Preferences remain intact.
- Demo login and logout use the mock handlers. Restoration resolves the
  validated `tenantos.demo.account.<slug>` email against that workspace’s
  current mock accounts and roles. A missing account signs out locally.
  Live mode removes demo references and starts anonymous on reload.
- A public user with `id`, `email` and `role` can be displayed without a name
  or avatar. Permission checks require an explicit array containing the
  requested permission. Role labels never grant access.

### Concurrent requests and failures

Login attempts supersede earlier attempts. Logout and tenant changes abort
pending auth work. The provider checks the request sequence and generation
before accepting results. A late successful request using a superseded bearer
credential is cancelled before its data or source can be published.

For a current session 401 the client notifies the registered provider before
clearing the token. This lets the provider match the original generation,
clear the affected workspace and return to anonymous state. The client
clears any remaining unchanged token if no provider handled it. Concurrent
401s are deduplicated by slug and generation without retaining token values.
Login failures and HTTP 403 responses leave the active credentials intact.

Logout clears local state immediately, even if a subsequent logout request
fails. Server revocation remains unverified. All four live auth operations
remain disabled. Login and logout have demo handlers only. Session lookup
and refresh have no demo handlers. No refresh request, persistent live
session, token transport change or new HTTP contract was introduced.

### Verification

- `npm test` passed all 166 tests across 14 files, including Phase 2A and
  2B coverage. The previous baseline was 128 tests across 12 files.
- `npm run build` succeeded. The production build was repeated after capture
  to replace the mock preview build.
- `npm run ui:screenshots` generated 22 desktop and 23 mobile images across
  23 views. All six responsive viewport checks passed. The [gallery](ui-screenshots/index.html)
  was reviewed for blank pages, loading states and layout regressions.
- Live session scenarios use test doubles. These checks do not verify a
  deployed authentication server, persistence or revocation.

## 15. Current frontend behavior through Phase 6

This section supersedes earlier proposed UI behavior. Section 13.10 lists the operation inventory. The supplied snapshot confirms health, readiness, tenant and tenant context reads. Only the tenant read establishes workspace identity. No integrated backend was exercised. The historical branch references 0046b16, fe6757a and ac58f2e do not prove runtime availability.

### Routes and permissions

The workspace guard waits for identity, then session restoration. Login accepts only known route paths and the current development tenant query. Logout removes protected content immediately. Expired sessions get a prompt to sign in again. An inactive tenant is blocked by the workspace gate. No speculative membership status is inferred from the public user.

| Screen | Required grant | Additional actions |
| --- | --- | --- |
| Dashboard | Authenticated | Billing reads require billing.read |
| Users | users.read | users.invite, roles.assign, users.update, users.remove |
| Roles | roles.read | roles.manage and enabled custom roles |
| Branding | branding.update | Same grant for flags |
| Billing | billing.read | Read-only demo |

The router and sidebar read utils/authorization.js. Controls call the same policy via usePermission. No granular live permissions are trusted until a source is agreed. A server denial must still be enforced even when a control is visible. No client privilege follows from spelling a role name or using a particular email prefix.

### Data and mutation boundaries

- Feature modules share featureApi, a createApiClient instance that requires a registered live operation or a local demo response. The generic Phase 2B client remains available for transport tests and confirmed tenant reads.
- A failed optional panel offers a retry while successful panels remain visible. A 401 or 403 is never presented as a successful partial read. Unknown limits have no percentage. No unlimited-plan sentinel, checkout, invoice history or payment outcome has been assumed.
- Demo memberships live in tenant-specific mock records. Invitations create records only. Suspension affects that membership, and removing it does not delete a global identity. Seeded accounts use their assigned role. Unknown demo sign-ins create a Viewer. Mock users are synthetic and demo access is not an identity check.
- The settings form holds drafts locally. Only a confirmed response updates the palette. Reset discards unsaved input. Logo previews require HTTPS without credentials. Flag controls stay on the saved state until acknowledgement and reload. Demo writes require available browser storage.
- Feature and authentication integration remain pending. Godson must approve HTTP routes, error envelopes, permission and configuration shapes. Siddharth must settle session renewal, transport, expiry, CSRF and revocation. Rojin must demonstrate tenant membership, session persistence and isolation. Billing requires an agreed provider-facing backend and usage semantics.

### Local regression workflow

Run the frontend tests and production build, then generate screenshots. The mock build remains in dist until the next build. Run `node scripts/check-workflows.mjs` from frontend immediately after capture, with port 3000 free. It starts and closes a local preview and uses isolated Chromium state. Rebuild normally before distributing any production bundle.

### Defensive review evidence

| Priority | Observation and affected file | Resolution and retest | Dependency |
| --- | --- | --- | --- |
| High | Pending feature services could reach the generic network path in services/apiClient.js | Feature client requires an approved route. Synthetic GET and DELETE made zero fetches | Godson route sign-off |
| High | AuthContext and ProtectedRoute could accept an unchecked return destination via TenantLoginPage | Allowlisted workspace routes and exact development query. External, encoded and wrong-tenant cases rejected | None |
| High | AuthContext had no approved source for live grants | utils/authorization.js denies live grants. Viewer navigation and direct access tested on both hosts | Godson permission schema |
| Medium | services/mock/mockHandlers.js inferred privilege from substrings | New synthetic accounts use Viewer. Existing memberships resolve assigned roles. Manipulated email regression passed | Demo only |
| Medium | hooks/useApiResource.js and TenantContext.jsx held previous content until effects | Suppress data on dependency change, abort old requests and clear old source records. Isolation tests passed | None |
| Medium | BrandingSettingsPage updated the shared palette while editing and accepted missing confirmation | Local resettable drafts and explicit confirmation. Invalid logos, failed writes and flag rollback covered | Live settings contract |
| Medium | services/mock/mockDb.js reported success when storage failed | Propagate failed writes. Simulated storage error test passed | Browser storage for demo |
| Medium | AppShell.jsx left hidden mobile links in the tab order and focus stayed outside the drawer | Hide closed drawer, wait for visible focus target, restore focus on Escape. Chromium retest passed in reduced motion | Manual assistive technology review remains |
| Low | ThemeContext.jsx used fixed primary button text regardless of the background | Relative luminance selects black or white. Dark and light samples passed | Full theme contrast audit remains |

The review also checked hostname resolution, origin validation, in-memory token storage, legacy cleanup, late 401s, request cancellation, error normalization and separation of mock and production configuration. No application console logging of credentials was found. A synthetic session response does not establish live identity or authorization. Client checks are presentation safeguards only.

### Phase 7 verification

204 tests in 18 files passed. Playwright checked the five local URLs, missing workspace, return paths, session restoration, role restrictions, membership search and invitation, custom role creation, chart navigation, theme switching, settings persistence, mobile navigation and Back after logout. The offline gallery now contains 47 captures across 24 views. Run `node scripts/check-gallery.mjs` to compare paths and exercise its controls. After the normal build, `node scripts/check-live-boundary.mjs` checks the production bundle with local interception. It requires the standard tenantos.local base domain. See the [final report](FRONTEND_FINAL_REPORT.md) for detailed evidence and limitations.

## 16. Phase 8A

Historical snapshot. Section 17 supersedes the route availability, credential and session behavior below.

### Evidence and scope

The supplied 21 December handoff reports mounted routes in Godson 88c5420bc8e55f0958086197f1edbfd68edadc56, public response contracts in Siddharth cea09b69355cdfca25e1535e21a94b1de907c82a and prior database regression and temporary integration evidence in Rojin 1d7091518886279ed89c534ad84a5c4922c2d716. These references were supplied by the team. This session did not fetch branches or test a shared runtime.

| Operation | Backend route reported | Frontend adapter | HTTP fixture | Shared runtime |
| --- | --- | --- | --- | --- |
| POST /api/v1/auth/login | Yes | Yes, opt-in | Passed | Unverified |
| GET /api/v1/auth/me | Yes | Yes, opt-in | Passed | Unverified |
| POST /api/v1/auth/register | Yes | Disabled pending provisioning policy | Blocking tested | Unverified |
| POST /api/v1/auth/logout | No | Local cleanup only | Blocking tested | Unavailable |
| POST /api/v1/auth/refresh | No | Disabled | Blocking tested | Unavailable |

### Requests and responses

A verified active hostname workspace is required. Login sends only email and the unchanged password, with no Authorization header. Auth requests omit cookies, reject redirects and bypass HTTP caching. Both operations require HTTP 200, a success value of true and an object in data. The login adapter accepts a non-empty accessToken, tokenType Bearer, positive integer expiresIn in seconds and a public user with string id, email and role. It drops extra fields including permissions and session identifiers.

GET /auth/me sends the matching in-memory Bearer credential. Its data is the flat public user. The service normalizes that object to `{ user: { id, email, role } }` using the existing raw client mode. Other API response handling stays unchanged. The app verifies an eligible in-memory session on restoration. The live account overview offers **Verify profile** for an explicit recheck. Login does not immediately repeat the profile request.

Live access does not imply any granular grants. The account overview displays verified identity and role without fetching unsupported dashboard data. Members, roles, settings, billing and registration remain gated. Explicit demo mode keeps the synthetic accounts and offline dashboard.

### Session and error policy

The existing per-tenant memory store records a deadline from the supplied seconds. Token reads immediately reject expired credentials. A generation-bound timer checks the deadline and rechecks on focus, pageshow and visibility changes. Workspace changes, logout and unmount clean up listeners and timers. A full reload loses live credentials. The server can reject a token before local expiry. No JWT claims are decoded.

A login 401 cannot sign out another session. A matching session 401 clears that generation and displays expiry feedback. Ordinary 403 retains the active session. An inactive account receives safe feedback, while inactive or missing tenants use workspace error screens. Rate limits honor numeric and HTTP-date Retry-After values when exposed to the browser. Network errors, malformed responses and configuration failures use controlled messages. No automatic replay or refresh occurs.

Local logout cannot revoke an already issued server token. A future approved logout adapter must capture the outgoing bearer and generation before local cleanup, avoid persisting it and prevent late results from changing a subsequent session. Refresh, cookie and CSRF policy remain undecided.

### Explicit local configuration

Use a fresh PowerShell session with a trusted local API already available at the specified target. Run from frontend. No private environment file edits are required.

~~~powershell
$env:VITE_USE_MOCKS = 'false'
$env:VITE_ENABLE_DEMO_TOOLS = 'false'
$env:VITE_ENABLE_LIVE_AUTH = 'true'
$env:VITE_APP_BASE_DOMAIN = 'tenantos.local'
$env:VITE_API_BASE_URL = '/api/v1'
$env:VITE_DEV_API_TARGET = 'http://127.0.0.1:5000'
npm run dev
~~~

Open http://acme.localhost:3000/ or http://globex.localhost:3000/. The Vite development proxy forwards /api to that trusted target and derives acme.tenantos.local or globex.tenantos.local for Host. The browser sends no tenant header and does not set Host. Query overrides remain demo-only for sign-in. Vite preview is not the development proxy.

For deployment use HTTPS on the verified workspace with a same-origin /api/v1 reverse proxy preserving tenant Host, or explicitly configure an HTTPS API template whose host is exactly {tenant}.<configured base domain> and path is /api/v1. An explicit port is supported. Cross-origin deployments need approved CORS for the frontend origin, JSON and Authorization, and exposure of Retry-After. The opt-in flag defaults off. A guessed default address cannot enable login. Use a separate clean shell for normal production builds.

### Verification record

141 focused tests and 255 total tests across 19 files passed. The regular build passed after capture. From frontend run `node scripts/check-auth-contract.mjs` to build an opted-in bundle entirely in memory and intercept every request in Chromium. Run `node scripts/check-live-boundary.mjs` against the default production build to confirm auth is off. A separate temporary loopback fixture verified both proxy Host values on port 3197. No actual credentials or integrated backend were used.

## 17. Phase 8B

The supplied Express handoff confirms login, me, refresh and logout. The reported revisions are Godson `ce2a0a1b88fca2288932c51a479a66d59494611e`, Siddharth `8555cfdcff13dfd4bb1335183101c0a87cd9f913` and Rojin `c15d232961dab8ce20c70a2d7acd11d0ad890c47`. The frontend implements all four adapters behind the opt-in settings in section 16. Registration and pending business operations remain disabled. The revisions were supplied as evidence and were not fetched or run together.

### Session lifecycle

- On a verified active workspace, an eligible cold start sends one POST to `/api/v1/auth/refresh` with `{}` and no bearer. StrictMode cleanup cancels obsolete work before transmission. Root, invalid or suspended workspaces, demo, query overrides, unapproved origins and explicit sign-out skip this step.
- Login sets and refresh rotates the browser-managed host-only `tenantos_refresh` cookie. The server controls lifetime, HttpOnly, Path=/api/v1/auth, SameSite=Lax and Secure in production. Only login, refresh and logout enable browser credentials. Application code neither reads nor constructs the cookie.
- HTTP 200, success true, a valid accessToken, tokenType Bearer and positive integer expiresIn seconds are required before rotation in memory. Restore then verifies the flat public id, email and role via bearer GET `/api/v1/auth/me` before showing protected content. No session yields anonymous state. A rejected fresh profile cannot initiate another refresh.
- Timer, focus and eligible profile callers share a pending rotation within a tenant and session generation. A revision distinguishes delayed responses within that generation. Expired access or a profile 401 allows one renewal and at most one GET replay. No replay for mutations, login, refresh or logout. Ordinary profile 403 retains the session. Failed rotation ends local access with status-specific feedback. There is no automatic retry after network ambiguity because the server may already have rotated.
- Sign-out captures the current bearer for an empty-body POST to `/api/v1/auth/logout`, cancels refresh and immediately removes local access. Only a successful HTTP 200 envelope with loggedOut true confirms server revocation and cookie clearing per contract. An expired or missing bearer permits only local logout. Failure preserves that local state. A per-tenant, non-secret sessionStorage flag suppresses reload restoration in this tab until successful login. If storage is inaccessible, cold restoration fails closed. No cookie-only logout is assumed.
- Coordination is per client in one document. Other tabs can race on rotation or retain access after local sign-out. Session generations protect React and memory from late responses. They cannot undo a Set-Cookie already processed by the browser. Validate server rotation concurrency, revocation and cross-tab behavior before rollout.

### Deployment and evidence

Retain the section 16 proxy settings. The proxy must route the verified tenant correctly and preserve the browser Origin. Approve exact frontend origins for login, refresh and logout, including the development port. Cross-origin use needs credentialed CORS with explicit origins and successful preflight, compatible same-site routing and HTTPS in production. Confirm cookie scope, proxy trust, CSRF policy and any additional controls with backend owners. No client-supplied Host, Origin or invented CSRF header is used.

From frontend, `node scripts/check-auth-contract.mjs` passed using intercepted synthetic HTTP. `node scripts/check-cookie-session.mjs` passed with real HTTP responses via Vite on acme.localhost and globex.localhost. Chromium exercised rotation across reloads, coordinated expiry, profile retry, local logout suppression and server cookie clearance. The loopback server is a test double. Production Secure cookies, deployment CORS, Origin allowlists, persisted revocation and shared Express/database behavior remain unverified.
