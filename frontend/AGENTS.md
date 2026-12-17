# TenantOS Frontend Instructions

## UI screenshots are required after UI changes

Every coding session that changes the TenantOS frontend UI must refresh the
committed screenshot gallery before it finishes.

1. Finish the UI change.
2. Run the frontend checks: `npm test` and `npm run build` in `frontend/`.
3. Run the screenshot capture from `frontend/`:

   ```bash
   npm run ui:screenshots
   ```

4. Confirm that `docs/ui-screenshots/desktop/` and `docs/ui-screenshots/mobile/`
   contain the new PNG files, and that `docs/ui-screenshots/manifest.json` and
   `docs/ui-screenshots/index.html` were updated.
5. Inspect the generated screenshots for blank pages, loading states, broken
   layouts or horizontal overflow. Fix problems and run the command again.
6. Keep the screenshots and gallery in the change. Do not leave old screenshots
   in the repository.

For live regeneration while editing, use `npm run ui:screenshots:watch` from
`frontend/`. The watcher waits for edits to settle before it captures.

The gallery is at `docs/ui-screenshots/index.html`. It works when opened
directly from disk and needs no running app or backend.

The screenshot command builds with mock mode enabled, starts a local Vite
preview server, and uses Playwright Chromium. It does not need MongoDB or the
Express backend. Do not move screenshot-only auth or mock setup into
production code.
