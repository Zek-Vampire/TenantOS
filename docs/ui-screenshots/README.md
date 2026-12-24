## Current gallery

Open index.html directly. There are 85 PNGs across desktop, tablet and mobile. From frontend run npm run ui:screenshots, node scripts/check-gallery.mjs and npm run build in order. The final build restores normal configuration.

## Prior notes

# TenantOS UI Screenshots

This folder holds the latest screenshots of the TenantOS frontend and a
self-contained gallery for quick visual review.

## View the gallery

Double-click `index.html`, or open it in Chrome or Edge:

```
docs/ui-screenshots/index.html
```

The gallery works directly from disk with relative image paths. It does not
need the TenantOS app, a backend or MongoDB. It includes:

- Viewport filters: desktop and mobile.
- Theme filters: light and dark.
- Workspace filters: Acme and Globex.
- Enlarged previews (lightbox) with previous and next controls.
- The screenshot generation time from `manifest.json`.

## Regenerate the screenshots

Run these commands from `frontend/`:

```bash
npm run ui:screenshots
```

The command:

1. Builds the frontend in production mode with the mock API enabled.
2. Starts a local Vite preview server on `localhost`.
3. Launches headless Chromium with Playwright.
4. Opens each key route and UI state on its tenant host (`acme.localhost`,
   `globex.localhost`, and any other slug in `VITE_DEMO_TENANTS`) with a
   deterministic mock session.
5. Captures desktop (1440 × 1000) and mobile (390 × 844) screenshots, including
   light and dark theme variants.
6. Checks horizontal overflow at 1920 × 1080, 1440 × 900, 1366 × 768,
   1280 × 800, 768 × 1024, 390 × 844 and 360 × 800.
7. Replaces the old PNG files in `desktop/` and `mobile/`.
8. Rewrites `manifest.json` and `index.html`.

The first run needs the Chromium browser:

```bash
npx playwright install chromium
```

Optional live regeneration while editing:

```bash
npm run ui:screenshots:watch
```

The watcher waits for file changes to settle, then runs the same capture.

## Captured views

| View | Route | Files |
| --- | --- | --- |
| Workspace launcher | `localhost/` | `workspace-launcher.png`, `workspace-launcher-dark.png` |
| Acme login | `acme.localhost/login` | `tenant-login.png`, `tenant-login-dark.png` |
| Acme dashboard | `acme.localhost/dashboard` | `dashboard.png`, `dashboard-dark.png` |
| Acme users | `acme.localhost/users` | `users.png`, `users-dark.png` |
| Invite user dialog | `acme.localhost/users` | `invite-user.png` |
| Acme roles & permissions | `acme.localhost/roles` | `roles.png`, `roles-dark.png` |
| Role editor | `acme.localhost/roles` | `role-editor.png` |
| Permissions | `acme.localhost/roles` | `permissions.png` |
| Required sign-in fields | `acme.localhost/login` | `login-validation.png` |
| Viewer access denied | `acme.localhost/billing` | `billing-denied.png` |
| Acme billing & usage | `acme.localhost/billing` | `billing.png`, `billing-dark.png` |
| Acme branding & features | `acme.localhost/settings` | `branding.png`, `branding-dark.png` |
| Feature flags | `acme.localhost/settings` | `feature-flags.png` |
| Not found page | `acme.localhost/this-page-does-not-exist` | `additional-pages.png` |
| Mobile navigation | `acme.localhost/dashboard` | `mobile-nav.png` (mobile only) |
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
- Demo tenants use different mock branding (Acme indigo, Globex teal) so tenant
  theming is visible in the gallery.
- The capture fails if a page shows a load error, a loading skeleton, or
  horizontal overflow at the selected viewport.
- `manifest.json` records the generation time, tenant list, themes, viewport
  sizes, captured views, page URLs, responsive checks and any failures.

## When to update

The frontend `AGENTS.md` requires a fresh screenshot run after every UI change.
Run `npm run ui:screenshots` again whenever you change a page, component or
style, then inspect the new images before you finish.
