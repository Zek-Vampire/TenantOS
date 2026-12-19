# TenantOS — Frontend Demo Script (Trainer Review)

Status as of this build: the verified backend contract provides
`GET /api/v1/health` and public `GET /api/v1/tenant` (Host-derived identity
with exactly `slug`, `name` and `status`). `/tenant/context` is a legacy route
and is not called by the frontend. Auth, users, roles, permissions, branding
writes, feature flags and billing are **not merged** on any branch, so the
demo runs in mock mode. Say this out loud in the review: the UI contract is
ready, the server side is the remaining work.

## 1. Before you start

```bash
cd frontend
npm install
npm run dev          # http://127.0.0.1:3000
```

No hosts file is needed for the local demo. Open the dev URLs directly:

```
http://localhost:3000/
http://acme.localhost:3000/
http://globex.localhost:3000/
http://localhost:3000/?tenant=acme
http://localhost:3000/?tenant=globex
```

Production-style hosts such as `acme.tenantos.local` still work when hosts
entries or wildcard DNS exist. A `?tenant=` value never overrides a real tenant
hostname and is off in production builds.

Local development uses `frontend/.env.development`:

```
VITE_USE_MOCKS=true
VITE_API_BASE_URL=/api/v1
VITE_APP_BASE_DOMAIN=tenantos.local
```

The production/live default in `frontend/.env.example` is:

```
VITE_USE_MOCKS=false
VITE_API_BASE_URL=http://{tenant}.tenantos.local:5000/api/v1
VITE_APP_BASE_DOMAIN=tenantos.local
```

In development, `?tenant=<slug>` works on localhost only as a routing hint.
The workspace still verifies identity before any workspace route renders.

Open `http://127.0.0.1:3000` in a second device or a phone on the same LAN to
show that one build serves every tenant.

## 2. Multi-tenant subdomain routing (3 min)

1. Open `http://tenantos.local:3000`. The **Workspace Launcher** lists Acme and
   Globex. This is the bare base domain; it is not a 404.
2. Click **acme**. The URL becomes `acme.tenantos.local:3000`. The login card
   shows the Acme name and the `acme.tenantos.local` host.
3. Sign in with `admin@acme.tenantos.local` and any password. The email prefix
   picks the role: `admin`, `manager`, `viewer`, `billing`.
4. Open `http://random.tenantos.local:3000`. The **Workspace not found** page
   shows the backend reason code. A suspended tenant shows
   `TENANT_INACTIVE` when the tenant service is live.
5. Say: hostname parsing is tested against the backend parser — one label,
   lowercased, reserved labels rejected, nested hosts rejected.

## 3. Dynamic theming and live branding (4 min)

1. In Acme, go to **Settings**. Show the current palette.
2. Change the primary colour to `#dc2626` and the secondary to `#f59e0b`.
   The sidebar, buttons and active gradient repaint **before** you save. This
   is the optimistic preview from `ThemeContext`.
3. Click **Save branding**. The banner says when the server persisted the
   values, and the sidebar now shows the saved name.
4. Reload the page. Branding comes back because the mock DB, like the future
   backend, is the source of truth.
5. Open Globex in another tab. It keeps the default indigo theme. One React
   build, two brands, four CSS variables: `--tenant-primary`,
   `--tenant-secondary`, `--tenant-tint-bg`, `--tenant-active-gradient`.
6. Validation to show: clear the workspace name, or type `red` as a colour.
   Field errors appear and no request is sent. The rules match
   `branding.validator.js` (required `displayName`, 6-digit hex, `https://`
   logo URL).

## 4. Cross-tenant isolation (3 min)

Mock mode cannot show a real 403, so state the proof precisely:

- Tokens are stored per slug (`tenantos.token.acme`, `tenantos.token.globex`).
  A token is only attached by the client for its own slug.
- Every request carries `X-Tenant-Slug` and `Authorization: Bearer <token>`,
  and the payload is stripped of `tenantId`/`databaseName` before it leaves the
  browser (`sanitizePayload`, covered by `tests/apiClient.test.js`).
- Once `authenticateUser` and `verifyUserBelongsToResolvedTenant` are merged,
  an Acme token on the Globex host returns `403 FORBIDDEN`. The client already
  maps that to a readable alert and clears the session on `401`.

To demo the rejection today, open DevTools > Console:

```js
localStorage.setItem('tenantos.token.globex', localStorage.getItem('tenantos.token.acme'))
```

Reload. The UI stays on the login page once the live auth route exists. Do not
claim a live 403 until the middleware is merged.

## 5. RBAC (4 min)

1. Sign in as `admin@acme.tenantos.local`. Show **Users**, **Roles**,
   **Settings**, **Billing** in the sidebar.
2. Go to **Roles**. Open **Viewer**: only `users.read` and `roles.read`.
   Open **Manager**: no `billing.read`, no `roles.manage`. **Billing Manager**
   is a custom role with `billing.read`.
3. Create a role: name `Auditor`, tick `users.read` and `roles.read`. Save.
   It appears with 0 members.
4. Sign out. Sign in as `manager@acme.tenantos.local`. Billing is gone from the
   sidebar. Open `/billing` directly: the page shows "You do not have access
   to this page" and requests no data.
5. Sign in as `viewer@acme.tenantos.local`. Users and Roles are read-only;
   the invite button and Settings are gone.
6. Back in Settings as admin, toggle **API webhooks** and **Audit logs**. Each
   switch saves on change and shows a pending state.

Permission keys in use: `users.read`, `users.invite`, `users.update`,
`users.remove`, `roles.read`, `roles.assign`, `roles.manage`,
`branding.update`, `billing.read`.

## 6. Billing and usage (3 min)

1. As admin, open **Billing**.
2. Show the subscription card: plan, price, seats, renewal date, card ending.
3. Show the metered usage card: period dates, last sync time, quota meter,
   per-day bars and top routes. Usage shows 57% of 250,000 requests.
4. Point at the **Synced** badge and the sidebar **Mocked endpoints** badge.
   The badge lists exactly which calls came from a mock.

## 7. Closing slide (1 min)

- What is live: `GET /health`, `GET /tenant` (hostname tenant identity with
  exactly `slug`, `name` and `status`), hostname routing, CORS origin policy,
  rate limiting. `/tenant/context` is legacy and unused.
- What is mocked per endpoint: auth, branding, flags, users, roles,
  permissions, dashboard and billing. In explicit demo mode `GET /tenant`
  uses the mock only with a visible notice. The client falls back for pending
  routes only when `VITE_USE_MOCKS=true`; real server errors are never hidden.
- Next step: merge `origin/Godson`, `origin/Siddharth` and `origin/Rojin`,
  add auth + RBAC + billing modules, then set `VITE_USE_MOCKS=false`.

## 8. If something goes wrong

| Symptom | Cause | Fix |
|---|---|---|
| Launcher shows on a subdomain | hosts entry missing | add it, flush DNS |
| Blank page on `acme.tenantos.local` | Vite `allowedHosts` | keep `.tenantos.local` in `vite.config.js` |
| Every page shows "Mocked endpoint" | backend down, mocks on | expected; check the badge tooltip |
| Login says the address is not a workspace | no `?tenant=` and no subdomain | open a subdomain or add `?tenant=acme` |
| Live mode 400 `TENANT_NOT_RESOLVED` | mock mode off on a bare host | use a tenant host |
