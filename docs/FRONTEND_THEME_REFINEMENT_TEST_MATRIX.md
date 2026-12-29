# TenantOS Frontend Theme Refinement Test Matrix

Date: 2026-12-28
Branch: `Nitesh`, HEAD `ae26039`
Companion: `docs/FRONTEND_THEME_REFINEMENT_AUDIT.md`
Machine: Windows, Git Bash; Node and npm in `frontend/`.

## 1. Test command matrix

All commands were run from `frontend/` unless shown otherwise. All passed on the final working tree.

| ID | Check | Command | Scope | Expected | Result | Evidence |
|---|---|---|---|---|---|---|
| T1 | Unit tests | `npm test` | 36 files, 387 tests | Pass | Pass | Terminal output |
| T2 | Production build | `npm run build` | App bundle | Pass, no CSS warnings | Pass | `docs/TenantOS-Kit/evidence/application/production.json` |
| T3 | Theme refinement browser check | `node scripts/check-theme-refinement.mjs` | Chromium 160.0.8195.19, Firefox 162.0, WebKit 27.2 | Pass × 3 engines | Pass | `docs/TenantOS-Kit/evidence/application/theme-refinement.json` |
| T4 | Contrast audit | `node scripts/audit-theme-contrast.mjs` | Chromium; tokens, pages, overlays, states, forced colors | 0 failures | Pass — 0 failures | `docs/TenantOS-Kit/evidence/upgrade/theme-refinement/contrast-audit.json`, `forced-colors/*.png` |
| T5 | Theme transition capture | `node scripts/capture-theme-transitions.mjs` | Chromium; switch, reload, reduced motion | All assertions true | Pass | `.../theme-refinement/transitions.json`, `frames/**`, `sheets/*.png` |
| T6 | Engine matrix | `node reference-lab/check-engines.mjs` | 6 engine/tenant combos | Pass | Pass | `docs/TenantOS-Kit/evidence/application/engines.json` |
| T7 | Phase 5 verification | `node scripts/check-phase5-verification.mjs` | Chromium, Firefox, WebKit × tenants | Pass | Pass | `docs/TenantOS-Kit/evidence/application/phase5.json` |
| T8 | Phase 4 verification | `node scripts/check-phase4-verification.mjs` | Analytics, CSV, preferences, notifications | Pass | Pass | `docs/TenantOS-Kit/evidence/application/phase4.json` |
| T9 | App audit | `node reference-lab/audit-app.mjs` | 2 tenants, 5 routes, 4 widths | Pass, 0 errors | Pass | `docs/TenantOS-Kit/evidence/application/run.json` |
| T10 | Palette check | `node reference-lab/check-palette.mjs` | 8 entries | Pass; min not lower than 7.0047 | Pass — 7.004729208035935 | `docs/TenantOS-Kit/evidence/application/palette.json` |
| T11 | Reflow check | `node reference-lab/check-reflow.mjs` | 70 layouts | Pass | Pass | Terminal output |
| T12 | Workflow check | `node scripts/check-workflows.mjs` | Launcher, tenants, roles, theme, denial, history | Pass | Pass | Terminal output |
| T13 | Auth contract | `node scripts/check-auth-contract.mjs` | Auth request/response contract | Pass | Pass | Terminal output |
| T14 | Cookie session | `node scripts/check-cookie-session.mjs` | Session cookie handling | Pass | Pass | Terminal output |
| T15 | Live boundary | `node scripts/check-live-boundary.mjs` | Production bundle | Pass | Pass | Terminal output |
| T16 | Bundle audit | `node reference-lab/audit-bundle.mjs` | Production bundle | Pass | Pass — 598,594 B | `docs/TenantOS-Kit/evidence/application/production.json` |
| T17 | Gallery check | `node scripts/check-gallery.mjs` | 114 images, manifest, filters, lightbox | Pass | Pass | `docs/ui-screenshots/manifest.json` |
| T18 | Whitespace check | `git diff --check` (repo root) | All diffs | Exit 0 | Exit 0, LF/CRLF advisory warnings only | Terminal output |

Build modes: `audit-bundle.mjs` and `check-live-boundary.mjs` use the production build (`npm run build`). Mock-dependent checks use a mock build (`VITE_USE_MOCKS=true VITE_ENABLE_DEMO_TOOLS=true VITE_DEMO_TENANTS=acme,globex VITE_APP_BASE_DOMAIN=tenantos.local`). The production build was restored after verification: entry JS `index-BoKUkKZR.js` 303,316 B / 95,315 B gzip; CSS `index-3swynyL3.css` 147,314 B / 25,030 B gzip; total 598,594 B.

## 2. Unit test matrix

`frontend/tests/themeRefinement.test.jsx` — 3 tests in `describe('theme refinement and adaptive navigation')`:

| Test | Checks |
|---|---|
| `switches theme, updates the browser theme colour and persists the tenantos.theme key` | Toggle sets `data-theme`, `theme-color` and `localStorage`, and restores from storage. |
| `uses a neutral black dark palette and theme-adaptive navigation chrome tokens` | Neutral dark values, adaptive chrome tokens, no old navy sidebar values. |
| `reports Brand Studio contrast against the neutral dark surfaces, not the old navy values` | Brand Studio contrast report uses `#141414` / `#080808`. |

Counts: 35 files / 384 tests before refinement; 36 files / 386 after refinement; 36 files / 387 after the audit test.

## 3. Contrast matrix

Targets: 4.5:1 normal text; 3:1 large text and functional UI; disabled controls excluded (inactive-control exemption, opacity 0.55) and reported separately.

| Surface group | Light Acme | Light Globex | Dark Acme | Dark Globex | Target | Result |
|---|---|---|---|---|---|---|
| Token pairs (43 each) | min text 4.75, border 3.36 | min text 4.66, border 3.36 | min text 5.17, border 3.19 | min text 5.47, border 3.19 | 4.5 text / 3.0 UI | Pass |
| Page scans (5 routes) | 4.80–4.81 | 4.66 | 5.15–5.75 | 4.99–5.75 | 4.5 | Pass |
| Overlay scans (4 overlays) | 4.81 | 4.66 | 5.17 | 5.27 | 4.5 | Pass |
| Sidebar active link | 4.81 | 4.66 | 6.27 | 6.31 | 4.5 | Pass |
| Primary button | 5.17 | 5.47 | 5.17 | 5.47 | 4.5 | Pass |
| Tooltip text | ≥ 16.42 | ≥ 16.42 | ≥ 16.42 | ≥ 16.42 | 4.5 | Pass |
| Notification badge | 6.31 | 6.31 | 7.24 | 7.24 | 4.5 | Pass |
| Input placeholder | 5.57–5.60 | 5.57–5.60 | 5.27–5.73 | 5.27–5.73 | 4.5 | Pass |
| Forced colors | active, border, weight, focus, overflow 0 | same | same | same | Functional cues stay visible | Pass |
| `prefers-contrast: more` | emulation supported; no dedicated rules | same | same | same | — | Observed, no overflow |

Page totals: 20 scans, 2,568 text nodes, 0 failures. Overlay totals: 16 scans, 3,276 text nodes, 0 failures. Token totals: 172 pairs, 0 failures.

## 4. Theme transition matrix

| Case | Times checked | Observed | Result |
|---|---|---|---|
| Light to dark | 0, 50, 100, 200, 300 ms | 1 unique image, identical frames, layout stable, paused transitions 0, errors 0, body `rgb(8, 8, 8)` at 0 ms | Pass |
| Dark to light | 0, 50, 100, 200, 300 ms | 1 unique image, identical frames, layout stable, paused transitions 0, errors 0, body `rgb(238, 243, 250)` at 0 ms | Pass |
| Reload dark, JS delayed | 0, 150, 500 ms | `data-theme=dark`, meta `#080808`, html/body `rgb(8, 8, 8)` at all times | Pass |
| Reload dark, CSS delayed | 0, 150, 500 ms | `data-theme=dark`, meta `#080808`, `rgb(8, 8, 8)` with 0 and 1 stylesheet | Pass |
| Reload light, CSS delayed | 0, 150, 500 ms | `data-theme=light`, meta `#eef3fa`, `rgb(238, 243, 250)` with 0 and 1 stylesheet | Pass |
| Reduced motion | Immediate and 300 ms | 0 transitions, 0s durations, sidebar `rgb(17, 17, 17)` at once, active contrast 6.27 | Pass |

Before/after defect measurement: original 200 ms transitions gave body text contrast 1.21–2.53 and active link 1.21–1.42 at 50 ms. Final: no transition frames exist; all frames identical.

Evidence: `transitions.json`, `frames/**`, `sheets/light-to-dark.png`, `sheets/dark-to-light.png`, `sheets/reload-dark-js-delayed.png`, `sheets/reload-dark-css-delayed.png`, `sheets/reload-light-css-delayed.png`.

## 5. Page-by-page screenshot audit

Gallery: `docs/ui-screenshots/` — 114 images: desktop 43, tablet 35, mobile 36. 44 views. Manifest failures: none. Contact sheets: `docs/TenantOS-Kit/evidence/upgrade/theme-refinement/gallery-audit/` (desktop 5, tablet 4, mobile 4).

| View group | Views | Result | Notes |
|---|---|---|---|
| Workspace launcher | 1 | Pass | Light and dark launcher, theme toggle, neutral surfaces. |
| Auth (login, tenant login, validation, denied) | 4+ | Pass | Neutral auth panel, tenant accent glow only on `.auth-aside`. |
| Dashboard (default, dark, week, layout, Globex) | 5+ | Pass | Sidebar active state, cards, chart tooltip, skip link once. |
| Users (list, empty, loading, recovery, dark, invite) | 6+ | Pass | Table, filters, dialog, disabled states. |
| Roles (list, dark, editor, permissions) | 4+ | Pass | Role editor actions, primary and secondary buttons. |
| Branding / Brand Studio (light, dark, Globex, preview mobile, preview sign-in dark, unsaved, validation) | 7+ | Pass | Preview independent of app theme; swatches and previews readable. |
| Billing / usage (default, dark, denied) | 3+ | Pass | Usage table, CSV actions, plan cards. |
| Additional pages (help, preferences, feature flags, notifications, guided tour, account menu, mobile nav) | 10+ | Pass | Overlays, tooltips, unread and empty states. |
| `usage-data` full-page captures | 1 × 3 sizes | Fixed and re-captured | Pre-audit shows repeated sticky topbar and skip link; final captures are clean at all three sizes. |

All 44 views were inspected in light and dark and with Acme and Globex where the view supports them. No colour or contrast defect remains in the final images.

Focused before/after evidence: `docs/ui-screenshots/theme-refinement/before/` and `after/`, 20 images each, regenerated with final code.

## 6. Functional theme checks (T3)

`scripts/check-theme-refinement.mjs` passed in Chromium, Firefox and WebKit:

1. Light sidebar is white; topbar is light and neutral.
2. Dark sidebar is `rgb(17, 17, 17)`; page is `rgb(8, 8, 8)`; menus are neutral dark; text is light.
3. Topbar follows theme on desktop and mobile.
4. Theme and chrome persist after reload and same-origin workspace switch.
5. Collapsed desktop sidebar works in both themes.
6. Mobile drawer follows theme; no horizontal overflow at 320–1440 px on dashboard, users, roles, settings and billing in both themes.
7. Roles and Permissions workflow still works: select Billing Manager, tick a permission, see unsaved changes, cancel and clear.
8. Brand Studio light and dark previews switch independently and use the expected backgrounds.
9. Account menu and notification centre are neutral dark and readable.
10. Reduced motion disables colour transitions.

## 7. Not run

| Check | Reason |
|---|---|
| `scripts/check-integrated-auth.mjs` | Needs a disposable test deployment and loopback credentials. |
| `scripts/check-phase6-multitab.mjs` | Not run; no multi-tab behaviour changed in this refinement. |
| Full screen-reader, native high-contrast and physical-device tests | Out of scope for this audit; not available in this environment. |
| Contrast scan in Firefox and WebKit | Full scan ran in Chromium only; functional checks passed in all three engines. |
