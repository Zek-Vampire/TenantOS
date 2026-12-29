# TenantOS — Advanced Scroll Motion Report

Date: 2026-12-29  
Branch: `Nitesh` (HEAD: `7656d63`)  
Scope: Member 3 — Frontend scroll-driven motion enhancement (no UI redesign, no backend/database changes, no commits/pushes)

## 1. Implementation summary

Extended TenantOS's existing Phase 2.5 motion layer with a lightweight, zero-dependency scroll-driven motion system built strictly on CSS transforms, `IntersectionObserver`, `ResizeObserver`, passive scroll listeners, and `requestAnimationFrame`:

- **`frontend/src/hooks/useScrollReveal.js`** — Reusable scroll-reveal engine exporting:
  - `isReducedMotionPreferred()` and `useReducedMotion()` honoring **both** OS `prefers-reduced-motion: reduce` and TenantOS personal preference (`:root[data-motion='reduce']` managed by `PreferencesContext`, tracked live via `MutationObserver`).
  - `useScrollReveal(options)` for single-element reveals with immediate above-the-fold detection, once-per-mount unobservation, missing-`IntersectionObserver` fallback, and keyboard `focusin` safeguard.
  - `useScrollRevealScope(containerRef, options)` mounted in `AppShell` on `#workspace-content` (keyed by `location.pathname`) to arm `[data-scroll-reveal]` descendants without altering DOM hierarchy or breaking grid/flex selectors, discover async-loaded sections via a scoped `MutationObserver`, immediately promote focused elements and their ancestors (`data-reveal-instant="true"`), and sweep skipped elements on scroll/Back-Forward restoration using an rAF-throttled passive listener.
- **`frontend/src/hooks/useScrollProgress.js`** — Scroll-linked progress hook with pure `calculateScrollProgress()` helper, passive scroll listener, `ResizeObserver` recalculation for dynamic content height changes, and `MutationObserver` route-settle synchronization. Writes `transform: scaleX(...)` and `data-scrollable` directly to DOM refs with **zero React state updates per scroll frame**.
- **`frontend/src/components/ScrollProgress.jsx`** — Minimal 2px tenant-accent gradient bar mounted at the bottom edge of the sticky `.app-topbar`. Automatically hides when a page is non-scrollable (`data-scrollable="false"`) and under reduced motion. No percentage text or decorative chrome.
- **`frontend/src/styles/scroll-motion.css`** — Isolated scroll-motion stylesheet loaded after `premium.css` (leaving `variables.css`, `global.css`, `premium.css`, and `index.html` untouched so all theme-refinement and contrast invariants remain intact).

No production dependency was added. No backend, auth, RBAC, tenant-isolation, or live-boundary contract was modified.

## 2. Original versus new behavior

| Area | Before (Phase 2.5) | After (Scroll Motion) |
|---|---|---|
| Below-the-fold reveals | Load-time CSS animations (`phase-rise`) ran immediately on mount, even off-screen | `IntersectionObserver`-driven reveal triggers only as sections enter the viewport; above-the-fold content remains immediately usable |
| Dashboard choreography | Uniform stack rise (`0/65ms`) | Coordinated left/right column offsets (`-16px` / `+16px` on desktop, `0px` on mobile) with staggered sequential entrances for insights, health items, launch checklist items, activity groups, and quick actions |
| Scroll progress indicator | None | 2px tenant-accent gradient progress bar below sticky topbar (`0%` → `100%`), reverses naturally on upward scroll, hides on non-scrollable views and under reduced motion |
| Reverse scrolling | N/A | Previously revealed elements remain `visible` (`opacity: 1`); observers unobserve after first reveal; zero flickering or replay |
| Keyboard focus on off-screen card | Could focus mid-animation | Capturing `focusin` promotes the target and any pending ancestor immediately to `opacity: 1` with `0ms` transition delay |
| Reduced motion | CSS `@media (prefers-reduced-motion: reduce)` and `:root[data-motion='reduce']` disabled CSS animations/transitions | Extended to `useScrollReveal`, `useScrollRevealScope`, `useScrollProgress`, and `scroll-motion.css`: observers are skipped, progress bar hides (`display: none`), and pending elements promote immediately when preference toggles |
| Users table rows | `row-in` staggered animation on rows | Disabled per-row animation inside `.users-card .table tbody tr`; only container card, toolbar, and pagination reveal |
| Sticky shell | Sticky sidebar & topbar | Unchanged (`topbarTop: 0`, `sidebarTop: 0` verified across scroll positions); `overflow-x: clip` applied to `.app-main` to keep horizontal offsets from creating overflow without breaking `position: sticky` |

## 3. Animation parameters

| Parameter | Desktop / Laptop | Mobile (`<= 760px`) |
|---|---|---|
| Easing | `cubic-bezier(0.16, 1, 0.3, 1)` | `cubic-bezier(0.16, 1, 0.3, 1)` |
| Section duration (`up`) | `560ms` | `460ms` |
| Column duration (`left` / `right`) | `600ms` | `480ms` |
| Nested item duration (`item`) | `500ms` | `420ms` |
| Stagger step (`--scroll-reveal-stagger`) | `75ms` (index capped at `6`) | `45ms` (index capped at `6`) |
| Vertical offset (`up` / `left` / `right`) | `28px` | `18px` |
| Nested item vertical offset | `20px` | `14px` |
| Alternating horizontal offset (`left` / `right`) | `16px` (`-16px` left, `+16px` right) | `0px` (vertical only) |
| Initial scale | `0.97` (`0.975` nested items) | `0.985` |
| Final state | `opacity: 1; transform: translate3d(0, 0, 0) scale(1)` | Same |
| `will-change` | Applied only while `data-reveal-state='pending'` | Same (never permanent) |

## 4. Files changed

### New files
- `frontend/src/hooks/useScrollReveal.js`
- `frontend/src/hooks/useScrollProgress.js`
- `frontend/src/components/ScrollProgress.jsx`
- `frontend/src/styles/scroll-motion.css`
- `frontend/tests/scrollMotion.test.jsx`
- `frontend/scripts/capture-scroll-motion.mjs`
- `docs/FRONTEND_SCROLL_MOTION_REPORT.md`

### Modified files
- `frontend/src/main.jsx` — imports `./styles/scroll-motion.css` after `premium.css`.
- `frontend/src/components/AppShell.jsx` — attaches `contentRef` and `useScrollRevealScope(contentRef, { routeKey: location.pathname })`.
- `frontend/src/components/Topbar.jsx` — renders `<ScrollProgress routeKey={pathname} />` along the bottom edge of `.app-topbar`.
- `frontend/src/features/dashboard/pages/DashboardPage.jsx` — left/right column reveals on main/side widgets, `item` reveals on activity groups and quick actions, `up` on live `AccountOverview` card.
- `frontend/src/features/dashboard/components/InsightsPanel.jsx` — sequential `item` reveals on `.insight` cards.
- `frontend/src/features/dashboard/components/WorkspaceHealth.jsx` — sequential `item` reveals on `.health-item` entries.
- `frontend/src/features/dashboard/components/SetupChecklist.jsx` — `right` reveal on card, sequential `item` reveals on `.setup-item` rows.
- `frontend/src/features/roles/pages/RolesPage.jsx` — `left` reveal on `.role-list`.
- `frontend/src/features/roles/components/RoleEditor.jsx` — `right` reveal on `.role-editor`.
- `frontend/src/features/permissions/components/PermissionSelector.jsx` — sequential `item` reveals on `.permission-group` fieldsets.
- `frontend/src/features/billing/pages/BillingPage.jsx` — `up` reveal on `.subscription-card`, staggered `item` reveals on `.info-tile` cards.
- `frontend/src/features/billing/components/UsageMetrics.jsx` — `up` on `.usage-card` and `.usage-charts`, `item` on `.meter-panel` summaries.
- `frontend/src/features/billing/components/UsageReport.jsx` — `up` on `.report-card`.
- `frontend/src/features/branding/pages/BrandingSettingsPage.jsx` — `left` on `.brand-form`, `right` on `.brand-preview-card`, `up` on `.brand-contrast`.
- `frontend/src/features/branding/components/FeatureFlagsPanel.jsx` — `right` on panel card, staggered `item` reveals on `.flag` rows.
- `frontend/src/features/users/pages/UsersPage.jsx` — `up` on `.users-card` and `.pagination`, `item` on `.table-toolbar`; no reveal attributes or row animations on `tbody tr`.

### Refreshed generated artifacts
- `docs/ui-screenshots/` — full 114-image gallery across 44 views (`desktop/`, `tablet/`, `mobile/`, `manifest.json`, `index.html`).
- `docs/TenantOS-Kit/evidence/application/production.json` — updated by `reference-lab/audit-bundle.mjs`.
- `docs/TenantOS-Kit/evidence/scroll-motion/` — before/after screenshots, `telemetry.json`, `before-production.json`, and `scroll-motion-demo.webm`.

## 5. Accessibility considerations

- **Safe-by-default visibility:** CSS only hides elements once JS explicitly sets `data-reveal-state="pending"`. If JavaScript or `IntersectionObserver` fails, all content remains at `opacity: 1` and `transform: none`.
- **Dual reduced-motion support:** Both OS `@media (prefers-reduced-motion: reduce)` and TenantOS's personal `:root[data-motion='reduce']` preference immediately reveal all content, skip observer arming, disable all reveal transforms/delays, and hide `.scroll-progress`.
- **Keyboard focus safety:** Capturing `focusin` inside `useScrollRevealScope` and `useScrollReveal` immediately promotes any pending target and its ancestors to `visible` with `data-reveal-instant="true"` (`0ms` delay) so focused controls are never invisible.
- **Screen readers & semantics:** DOM hierarchy, headings, labels, checkboxes, focus management, and semantic markup are unchanged. `.scroll-progress` has `aria-hidden="true"`.
- **No scroll hijacking:** Native browser scrolling, touch gestures, mobile drawer behavior, and browser Back/Forward scroll restoration are preserved.
- **Contrast preserved:** Existing palette and contrast checks still pass at a `7.0047:1` minimum sampled ratio.

## 6. Test results

All checks below ran after the final source edit:

| Check | Command | Result |
|---|---|---|
| Unit & regression tests | `npx vitest run` | **PASS** — 37 test files, 396 tests, 0 failed (includes 9 new tests in `tests/scrollMotion.test.jsx`) |
| Production build | `npm run build` | **PASS** — 133 modules, built cleanly (final production output restored) |
| Bundle audit | `node reference-lab/audit-bundle.mjs` | **PASS** — no studio markers, wasm, webm, or glb in production `dist/` |
| Live boundary check | `node scripts/check-live-boundary.mjs` | **PASS** — synthetic tenant verified, pending sign-in disabled, no protected/auth calls |
| Auth contract check | `node scripts/check-auth-contract.mjs` | **PASS** — intercepted login, retry, profile, denial, expiry, logout, and workspace errors |
| UI screenshot gallery | `npm run ui:screenshots` | **PASS** — 114 images across 44 views, 0 failures, 7 responsive widths checked for overflow |
| Offline gallery audit | `node scripts/check-gallery.mjs` | **PASS** — 114 offline images, manifest, filters, and lightbox |
| Application audit | `node reference-lab/audit-app.mjs` | **PASS** — two tenants, five routes, four widths, filter and draft recovery |
| Palette & contrast audit | `node reference-lab/check-palette.mjs` | **PASS** — minimum sampled contrast `7.0047` |
| Responsive reflow audit | `node reference-lab/check-reflow.mjs` | **PASS** — 70 layouts |
| Workflow checks | `node scripts/check-workflows.mjs` | **PASS** — launcher, invalid workspace, Acme & Globex query/host, membership, roles, chart, settings, theme, nav, denial, and history |
| Cross-browser engine suite | `node reference-lab/check-engines.mjs` | **PASS** — Chromium, Firefox, and WebKit each passed for both Acme and Globex |
| Live scroll motion script | `node scripts/capture-scroll-motion.mjs` | **PASS** — Chromium (light, dark, mobile, reduced motion), WebM video recorded; Firefox motion probe PASS; WebKit instant-jump probe needed longer settle window (see Section 7) |

## 7. Cross-browser results

| Engine | `check-engines.mjs` (Acme & Globex, 8 widths, light & dark) | Live scroll motion probe |
|---|---|---|
| Chromium `160.0.8195.19` | **PASS** (Acme & Globex) | **PASS** — `scaleX: 0 → 0.5502 → 1 → 0`, `29/29` revealed, `0` pending, `0` hidden, `topbarTop: 0`, `sidebarTop: 0`, `overflowX: 0` |
| Firefox `162.0` | **PASS** (Acme & Globex) | **PASS** — `scaleX: 0 → 1`, `29/29` revealed, `0` pending, `0` hidden, `topbarTop: 0`, `sidebarTop: 0`, `overflowX: 0` |
| WebKit `27.2` | **PASS** (Acme & Globex) | **PASS** (after transition settle wait of `1300ms`; at `700ms` after instant jump to bottom, staggered fade was still in progress) — `scaleX: 0 → 1`, `29/29` revealed, `0` pending, `0` hidden, `topbarTop: 0`, `sidebarTop: 0`, `overflowX: 0` |

Note: Inside the restricted sandbox environment, Firefox could not launch; running outside the sandbox verified Firefox `162.0` cleanly.

## 8. Bundle-size comparison

Measured from `docs/TenantOS-Kit/evidence/scroll-motion/before-production.json` vs `docs/TenantOS-Kit/evidence/application/production.json` (both built with production settings, mock mode off):

| Asset | Before | After | Delta |
|---|---:|---:|---:|
| Total listed assets | 598,594 B | 610,728 B | **+12,134 B (+2.03%)** |
| Entry JS (`index-*.js`) | 303,316 B / 95,315 gzip | 309,642 B / 97,351 gzip | **+6,326 B / +2,036 gzip** |
| CSS (`index-*.css`) | 147,314 B / 25,030 gzip | 151,473 B / 25,648 gzip | **+4,159 B / +618 gzip** |
| Modules | 129 | 133 | +4 |
| New npm dependencies | — | 0 | 0 |

## 9. Performance findings

- **Zero per-scroll React re-renders:** `useScrollProgress` updates `style.transform` and `dataset.scrollable` directly via DOM refs inside a single `requestAnimationFrame` callback attached to a `{ passive: true }` listener.
- **No permanent GPU layers:** `will-change: opacity, transform` is applied solely while an element has `data-reveal-state="pending"` and removed immediately upon reveal.
- **Smooth step telemetry (Chromium):** Gradual scroll steps (`40ms` target interval) completed cleanly at `45–57ms` per Playwright step (`[57, 48, 47, 46, 47, 46, 45, 47, 47, 47, 47, 47, 46, 47]`), with zero page errors and zero horizontal overflow.
- **Users table protection:** Verified `rowRevealAttrs: 0` and `rowAnimationName: "none"` on `.users-card .table tbody tr`.
- **Full cleanup:** Observers (`IntersectionObserver`, `MutationObserver`, `ResizeObserver`), rAF handles, and event listeners are disconnected on route change and unmount.
- No production LCP/INP field telemetry or hardware-device frame trace was captured in this environment.

## 10. Screenshot and video evidence

All visual artifacts are stored outside `frontend/src/`:

- **Video demo (playable WebM, 5,038,280 bytes):**  
  `docs/TenantOS-Kit/evidence/scroll-motion/scroll-motion-demo.webm`  
  Covers: (1) Dashboard top in dark mode, (2) gradual downward scrolling, (3) sequential card entrances, (4) insights & launch checklist reveals, (5) recent activity reveal, (6) scroll progress reaching 100%, (7) upward scrolling without replaying animations, (8) Roles & permissions scroll motion, (9) light-theme scrolling, and (10) reduced-motion toggle (`data-motion="reduce"`).
- **After screenshots (`docs/TenantOS-Kit/evidence/scroll-motion/after/`):**
  - `dashboard-top.png` (progress 0%, above-the-fold ready)
  - `dashboard-light.png` (mid-scroll light mode, progress ~55%)
  - `dashboard-dark.png` (mid-scroll dark mode, progress ~45%)
  - `dashboard-bottom.png` (bottom of dashboard, progress 100%, all 29/29 revealed)
  - `roles.png` (scrolled Roles & permissions, dark mode)
  - `billing.png` (scrolled Billing & usage, light mode)
  - `branding.png` (Branding settings, live preview & contrast feedback)
  - `mobile-dashboard.png` (390×844 mobile scrolled, `overflowX: 0`)
  - `reduced-motion.png` (progress bar hidden, all content immediately visible)
- **Before baselines (`docs/TenantOS-Kit/evidence/scroll-motion/before/`):**
  - `dashboard.png`, `dashboard-dark.png`, `roles.png`, `billing.png`, `branding.png`, `mobile-dashboard.png`
- **Telemetry JSON:** `docs/TenantOS-Kit/evidence/scroll-motion/telemetry.json`
- **Refreshed gallery (114 PNGs):** `docs/ui-screenshots/index.html`

Visually inspected: all 9 `after/` captures plus refreshed gallery captures `docs/ui-screenshots/desktop/dashboard.png`, `desktop/dashboard-dark.png`, and `mobile/dashboard.png`.

## 11. Known limitations

- **No video file conversion to MP4:** Environment uses Playwright Chromium WebM recording (`scroll-motion-demo.webm`), which is directly playable in modern browsers and players without ffmpeg transcoding.
- **Instant jump vs gradual scroll in WebKit:** When jumping programmatically from `scrollY=0` to the very bottom, staggered elements with up to `450ms` delay + `560–600ms` transition take ~`1.05s` to finish fading in (verified fully visible at `1300ms`). Normal human scrolling feels immediate because elements begin transitioning as soon as they cross the viewport edge.
- **Reduced-motion attribute note:** Under `reducedMotion: 'reduce'`, `useScrollRevealScope` promotes initial targets and relies on `scroll-motion.css` (`opacity: 1 !important; transform: none !important; transition: none !important;`) for any async-loaded elements mounted afterward; `telemetry.json` confirms `pending: 0` and `opacityZero: 0`.
- **Unverified outside this session:** Real physical touch devices, screen-reader speech announcements, native browser zoom, live backend integration gates, and pending Day 3 tasks were not claimed or altered.
- **Pre-existing dirty files:** The working tree already contained untracked evidence files under `docs/TenantOS-Kit/evidence/`; no staging, committing, pushing, resetting, stashing, or branch switching was performed.

## 12. Git working-tree status

Branch: `Nitesh...origin/Nitesh` (no commits or staging performed).

Modified tracked files:
- `docs/ui-screenshots/index.html`
- `docs/ui-screenshots/manifest.json`
- `frontend/src/main.jsx`
- `frontend/src/components/AppShell.jsx`
- `frontend/src/components/Topbar.jsx`
- `frontend/src/features/dashboard/pages/DashboardPage.jsx`
- `frontend/src/features/dashboard/components/InsightsPanel.jsx`
- `frontend/src/features/dashboard/components/WorkspaceHealth.jsx`
- `frontend/src/features/dashboard/components/SetupChecklist.jsx`
- `frontend/src/features/roles/pages/RolesPage.jsx`
- `frontend/src/features/roles/components/RoleEditor.jsx`
- `frontend/src/features/permissions/components/PermissionSelector.jsx`
- `frontend/src/features/billing/pages/BillingPage.jsx`
- `frontend/src/features/billing/components/UsageMetrics.jsx`
- `frontend/src/features/billing/components/UsageReport.jsx`
- `frontend/src/features/branding/pages/BrandingSettingsPage.jsx`
- `frontend/src/features/branding/components/FeatureFlagsPanel.jsx`
- `frontend/src/features/users/pages/UsersPage.jsx`

New untracked task files:
- `frontend/src/hooks/useScrollReveal.js`
- `frontend/src/hooks/useScrollProgress.js`
- `frontend/src/components/ScrollProgress.jsx`
- `frontend/src/styles/scroll-motion.css`
- `frontend/tests/scrollMotion.test.jsx`
- `frontend/scripts/capture-scroll-motion.mjs`
- `docs/FRONTEND_SCROLL_MOTION_REPORT.md`
- `docs/TenantOS-Kit/evidence/scroll-motion/`

Outstanding integration and release gates remain unchanged and were not marked complete.
