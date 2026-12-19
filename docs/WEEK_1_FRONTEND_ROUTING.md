# Week 1 — Frontend Tenant Resolution and Routing

## Status

- Owner: Member 3 — React.js (Nitesh)
- Branch: `Nitesh`
- Commit: `cb1ea85` (Week 1 changes below are not committed)
- Scope: Week 1 tenant resolution only. Week 2 theming, auth/JWT, RBAC, billing,
  branding, flags, users and roles code is unchanged and out of scope.

The frontend now treats the browser hostname as a **candidate** tenant slug and
uses `GET /api/v1/tenant` as the **authoritative** tenant identity. A tenant
login shell renders only after the backend confirms the tenant is active.

## 1. Hostname rules

The browser copy is `frontend/src/utils/hostname.js`. It mirrors
`backend/src/utils/tenant-hostname.js` from `origin/Godson`.

| Rule | Example | Result |
|------|---------|--------|
| One label below the base domain | `acme.tenantos.local` | candidate `acme` |
| Second tenant | `globex.tenantos.local` | candidate `globex` |
| Normalize host | `ACME.tenantos.local:3000` | candidate `acme` |
| Strip one trailing dot | `acme.tenantos.local.` | candidate `acme` |
| Bare base domain | `tenantos.local` | no tenant (launcher) |
| Reserved label | `www`, `api`, `admin`, `app` | invalid `RESERVED_SUBDOMAIN` |
| Nested subdomain | `a.b.tenantos.local` | invalid `INVALID_HOSTNAME` |
| Bad slug label | `bad_slug.tenantos.local` | invalid `INVALID_HOSTNAME` |
| Bad port or scheme/path | `:abc`, `http://...`, `/path` | invalid `INVALID_HOSTNAME` |
| IPv4 / IPv6 / localhost | `127.0.0.1`, `[::1]`, `localhost` | no tenant |
| Foreign preview host | `preview.example.com` | no tenant (unsupported) |

Slug pattern: 1–63 characters, lowercase letters, digits and inner hyphens.
Reserved defaults match the backend env default: `www, api, admin, app`.

### Development-only override

`?tenant=<slug>` is a preview convenience. It works only when
`VITE_ENABLE_DEMO_TOOLS=true` and only when the hostname gives no tenant
candidate (bare base domain or unsupported preview host). The hostname always
wins. It does not work on invalid or reserved hostnames. It is not persisted in
`sessionStorage`. It is not verified identity: the backend still resolves the
tenant from the `Host` header. The Week 1 demo uses real tenant hostnames with
`VITE_ENABLE_DEMO_TOOLS=false`.

## 2. Routing behaviour

`TenantContext` resolves the URL hostname, then calls `GET /api/v1/tenant` on the
tenant hostname. `AppRoutes` gates every route on that state.

| URL | Backend result | UI |
|-----|----------------|----|
| `http://acme.tenantos.local:3000/login` | 200 `{slug:"acme", name:"Acme", status:"active"}` | Acme login shell with backend name and `acme.tenantos.local` |
| `http://globex.tenantos.local:3000/login` | 200 `{slug:"globex", name:"Globex", status:"active"}` | Globex login shell with backend name and `globex.tenantos.local` |
| `http://unknown.tenantos.local:3000/login` | 404 `TENANT_NOT_FOUND` | "Workspace not found" page with code `TENANT_NOT_FOUND` |
| `http://suspended.tenantos.local:3000/login` | 403 `TENANT_INACTIVE` | "Workspace unavailable" page with code `TENANT_INACTIVE` |
| `http://tenantos.local:3000` | no tenant request | Workspace launcher; wording says the links are demo shortcuts, not proof of registration |
| `http://a.b.tenantos.local:3000/login` | no tenant request | "Not a workspace address" with `INVALID_HOSTNAME` |
| `http://www.tenantos.local:3000/login` | no tenant request | "Not a workspace address" with `RESERVED_SUBDOMAIN` |
| `http://acme.tenantos.local:3000/login` while backend is down | connection error | "Cannot load workspace" with retry; no login form |
| `http://acme.tenantos.local:3000/login` when `/tenant` route is missing | 404 `NOT_FOUND` | "Cannot load workspace" with `TENANT_ENDPOINT_MISSING`; not treated as unknown tenant |

The login shell does not need branding, plan or feature flags. The backend
identity response supplies only `slug`, `name` and `status` (no `id`). Phase
2A also compares the returned slug with the hostname slug and requires explicit
`status: "active"`. See `docs/FRONTEND_INTEGRATION.md` for the Phase 2A rules.

## 3. API contract

Base URL: `VITE_API_BASE_URL=http://{tenant}.tenantos.local:5000/api/v1`.
`{tenant}` is replaced with the resolved slug so the request `Host` header is
the tenant hostname. The backend reads the tenant from `Host` only.

Request:

```http
GET /api/v1/tenant HTTP/1.1
Host: acme.tenantos.local:5000
Accept: application/json
X-Tenant-Slug: acme
```

Success (`200`):

```json
{
  "success": true,
  "data": {
    "slug": "acme",
    "name": "Acme Technologies",
    "status": "active"
  }
}
```

The public `data` object has exactly three fields. It does not return `id`,
`tenantId`, `databaseName`, branding, feature flags or plan.

Error envelope:

```json
{
  "success": false,
  "error": {
    "code": "TENANT_NOT_FOUND",
    "message": "Tenant not found"
  }
}
```

Backend error codes used by the UI:

| Code | HTTP | UI state |
|------|------|----------|
| `TENANT_NOT_FOUND` | 404 | Workspace not found |
| `TENANT_INACTIVE` (or any 403) | 403 | Workspace unavailable |
| `INVALID_HOSTNAME`, `RESERVED_SUBDOMAIN`, `UNSUPPORTED_DOMAIN`, `TENANT_REQUIRED`, `MISSING_HOSTNAME`, `INVALID_TENANT_SLUG` | 400/403 | Not a workspace address |
| `NOT_FOUND` on `/tenant` | 404 | Cannot load workspace / `TENANT_ENDPOINT_MISSING` |
| `TENANT_CONTAINER_UNAVAILABLE`, `TENANT_REPOSITORY_FAILURE`, `TIMEOUT`, network failure | 503 / 0 | Cannot load workspace; retry button |

`GET /api/v1/tenant/context` still exists on the backend as a legacy route. The
frontend no longer calls it and never treats it as proof that a tenant exists.
`frontend/src/services/endpoints.js` marks `GET /tenant` as a live route.

Mock fallback rule in `apiClient.js`: a pending route or a missing route
(`501` or `404 NOT_FOUND`) may use a mock only when `VITE_USE_MOCKS=true`.
Domain errors (`TENANT_NOT_FOUND`, `TENANT_INACTIVE`, any 403) and connection
failures in live mode never fall back to mock data. In explicit demo mode
(`VITE_USE_MOCKS=true`), `GET /tenant` uses the mock only, with the visible
mock-data notice; a failed live verification never becomes a mock success.

## 4. Unknown and suspended tenant behaviour

- Unknown slug: backend returns `404 TENANT_NOT_FOUND`. `TenantContext` maps it
  to `kind: "not_found"`. The router shows "Workspace not found" and does not
  render the login shell or any workspace route.
- Suspended tenant: backend returns `403 TENANT_INACTIVE`. `TenantContext` maps
  it to `kind: "unavailable"`. The router shows "Workspace unavailable".
- Malformed, nested or reserved hostname: rejected in the browser before any
  request. The router shows "Not a workspace address".
- Missing endpoint: a plain `404 NOT_FOUND` is mapped to
  `TENANT_ENDPOINT_MISSING`, not to an unknown tenant.
- Backend unreachable: live mode shows "Cannot load workspace" with a retry
  button. It never shows a mock success.

## 5. Mock configuration

Mock mode stays available for local development. Set:

```env
VITE_USE_MOCKS=true
```

When mocks are on, the UI shows "Demo mode" notes on the login shell and the
workspace launcher. The tenant source is tracked by `apiSources` and shown as a
"Mock data" badge on the login shell when the identity came from a mock.

Mock tenant fixtures in `src/services/mock/mockHandlers.js`:

| Slug | Mock result |
|------|-------------|
| `acme` | active tenant |
| `globex` | active tenant |
| `suspended` | 403 `TENANT_INACTIVE` |
| any other slug | 404 `TENANT_NOT_FOUND` |

Unknown slugs no longer seed a fake workspace in mock mode.

For the final Week 1 live verification and demo use `VITE_USE_MOCKS=false`.
`frontend/.env` and `frontend/.env.example` now set:

```env
VITE_APP_BASE_DOMAIN=tenantos.local
VITE_API_BASE_URL=http://{tenant}.tenantos.local:5000/api/v1
VITE_USE_MOCKS=false
VITE_ENABLE_DEMO_TOOLS=false
```

`.env` is gitignored; `.env.example` is committed with safe public values only.

## 6. Tests and build

Run from `frontend/`:

```bash
npm test
npm run build
```

Exact results on 2026-12-16:

- `npm test`: **7 test files passed, 44 tests passed**, exit code 0.
  - `tests/hostname.test.js` (9 tests): Acme, Globex, bare base domain,
    normalization, ports, invalid hostnames, nested subdomain, reserved labels,
    localhost/IP, dev override rules.
  - `tests/tenantRouting.test.jsx` (15 tests): Acme and Globex login shells from
    backend metadata, bare base domain launcher, unknown tenant 404, inactive
    tenant 403, generic 403, missing endpoint, connection failure in live mode,
    retry, invalid/nested/reserved hostnames, mock fixture behavior.
  - Existing suites still pass: `apiClient.test.js` (3),
    `authSession.test.jsx` (5), `billingGating.test.jsx` (3),
    `brandingValidation.test.jsx` (5), `usePermission.test.jsx` (4).
- `npm run build`: **80 modules transformed**, exit code 0, no build warnings.
  - `index` JS: 211.30 kB (gzip 68.32 kB)
  - Lazy chunks: `UsersPage` 7.41 kB, `BrandingSettingsPage` 6.39 kB,
    `RolesPage` 5.84 kB, `BillingPage` 3.83 kB, shared `roles.service` 0.38 kB
  - CSS: 17.06 kB (gzip 3.53 kB)

React Router v7 future-flag warnings appear on test stderr; they are warnings,
not test failures.

## 7. Final Week 1 demonstration

Prerequisites:

1. The Week 1 backend from `origin/Godson` runs on port 5000 with a reachable
   master database. Its `.env` sets `ROOT_DOMAIN=tenantos.local`,
   `CLIENT_URL=http://tenantos.local:3000` and the MongoDB connection values.
   The master database has active records for `acme` and `globex`, and one
   record whose status is not `active` (for example slug `suspended`) for the
   suspended test.
2. Hosts file entries (Windows: `C:\Windows\System32\drivers\etc\hosts`):

   ```text
   127.0.0.1 tenantos.local
   127.0.0.1 acme.tenantos.local
   127.0.0.1 globex.tenantos.local
   127.0.0.1 unknown.tenantos.local
   127.0.0.1 suspended.tenantos.local
   ```

3. `frontend/.env` uses `VITE_USE_MOCKS=false` and
   `VITE_API_BASE_URL=http://{tenant}.tenantos.local:5000/api/v1`.
4. From `frontend/`: `npm run dev`. One React build serves both tenants.

Demo steps:

1. Open `http://acme.tenantos.local:3000/login`. The login card shows the
   backend name `Acme` and `acme.tenantos.local`. In DevTools Network, the only
   tenant call is `GET http://acme.tenantos.local:5000/api/v1/tenant` with
   `200` and `data.slug = "acme"`.
2. Open `http://globex.tenantos.local:3000/login`. The login card shows the
   backend name `Globex` and `globex.tenantos.local`.
3. Open `http://unknown.tenantos.local:3000/login`. The page shows
   "Workspace not found" with `TENANT_NOT_FOUND` and no login form.
4. Open `http://suspended.tenantos.local:3000/login`. The page shows
   "Workspace unavailable" with `TENANT_INACTIVE` and no login form.
5. Open `http://tenantos.local:3000`. The workspace launcher shows, and no
   `/tenant` request is sent.
6. Confirm mocks are disabled: `.env` shows `VITE_USE_MOCKS=false`; the login
   shell shows no "Mock data" badge; stopping the backend and reloading Acme
   gives "Cannot load workspace" with a retry button, not a login shell or mock
   success.
7. Open DevTools Network and confirm no request goes to `/tenant/context`.

### Screenshots / short recording

Not captured in this environment: the backend source is not checked out next
to `frontend/`, no master MongoDB instance runs here, and the tenant hosts
entries cannot be added without administrator access. The steps above list the
exact expected screen for each URL. Capture screenshots or a short recording of
steps 1–6 on the demo machine and attach them to this document.

## 8. Exact changed files

Committed base: `cb1ea85` on branch `Nitesh`. Changes below are uncommitted.

- `frontend/src/utils/hostname.js`: backend-aligned hostname parser,
  `classifyHost`, `resolveTenantHost`, dev-only `?tenant=` override.
- `frontend/src/utils/tenantIdentity.js`: strict Phase 2A tenant identity
  response validation.
- `frontend/src/contexts/TenantContext.jsx`: calls `GET /tenant` only;
  authoritative tenant identity; strict response validation; separated demo
  workspace config; stale-response guard; error mapping; explicit state.
- `frontend/src/app/router.jsx`: blocks the tenant shell until status is ready;
  distinct not-found, unavailable, invalid-address and service-error pages.
- `frontend/src/components/NotFoundPage.jsx`: optional retry action and alert role.
- `frontend/src/features/auth/pages/TenantLoginPage.jsx`: backend identity,
  mock/dev notices, removed generic error alert.
- `frontend/src/features/workspaces/pages/WorkspaceLauncherPage.jsx`: mock
  notice and wording that does not claim tenants are registered.
- `frontend/src/services/endpoints.js`: `GET /tenant` is live; removed
  `/tenant/context` from the client route map.
- `frontend/src/services/apiClient.js`: tenant-host API base URL template;
  no mock fallback for domain errors; missing-route detection.
- `frontend/src/services/mock/mockHandlers.js`: `GET /tenant` enforces known
  active, inactive and unknown mock tenants; removed `/tenant/context` mock.
- `frontend/tests/hostname.test.js`: expanded Week 1 hostname tests.
- `frontend/tests/apiClient.test.js`: tenant-host API URL expectation.
- `frontend/tests/tenantRouting.test.jsx`: new routing and mock contract tests.
- `frontend/.env.example`: live verification defaults and API template.
- `frontend/.env` (gitignored): local live verification values.
- `docs/WEEK_1_FRONTEND_ROUTING.md`: this document.
