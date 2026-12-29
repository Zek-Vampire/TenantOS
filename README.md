# TenantOS

Multi-tenant workspace administration console. This repository contains the
React frontend in `frontend/`. The frontend can run with local mock data or
against a TenantOS API.

## Requirements

- Node.js 18 or newer (Node 20+ recommended)
- npm

## Install

From the repository root:

```bash
npm run install:frontend
```

Or from `frontend/`:

```bash
cd frontend
npm install
```

## Local development (no backend, no hosts file)

```bash
cd frontend
npm run dev
```

You can also run `npm run dev` from the repository root. The dev server starts
on `http://localhost:3000` and prints the exact URL and port.

`frontend/.env.development` sets `VITE_USE_MOCKS=true` and
`VITE_API_BASE_URL=/api/v1`, so local development works with the in-browser
mock API. You do not need MongoDB, the API server, administrator rights, or
changes to the Windows hosts file.

### Local URLs

| Page | URL |
| --- | --- |
| Workspace launcher (all workspaces) | http://localhost:3000/ |
| Acme workspace | http://acme.localhost:3000/ |
| Globex workspace | http://globex.localhost:3000/ |
| Acme with query fallback | http://localhost:3000/?tenant=acme |
| Globex with query fallback | http://localhost:3000/?tenant=globex |
| Any configured tenant `<slug>` | http://`<slug>`.localhost:3000/ |

`*.localhost` names resolve to your own computer in modern browsers (Chrome,
Edge, Firefox), so every valid tenant gets its own address with no setup.
Any tenant that exists in the API or mock data works at
`http://<slug>.localhost:3000/`. Unknown tenants show **Workspace not found**.

The query form `?tenant=<slug>` works on `localhost` in development. The app
keeps the query on internal links and page reloads. A hostname tenant always
wins over the query value.

The launcher lists the tenants in `VITE_DEMO_TENANTS` (default `acme,globex`).
To list other workspaces, set the variable before starting Vite, for example:

```bash
VITE_DEMO_TENANTS=acme,globex,initech npm run dev
```

PowerShell:

```powershell
$env:VITE_DEMO_TENANTS = "acme,globex,initech"; npm run dev
```

### Demo sign-in (mock mode)

Use any password. The email prefix sets the role:

| Email | Role |
| --- | --- |
| `admin@acme.tenantos.local` | Admin |
| `manager@acme.tenantos.local` | Manager |
| `viewer@acme.tenantos.local` | Viewer |
| `billing@acme.tenantos.local` | Billing Manager |
| `admin@globex.tenantos.local` | Admin in Globex |

Each tenant has separate mock data, sessions, branding, roles, and users in
the browser.

## Local development with a live API

Start the TenantOS API on `http://localhost:5000`. Then run the frontend with
mocks off:

```bash
cd frontend
VITE_USE_MOCKS=false npm run dev
```

PowerShell:

```powershell
$env:VITE_USE_MOCKS = "false"; npm run dev
```

In development the frontend calls `/api/v1` on the same origin. Vite proxies
`/api` to `VITE_DEV_API_TARGET` (default `http://localhost:5000`) and sets the
`Host` header to `<tenant>.tenantos.local` from the `*.localhost` hostname or
the `X-Tenant-Slug` request hint. The backend still resolves and verifies the
tenant from that host and stays the authority for tenant identity.

Use a different API port if needed:

```bash
VITE_USE_MOCKS=false VITE_DEV_API_TARGET=http://localhost:4000 npm run dev
```

`VITE_DEV_API_TARGET` is read by `vite.config.js` and is never exposed to the
browser.

## Environment variables

See `frontend/.env.example`.

| Variable | Where | Purpose |
| --- | --- | --- |
| `VITE_APP_BASE_DOMAIN` | Browser build | Production base domain (default `tenantos.local`). |
| `VITE_API_BASE_URL` | Browser build | API base. Production default: `http://{tenant}.tenantos.local:5000/api/v1`. Dev default: `/api/v1`. |
| `VITE_USE_MOCKS` | Browser build | `true` for local mock mode, `false` for a live API. |
| `VITE_ENABLE_DEMO_TOOLS` | Browser build | Local preview/demo helper. Leave `false` in production. |
| `VITE_DEMO_TENANTS` | Browser build | Comma-separated workspace slugs shown on the launcher. |
| `VITE_DEV_API_TARGET` | Vite dev server only | API target for the `/api` proxy (default `http://localhost:5000`). |
| `VITE_HMR_CLIENT_PORT` | Vite dev server only | Fixed HMR port for a tunnel on port 443. Leave unset locally. |

Development fallbacks (`*.localhost` tenant hosts and `?tenant=` on localhost)
are enabled by `vite dev`. Production builds turn them off. A production
build never generates `*.localhost` links and never accepts a query string as
a tenant source.

## Production

```bash
cd frontend
npm run build
```

Serve `frontend/dist`. Configure DNS with a wildcard record `*.tenantos.local`
(or your `VITE_APP_BASE_DOMAIN`) plus the bare domain, and set a TLS
certificate that covers the wildcard. Production tenant resolution is
unchanged: `<slug>.<VITE_APP_BASE_DOMAIN>`.

## Tests and checks

```bash
cd frontend
npm test
npm run build
```

## UI screenshots

```bash
cd frontend
npx playwright install chromium   # first time only
npm run ui:screenshots
```

The command builds the app, starts a local Vite preview on `localhost`,
captures every configured tenant on its `*.localhost` hostname, and rewrites
`docs/ui-screenshots/index.html`, `manifest.json`, and the PNG files. Open
`docs/ui-screenshots/index.html` directly in a browser. The gallery uses
relative image paths and needs no running app.

To include extra configured tenants in the capture, set `VITE_DEMO_TENANTS`:

```bash
VITE_DEMO_TENANTS=acme,globex,initech npm run ui:screenshots
```

For live regeneration while editing, run `npm run ui:screenshots:watch` in
`frontend/`.

## Project layout

```
frontend/
  src/utils/hostname.js        Tenant host resolution and tenant URL builders
  src/contexts/TenantContext.jsx Verified tenant identity and workspace host
  src/services/apiClient.js    API client and dev tenant header handling
  vite.config.js               Dev server, allowed hosts and /api proxy
  scripts/                     Playwright screenshot capture and watcher
  tests/                       Vitest unit and routing tests
docs/ui-screenshots/           Screenshot gallery and manifest
```
