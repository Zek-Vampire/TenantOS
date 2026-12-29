# TenantOS Phase 2.5 — premium visual and motion polish report

Date: 2026-12-26  
Starting point: saved Phase 1 gallery from the start of this pass  
Source head: `be38c8d` (`feat(ui): refine frontend animations, navigation and interactive experience`)  
Earlier report: [FRONTEND_UPGRADE_REPORT.md](FRONTEND_UPGRADE_REPORT.md)

This pass built on the Phase 1 upgrade. It did not rewrite pages, change API or auth contracts, alter permission logic, add backend behavior, or touch Reference Studio. The work adds visible and interactive polish across every major route, with matching light, dark and mobile states.

## 1. Implemented polish

| Requested area | Implementation | Where | Motion safety |
|---|---|---|---|
| 1. Animated gradient accents | Primary buttons shift a three-stop brand gradient on hover; the page-header hairline sweeps in on entry; the workspace switch control and active navigation marker use animated gradients. | `premium.css`, `quickJump.css`, `Sidebar.jsx` | Hover/state transitions or one-shot entrances only. No endless decorative loop. |
| 2. Refined glass surfaces | Topbar uses translucent glass (`blur(22px)`); setup checklist, role list and brand preview card use lighter glass cards; dialogs, command palette and their backdrops blur the page; launcher panel uses a lit glass surface. | `premium.css`, `quickJump.css` | Static surfaces; no scroll listeners. |
| 3. Staggered dashboard entrances | Stats enter at 0/25/50/75 ms; dashboard stacks enter at 0/65 ms; page header, page cards, settings columns, role split, auth feature rows and launcher cards also enter in order. | `premium.css` | Durations 480–620 ms. Delays stay at or below 80 ms. |
| 4. Interactive card hover effects | Stat cards follow the pointer with a soft spotlight, show an inset top accent and lift the icon. Launcher cards lift with a brand glow, mark tilt and arrow badge shift. Quick actions, setup rows and role items slide slightly; table rows show a left accent; billing info tiles brighten. | `premium.css`, `StatsCards.jsx` | Pointer tracking writes CSS variables directly, without React state. Lifts are limited to fine pointers. |
| 5. Animated navigation indicators | One indicator element moves between active sidebar links. `useLayoutEffect` measures the active link and sets two CSS variables, so the bar slides on route, collapse and resize changes. The indicator now has a yellow-to-blue gradient and a soft glow. | `Sidebar.jsx`, `premium.css` | Transition only. Listener and font-ready work are cleaned up. Reduced motion removes the transition. |
| 6. Chart and statistics transitions | The usage line now uses a smooth cubic curve instead of straight segments. Line draw, area fade, daily bars rising with short per-bar delays, top-route bars growing, quota/seat meters growing and the existing metric count-up remain. Accessible final values and the data table are unchanged. | `UsageTrend.jsx`, `UsageMetrics.jsx`, `premium.css` | Finite keyframes. Bars and meters keep their inline final sizes. Reduced motion removes the animations. |
| 7. Dialog and drawer motion | Modals and confirm dialogs enter with a 300 ms rise and scale from a blurred backdrop. The account menu pops from its trigger and rotates its chevron when open. The command palette uses a stronger panel entrance. The mobile drawer now slides in and out over 360 ms, with a blurred scrim; visibility waits for the closing slide. | `premium.css`, `quickJump.css` | Reduced motion is handled by the existing global rule; the workflow check still sees `0s` transition. |
| 8. Animated workspace switching | The workspace and launcher controls have animated gradient sheen and press feedback. Launcher items enter in sequence on each load and lift on hover. Choosing a workspace is still a full page navigation to the new hostname. | `premium.css` | No artificial delay or overlay before navigation. The launcher entry is the switch transition. |
| 9. Premium loading skeletons | `StateFeedback` now renders a page-shaped skeleton: title, subtitle, four stat cards and a panel with a header plus four rows. Lazy routes use an inner `Suspense` boundary, so the sidebar and topbar stay visible while a route chunk loads. | `StateFeedback.jsx`, `router.jsx`, `premium.css` | Existing shimmer remains while loading. Skeleton markup is `aria-hidden`; the wrapping status keeps its label. |
| 10. Contextual micro-interactions | Button icons scale on hover; quick-action and setup arrows slide; checked setup rows gain a soft success tint; avatars and brand marks respond to hover; the account chevron rotates; input icons brighten and scale on focus. | `premium.css` | Small hover/focus transitions; none delay an action. |
| 11. Smooth page transitions | The Phase 1 route-stage entrance remains. This pass adds a keyed topbar-title entrance, page-header rise and line sweep, and ordered content entries on every major route. Lazy route loading keeps the shell in place instead of replacing it. | `Topbar.jsx`, `router.jsx`, `premium.css` | Entrance animations are short and one-shot; all are disabled for reduced motion. |
| 12. Focus, hover, active and disabled states | Focus-visible controls get consistent offsets, and sidebar controls get a light-blue ring against navy. Disabled buttons and role items dim and desaturate; primary buttons stop their gradient and shadow. Active controls press in slightly. Touch devices do not keep hover lift. | `premium.css` | Focus colors keep the existing contrast approach. Transform changes are visual only. |
| 13. Background depth and lighting | Workspace content gets a masked dot grid and a faint electric-blue glow behind the page. Auth and launcher pages get their own masked dot field. Cards, topbar, billing hero, header hairline and sidebar marker add small highlights without heavy glow. | `premium.css` | Static backgrounds; no animation loops. |
| 14. Selected interactive visual elements | Consistent page-header hairline across dashboard, users, roles, billing and branding; gradient eyebrow tick; billing plan orb; launcher top light line; tinted brand preview sidebar; inset stat accents and pointer spotlight. | `premium.css`, `BillingPage.jsx`, `BrandingSettingsPage.jsx` | Visual hierarchy kept; no extra data or decorative text was added. |

Billing and branding now use the same `.page__header` wrapper as the other routes. This fixes their header alignment and gives every major page the same heading treatment.

## 2. Files changed in this phase

### Production source

| File | Change |
|---|---|
| `frontend/src/styles/premium.css` | Main Phase 2.5 layer: depth, glass, header hairline, gradient accents, sliding indicator, spotlight cards, billing/auth/launcher surfaces, skeleton layout, motion keyframes, hover/focus/disabled states, responsive and reduced-motion rules. |
| `frontend/src/components/Sidebar.jsx` | Adds the shared sliding nav indicator, measurement effect, resize handling and cleanup. |
| `frontend/src/components/Topbar.jsx` | Keys the topbar title block for a short route-change entrance. |
| `frontend/src/components/StateFeedback.jsx` | Replaces the simple skeleton with the page-shaped skeleton. |
| `frontend/src/components/quickJump.css` | Glass command palette, stronger backdrop blur, selected-row motion and refined entrance. |
| `frontend/src/features/dashboard/components/StatsCards.jsx` | Adds pointer spotlight tracking and clear-on-leave behavior. |
| `frontend/src/features/dashboard/components/UsageTrend.jsx` | Adds cubic curve generation for the line and area path. |
| `frontend/src/features/billing/components/UsageMetrics.jsx` | Passes per-bar indexes so daily bars and top-route bars can rise in order. |
| `frontend/src/features/billing/pages/BillingPage.jsx` | Uses `.page__header` for consistent hierarchy. |
| `frontend/src/features/branding/pages/BrandingSettingsPage.jsx` | Uses `.page__header` for consistent hierarchy. |
| `frontend/src/app/router.jsx` | Wraps each lazy feature route in its own `Suspense` boundary and page-shaped fallback, so the app shell stays visible while loading. |

No new production file was added in this phase. All routes, labels, permissions, form behavior, mock services and API paths stayed as they were.

### Tests, evidence and documentation

- Regenerated the full gallery: 85 PNGs, `index.html` and `manifest.json` under `docs/ui-screenshots/`.
- Regenerated application evidence under `docs/TenantOS-Kit/evidence/application/` (including `run.json`, `palette.json`, `engines.json` and `production.json`).
- Added 12 before/after comparison sheets under `docs/TenantOS-Kit/evidence/upgrade/phase25/`.
- Added this report: `docs/FRONTEND_PHASE25_REPORT.md`.
- Added a pointer to this report in the earlier upgrade report.

## 3. Dependencies and source handling

- **Added: none.** `package.json` and lockfiles are unchanged.
- **No production animation library** was added (no Motion, GSAP, Lottie, Three.js or R3F).
- **Patterns were adapted, not copied.** The handbooks informed the motion and component direction; the code is original CSS and React using existing project utilities.
- **Reference Studio remains isolated.** No studio source or import was added to production. `audit-bundle.mjs` passes on the final production build.
- No backend, auth service, API client, permission rule, or `reference-lab` source was changed. `frontend/nginx.conf.example` was not edited in this pass.

## 4. Before/after screenshots

All sheets compare the saved Phase 1 gallery at the start of this pass (left) with the current build (right). Both use the same deterministic reduced-motion capture setup and fixture.

| Comparison | File |
|---|---|
| Dashboard, light | [phase25-01-dashboard-light.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-01-dashboard-light.jpg) |
| Dashboard, dark | [phase25-02-dashboard-dark.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-02-dashboard-dark.jpg) |
| Users, light | [phase25-03-users-light.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-03-users-light.jpg) |
| Roles and permissions, light | [phase25-04-roles-light.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-04-roles-light.jpg) |
| Billing and usage, light | [phase25-05-billing-light.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-05-billing-light.jpg) |
| Branding and features, light | [phase25-06-branding-light.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-06-branding-light.jpg) |
| Tenant sign-in, light | [phase25-07-login-light.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-07-login-light.jpg) |
| Workspace launcher, light | [phase25-08-launcher-light.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-08-launcher-light.jpg) |
| Lazy route loading skeleton | [phase25-09-loading-skeleton.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-09-loading-skeleton.jpg) |
| Invite user dialog | [phase25-10-invite-dialog.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-10-invite-dialog.jpg) |
| Dashboard, mobile | [phase25-11-mobile-dashboard.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-11-mobile-dashboard.jpg) |
| Mobile navigation drawer | [phase25-12-mobile-nav.jpg](TenantOS-Kit/evidence/upgrade/phase25/phase25-12-mobile-nav.jpg) |

I opened and checked all 12 comparison sheets. I also checked the current final captures for dashboard light/dark, users, roles, billing, branding, sign-in, launcher, loading skeleton, usage data, invite dialog, mobile dashboard and mobile navigation. I did not manually inspect every one of the 85 final gallery images.

The full current gallery is at [docs/ui-screenshots/index.html](ui-screenshots/index.html). The Phase 1 comparisons against the older baseline remain in `docs/TenantOS-Kit/evidence/upgrade/upgrade-*.jpg`.

## 5. Verification results

The mock build used for browser checks was replaced by the final production build at the end. All checks below ran after the last source edit.

| Check | Result |
|---|---|
| `npm test` | **Pass** — 27 files, 311 tests, 0 failed. |
| `npm run build` | **Pass** — 108 modules; final production output restored. |
| `node reference-lab/audit-bundle.mjs` | **Pass** — no studio markers or wasm in production; `production.json` updated. |
| `npm run ui:screenshots` | **Pass** — 85 images across 29 views, 0 failures, 80.7 s. |
| `node scripts/check-gallery.mjs` | **Pass** — 85 offline images, manifest, filters and lightbox. |
| `node reference-lab/audit-app.mjs` | **Pass** — two tenants, five routes, four widths, filter and draft recovery. |
| `node reference-lab/check-palette.mjs` | **Pass** — minimum sampled contrast 7.0047; 8 pairs from 7.00 to 21.00. |
| `node reference-lab/check-engines.mjs` | **Pass** — Chromium, Firefox and WebKit each pass for Acme and Globex. |
| `node reference-lab/check-reflow.mjs` | **Pass** — 70 layouts. |
| `node scripts/check-workflows.mjs` | **Pass** — launcher, invalid workspace, Acme and Globex query/host flows, membership, roles, chart keyboard and data table, settings draft/save, theme switch, reduced-motion mobile navigation focus and Escape, permission denial, sign-out and history. |
| `node scripts/check-auth-contract.mjs` | **Pass** — intercepted login retry, rate-limit, profile, denial, expiry, logout and workspace errors. |
| Ad-hoc Playwright interaction check (temporary, not committed) | **Pass** — active nav indicator moves on route change; pointer spotlight sets its CSS variables and reaches opacity 1; chart path contains cubic segments; modal entrance animation is active; reduced-motion context reports `animation-name: none` for the route stage and `0s` indicator transition. |

### Bundle sizes (asset total from `production.json`)

| Asset | Phase 1 final | Phase 2.5 final | Delta |
|---|---:|---:|---:|
| All listed assets | 437,443 B | 461,041 B | +23,598 B (+5.4%) |
| Entry JS | 291,678 B / 91,727 gzip | 294,041 B / 92,292 gzip | +2,363 B / +565 gzip |
| CSS | 102,966 B / 18,488 gzip | 124,063 B / 21,654 gzip | +21,097 B / +3,166 gzip |
| Modules | 108 | 108 | 0 |

Lazy chunks remain small: `BillingPage` 7,682 B, `BrandingSettingsPage` 11,075 B, `RolesPage` 9,790 B, `UsersPage` 13,972 B, `roles.service` 418 B.

## 6. Accessibility findings

- **Verified passes:** all earlier keyboard and focus workflows still pass, including mobile drawer focus containment, Escape close, focus return, table sorting/filtering, role editor and chart arrow-key inspection. Reduced-motion checks see no route-stage animation and no sidebar transition. The custom interaction check confirmed the new route-stage and indicator motion turn off under reduced motion. Pointer spotlight is additive and never the only hover cue; content stays readable without it. Skeleton rows are hidden from assistive technology and the status wrapper keeps its loading label.
- **Contrast:** the palette check still passes at a 7.0047 minimum. The switch track remains a solid fill so its computed contrast is real. This is a sampled palette check, not a complete contrast audit of every new hairline or decorative glow.
- **Not verified:** actual screen-reader speech, physical devices, native browser zoom, live backend authorization, deployment and a dedicated audit tool such as axe. The seven previously blocked audit gates were not re-opened or claimed as resolved.

## 7. Performance observations

- No dependency was added. Measured growth is the Phase 2.5 CSS layer (+21,097 B raw, +3,166 B gzip) and entry JS (+2,363 B raw, +565 B gzip).
- The sidebar measurement runs on route, collapse, resize and font-ready events, then removes its listener. No polling, layout loop or new observer was added.
- Pointer spotlight writes two CSS custom properties on the hovered card directly. It does not call React state, so pointer movement does not re-render the dashboard.
- New decorative motion is finite and one-shot. The existing skeleton shimmer remains continuous only while a loading skeleton is visible and is disabled under reduced motion. No speedup is claimed; no runtime profile (LCP, INP, memory or trace) was captured in this pass.

## 8. Remaining work and risks

- **Workspace switching is still a full page load.** A cross-subdomain switch cannot use an in-app route transition without changing architecture. The current animation covers the control states, launcher entry and list staggering; there is no overlay or fake delay.
- **Skeleton animation:** shimmer is an infinite loop while loading, as before. It is tied to loading state and reduced motion. Future decorative loops should stay off unless requested.
- **Capture timing constraint:** the screenshot tool sets animation duration to `0s` and waits about 120 ms. New entrance delays must stay short (currently 80 ms or less) or the capture tool must also zero delays. A future contributor should check this before adding longer stagger.
- **Hover spotlight** is hidden on touch and coarse pointers. Fine-pointer hover states were checked in Chromium through the interaction check, not on a physical mouse device.
- **Visual coverage:** all 12 comparison sheets and key final screens were reviewed; the full 85-image gallery was not manually reviewed image by image. Gallery loading, filtering, lightbox and uniqueness checks passed.
- **Bundle growth:** CSS is now about 124 kB raw. If CSS budgets tighten, split route-only rules from `premium.css` after measuring real usage.
- **Repository state:** no staging, commit or push command was run in this pass. Git HEAD is `be38c8d`; `docs/TenantOS-Kit/evidence/application/production.json`, the new `phase25` comparison sheets and this report are working-tree changes.
