# TenantOS Frontend Theme Refinement Audit

Date: 2026-12-28
Branch: `Nitesh`, HEAD `ae26039` (`feat(frontend): implement Day 2 granular RBAC role management`)
Scope: uncommitted theme refinement in the frontend working tree. Backend, database, API contracts and RBAC policy were not touched. Day 3 was not started.

## 1. Audit summary

The theme refinement was reviewed for code quality, light/dark contrast, theme switching, first paint, screenshot accuracy and regression risk. Nine defects were found in the refinement and fixed. All fixes are in the working tree and unstaged.

The final code passed every check run in this audit. No open defect remains in the audited scope. The audit does not claim full WCAG compliance or production readiness. See Section 9 for limits.

Evidence directory: `docs/TenantOS-Kit/evidence/upgrade/theme-refinement/`.

## 2. Code review and confirmed defects

| # | Defect (confirmed in the refinement) | Impact | Fix |
|---|---|---|---|
| 1 | 200 ms colour transitions applied to theme changes (`premium.css`). At 50 ms, body text contrast fell to 1.21–2.53 and active link contrast fell to 1.21–1.42. | Text became unreadable during every theme switch. | Colour transitions were removed. `ThemeContext` adds `:root.theme-switching` (all transitions disabled), applies the theme, forces a style flush with `void root.offsetWidth`, then removes the class. Colours snap. Hover and state transitions stay. |
| 2 | Pre-paint script set only `data-theme`. Before the CSS loaded, the root had no background colour. | A white frame could show before first paint on a dark reload. | `index.html` now sets `colorScheme`, root `backgroundColor` (`#080808` dark / `#eef3fa` light) and `theme-color` before CSS loads. `ThemeContext` applies the same values on every change. |
| 3 | Navy colour remained in the light overlay/scrim, auth panel tokens, mark background, shadows, favicon, auth and launcher glows. | Leftover navy clashed with the neutral palette. | Values were neutralised. The tenant accent glow stays on `.auth-aside`. |
| 4 | Primary button used a gradient. White text contrast was 3.44–3.83 on Acme, below 4.5:1. | Primary actions failed text contrast. | Buttons use solid `var(--tenant-primary)`. Premium keeps an explicit `:root[data-theme='dark'] .btn--primary` glow rule because `global.css` has a higher-specificity dark `box-shadow: none` reset; this is not a duplicate rule. |
| 5 | Light `--color-faint` and light `--color-border-strong` were too weak. | Faint text and control borders failed their targets. | Light `--color-faint` is `#586980`. `--color-border-strong` is `#77859a` light and `#737373` dark. |
| 6 | Brand Studio preview followed the app theme. Preview text contrast on the opposite theme was 1.01–1.04. Its contrast report used navy constants `#0d1729` / `#070d19`. | The dark preview could render light-theme colours, and reported contrast was wrong. | `.brand-preview { color: var(--color-text) }`; preview surfaces key on `[data-preview-theme='dark']` in `global.css` and `premium.css`; preview accent ink uses `--preview-accent-light/dark/ink`; Branding constants are `DARK_SURFACE='#141414'` and `DARK_PAGE='#080808'`. |
| 7 | Dark notification count badge text and notification pressed filter were too weak (4.49 / 4.35). | Badge and pressed filter failed contrast. | Badge text uses `var(--color-bg)`. Pressed filter uses `color-mix(in srgb, var(--tenant-primary) 12%, var(--color-bg-subtle))`. |
| 8 | Full-page screenshot capture did not reset scroll after page actions. Sticky topbar and "Skip to content" repeated mid-page on `usage-data` (tablet and mobile). | Gallery evidence was misleading. | `scripts/capture-ui-screenshots.mjs` scrolls to top before each full-page capture and waits 60 ms. Gallery was regenerated. |
| 9 | No explicit rule documents the disabled-control exemption. | Disabled controls (opacity 0.55) could be counted as text failures. | Disabled controls are excluded from the text target under the WCAG inactive-control exemption and reported separately. |

`.setup-checklist::before` uses a fixed premium gradient (`--tenant-primary` → `--color-electric-bright` → highlight). It was observed on Globex and left unchanged as out-of-scope decoration.

### Files changed for the fixes

Source (8 files, 289 insertions, 270 deletions):

- `frontend/src/styles/variables.css` — light/dark tokens.
- `frontend/src/styles/premium.css` — transition snap rule, primary button, preview themes, auth/launcher neutrals, notification states.
- `frontend/src/styles/global.css` — preview colour and preview-theme scoping.
- `frontend/src/contexts/ThemeContext.jsx` — snap logic, `colorScheme`, background and `theme-color` sync.
- `frontend/index.html` — pre-paint theme, background and `theme-color`; neutral favicon.
- `frontend/src/utils/branding.js` — Brand Studio contrast constants.
- `frontend/src/features/branding/pages/BrandingSettingsPage.jsx` — preview accent ink props.
- `frontend/scripts/capture-ui-screenshots.mjs` — scroll reset before full-page capture.

New verification files: `frontend/scripts/audit-theme-contrast.mjs`, `frontend/scripts/capture-theme-transitions.mjs`, `frontend/scripts/check-theme-refinement.mjs`, `frontend/scripts/capture-theme-evidence.mjs`, `frontend/tests/themeRefinement.test.jsx`.

## 3. Contrast measurements

Tool: `frontend/scripts/audit-theme-contrast.mjs` (Chromium 160.0.8195.19). Method: WCAG 2.x relative luminance from rendered computed colours; alpha compositing for translucent and glass surfaces; averaged gradient stops. Targets: 4.5:1 normal text, 3:1 large text and functional UI. Decorative, `aria-hidden`, hidden and disabled text are excluded.

Result: **0 failures**. `failureCount` = 0 in `contrast-audit.json`.

| Area | Scope | Failures | Lowest ratio |
|---|---|---|---|
| Token pairs | 172 pairs (43 pairs × 4 combos: Acme/Globex × light/dark) | 0 | Text minimum: Acme light 4.75, Globex light 4.66, Acme dark 5.17, Globex dark 5.47. Control border: 3.36 light, 3.19 dark (target 3.0). |
| Page scans | 20 scans (5 routes × 2 tenants × 2 themes), 2,568 text nodes | 0 | 4.66 (Globex light); Acme light 4.75/4.80/4.81, Acme dark 5.15–5.75; Globex dark 4.99–5.75. |
| Overlay scans | 16 overlays (account menu, notifications, command centre, invite dialog × 4 combos), 3,276 text nodes | 0 | ≥ 4.66 |
| State probes | Hover, focus, active, selected, tooltip, menus, dialog, inputs × 4 combos | 0 | Active nav 4.66; primary button 5.17; badge 6.31; tooltip text ≥ 16.42 (tooltip scan minimum 4.66 in context). |

Sidebar active link: 4.81 light / 6.27 dark. Body page title: 15.89 light / 18.74 dark. Breadcrumb: 5.95 light / 7.94 dark.

Tenants checked: Acme (`#2563eb` / `#38bdf8`) and Globex (`#0f766e` / `#14b8a6`), each in light and dark.

Forced colors (`forced-colors: emulated`): light and dark pass. Active link exposes `aria-current="page"`, font weight 700 and a 1px border; focus outline is solid 2px; no horizontal overflow; no errors.

`prefers-contrast: more`: emulation is supported. No dedicated rules exist, so user-agent and OS handling apply. No overflow. Palette checks were not weakened: `reference-lab/check-palette.mjs` still passes with the unchanged minimum **7.0047** (8 entries).

## 4. Theme transition evidence

Tool: `frontend/scripts/capture-theme-transitions.mjs`, viewport 1440×900. Evidence: `transitions.json`, `frames/**`, `sheets/*.png`.

### Light ↔ dark switch

- Frame times: 0, 50, 100, 200, 300 ms.
- Light to dark: one unique frame image across all times (sha256 prefix `a3026cb3`), frames identical, no layout shift, no paused transitions, 0 errors. Body background becomes `rgb(8, 8, 8)` at 0 ms.
- Dark to light: one unique frame image (sha256 prefix `fd8a8bba`), identical, no layout shift, 0 errors. Body background becomes `rgb(238, 243, 250)` at 0 ms.
- Geometry stable at every frame.
- No CSS transition is active on body, sidebar or topbar (`transitionDuration` 0s).

### Reload without flash

- Dark, JS delayed: 0/150/500 ms frames all show `data-theme="dark"`, `theme-color #080808`, html/body background `rgb(8, 8, 8)`. Loaded theme dark, sidebar `rgb(17, 17, 17)`.
- Dark, CSS delayed: 0/150/500 ms frames all show dark, `theme-color #080808`, `rgb(8, 8, 8)`. Sheet count 0 at 0 ms, 1 at 150/500 ms.
- Light, CSS delayed: 0/150/500 ms frames all show light, `theme-color #eef3fa`, `rgb(238, 243, 250)`. Sheet count 0 at 0 ms, 1 at 150/500 ms.

### Reduced motion

With `prefers-reduced-motion: reduce`: transition count 0, body/sidebar/topbar duration 0s, sidebar background changes instantly to `rgb(17, 17, 17)`, active contrast 6.27 at once. Screenshot: `frames/reduced-motion/after-300ms.png`.

### Captured contrast during and after switch

- Light: body 15.89, sidebar inactive 8.32, active 4.81, topbar title 17.76, breadcrumb 5.95, card title 18.19, stat label 8.31.
- Dark: body 18.74, sidebar inactive 12.53, active 6.27, topbar title 19.19, breadcrumb 7.94, card title 17.65, stat label 12.43.

Assertions in `transitions.json`: `transitionFramesIdentical`, `layoutStable`, `noThemeTransitions`, `reloadBackgroundsCorrect`, `reducedMotionInstant` all true; contrast threshold 4.5.

## 5. Gallery audit (114 images / 44 views)

Final capture: `docs/ui-screenshots/` — 114 images: desktop 43, tablet 35, mobile 36 across 44 views. `manifest.json` lists 44 pages, `failures: []`. `reference-lab/check-gallery.mjs` and `scripts/check-gallery.mjs` pass.

Contact sheets for the full review: `docs/TenantOS-Kit/evidence/upgrade/theme-refinement/gallery-audit/` — `desktop-01..05.png`, `tablet-01..04.png`, `mobile-01..04.png`.

Visual review result:

- All 44 views are consistent in light/dark, Acme/Globex and desktop/tablet/mobile.
- Brand Studio contrast swatches and previews are readable in both preview themes.
- Mobile dark and Globex teal views render correctly.
- One artifact was found and fixed: `usage-data` full-page captures at tablet and mobile were taken while scrolled, so the sticky topbar and skip link repeated mid-page. The capture script now resets scroll. The view was re-captured and checked clean at all three sizes.
- Focused before/after set `docs/ui-screenshots/theme-refinement/before` and `after` has 20 images each; the after set was regenerated with the final code.

## 6. Regression results

| Check | Result |
|---|---|
| `npm test` | Pass — 36 files, 387 tests |
| `npm run build` (production, restored) | Pass, no CSS warnings |
| `scripts/check-theme-refinement.mjs` | Pass — Chromium 160.0.8195.19, Firefox 162.0, WebKit 27.2 |
| `reference-lab/check-engines.mjs` | Pass — 6 engine/tenant combinations |
| `scripts/check-phase5-verification.mjs` | Pass — Chromium, Firefox, WebKit × tenants |
| `scripts/check-phase4-verification.mjs` | Pass |
| `reference-lab/audit-app.mjs` | Pass — 2 tenants, 5 routes, 4 widths, 0 errors |
| `reference-lab/check-palette.mjs` | Pass — minimum 7.0047, 8 entries, unchanged |
| `reference-lab/check-reflow.mjs` | Pass — 70 layouts |
| `scripts/check-workflows.mjs` | Pass |
| `scripts/check-auth-contract.mjs` | Pass |
| `scripts/check-cookie-session.mjs` | Pass |
| `scripts/check-live-boundary.mjs` | Pass on production bundle |
| `scripts/check-gallery.mjs` | Pass — 114 images, manifest, filters, lightbox |
| `reference-lab/audit-bundle.mjs` | Pass — production total 598,594 B |
| `git diff --check` | Exit 0 (LF/CRLF advisory warnings only) |

Unit tests counting: 35 files / 384 tests before the refinement; 36 files / 386 tests after the refinement; 36 files / 387 tests after the audit test (`tests/themeRefinement.test.jsx` has 3 tests, including the new Brand Studio contrast test).

Evidence JSON refreshed: `docs/TenantOS-Kit/evidence/application/{palette,phase5,production,run,theme-refinement}.json` and `docs/TenantOS-Kit/evidence/upgrade/theme-refinement/{contrast-audit,transitions}.json`.

## 7. Bundle comparison

Production build, compared with `production.json` at HEAD (`ae26039`):

| Asset | HEAD raw / gzip (B) | Final raw / gzip (B) | Change |
|---|---|---|---|
| Entry JS `index-*.js` | 303,009 / 95,235 | 303,316 / 95,315 | +307 raw / +80 gzip |
| Entry CSS `index-*.css` | 146,965 / 25,327 | 147,314 / 25,030 | +349 raw / −297 gzip |
| Audited production total | 597,868 | 598,594 | +726 raw |

No dependency was added. `NotificationCentre` stays a lazy chunk (4,556 B / 1,640 B gzip). The 20-image before/after evidence and the audit scripts are not part of the app bundle.

## 8. Working-tree status

- Branch `Nitesh`, HEAD `ae26039`. Nothing staged or committed. 139 entries: 128 modified, 11 untracked.
- No stage, commit, push, merge, stash, reset or branch switch. No Day 3 or pre-merge release-readiness work started.

Modified or new files:

Source and config (8): `frontend/index.html`, `frontend/scripts/capture-ui-screenshots.mjs`, `frontend/src/contexts/ThemeContext.jsx`, `frontend/src/features/branding/pages/BrandingSettingsPage.jsx`, `frontend/src/styles/global.css`, `frontend/src/styles/premium.css`, `frontend/src/styles/variables.css`, `frontend/src/utils/branding.js`.

New frontend files (5): `frontend/scripts/audit-theme-contrast.mjs`, `frontend/scripts/capture-theme-evidence.mjs`, `frontend/scripts/capture-theme-transitions.mjs`, `frontend/scripts/check-theme-refinement.mjs`, `frontend/tests/themeRefinement.test.jsx`.

Docs (3): `docs/FRONTEND_THEME_REFINEMENT_REPORT.md` (new, earlier refinement report), `docs/FRONTEND_THEME_REFINEMENT_AUDIT.md` (new, this file), `docs/FRONTEND_THEME_REFINEMENT_TEST_MATRIX.md` (new).

Evidence JSON (5 modified, 1 new): `docs/TenantOS-Kit/evidence/application/palette.json`, `phase5.json`, `production.json`, `run.json`, `theme-refinement.json` (new).

Theme audit evidence (new directory): `docs/TenantOS-Kit/evidence/upgrade/theme-refinement/` — `contrast-audit.json`, `transitions.json`, `sheets/` (5 PNG), `forced-colors/` (5 PNG), `frames/` (6 folders, 25 PNG), `gallery-audit/` (13 PNG contact sheets).

Gallery screenshots (114 modified PNG + index): `docs/ui-screenshots/desktop/` (43), `tablet/` (35), `mobile/` (36), plus `docs/ui-screenshots/manifest.json` and `docs/ui-screenshots/index.html`. New `docs/ui-screenshots/theme-refinement/{before,after}/` (20 PNG each).

`frames/` has 6 subfolders (`light-to-dark`, `dark-to-light`, `reload-dark-js-delayed`, `reload-dark-css-delayed`, `reload-light-css-delayed`, `reduced-motion`).

## 9. Limitations

- This is not a full WCAG compliance audit. It checks measured colour pairs, rendered text scans and selected functional states in Chromium only.
- No screen-reader speech test, native OS high-contrast mode test or physical-device test was run.
- `prefers-contrast: more` has no dedicated rules; only OS and browser handling apply.
- Forced colors was tested with browser emulation, which is not the same as a native high-contrast theme.
- Contrast was measured in Chromium. Firefox and WebKit passed functional theme checks but were not part of the full contrast scan.
- `scripts/check-integrated-auth.mjs` was not run because it needs a disposable test deployment and credentials.
- Phase 6 multi-tab check (`scripts/check-phase6-multitab.mjs`) was not run; no multi-tab behaviour changed.
- Mock/fixture data was used; no backend was needed or started.
- The theme preference stays per browser origin (`tenantos.theme`), as before.
