# TenantOS UI Screenshots

This folder holds the latest screenshots of the TenantOS frontend and a
self-contained gallery for quick visual review.

## View the gallery

Double-click `index.html`, or open it in Chrome or Edge:

```
docs/ui-screenshots/index.html
```

The gallery works directly from disk with relative image paths. It does not
need the TenantOS app, a backend or MongoDB.

## Regenerate the screenshots

Run these commands from `frontend/`:

```bash
npm run ui:screenshots
```

The command:

1. Builds the frontend in production mode with the mock API enabled.
2. Starts a local Vite preview server on `localhost`.
3. Launches headless Chromium with Playwright.
4. Opens each key route on its tenant host (`acme.localhost`,
   `globex.localhost`, and any other slug in `VITE_DEMO_TENANTS`) with a
   deterministic mock session.
5. Captures desktop (1440 × 1000) and mobile (390 × 844) screenshots.
6. Replaces the old PNG files in `desktop/` and `mobile/`.
7. Rewrites `manifest.json` and `index.html`.

The first run needs the Chromium browser:

```bash
npx playwright install chromium
```

Optional live regeneration while editing:

```bash
npm run ui:screenshots:watch
```

The watcher waits for file changes to settle, then runs the same capture.

## Captured pages

| Page | Route | Screenshot |
| --- | --- | --- |
| Workspace launcher | `localhost/` | `workspace-launcher.png` |
| Acme login | `acme.localhost/login` | `tenant-login.png` |
| Acme dashboard | `acme.localhost/dashboard` | `dashboard.png` |
| Acme users | `acme.localhost/users` | `users.png` |
| Acme roles & permissions | `acme.localhost/roles` | `roles.png` |
| Acme billing & usage | `acme.localhost/billing` | `billing.png` |
| Acme branding & features | `acme.localhost/settings` | `branding.png` |
| Acme not-found page | `acme.localhost/this-page-does-not-exist` | `additional-pages.png` |
| Globex login | `globex.localhost/login` | `globex-login.png` |
| Globex dashboard | `globex.localhost/dashboard` | `globex-dashboard.png` |
| Globex branding & features | `globex.localhost/settings` | `globex-branding.png` |

Other configured tenants get login, dashboard, and branding captures
automatically through `VITE_DEMO_TENANTS`.

## Notes

- The screenshot build turns on `VITE_USE_MOCKS=true` and the development-only
  `VITE_ENABLE_DEMO_TOOLS=true` so tenant hosts resolve on the local preview.
  The committed app `.env` is not changed by the script.
- Real API calls are aborted during capture, so the existing mock API layer
  answers every request. The normal auth flow still runs with a seeded mock
  session for each tenant. No production auth bypass is added to the app.
- The capture fails if a page shows a load error, a loading skeleton, or
  horizontal overflow at the selected viewport.
- `manifest.json` records the generation time, tenant list, viewport sizes,
  captured pages, page URLs, and any failures.

## When to update

The frontend `AGENTS.md` requires a fresh screenshot run after every UI change.
Run `npm run ui:screenshots` again whenever you change a page, component or
style, then inspect the new images before you finish.
