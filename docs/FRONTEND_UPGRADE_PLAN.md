# TenantOS premium frontend upgrade — baseline and implementation plan

Date: 2026-12-24
Branch: `Nitesh` (HEAD `9aa71ea`, `feat(frontend): enhance tenant workflows, accessibility and interactive reference studio`)

## 1. Scope and constraints

- Enhance the existing production frontend. Do not rewrite it.
- Keep all routes, API contracts, authentication, session storage, tenant isolation and permission checks.
- Do not modify backend or database code.
- Keep the Reference Studio isolated from production source and the production bundle.
- Leave the unrelated uncommitted `frontend/nginx.conf.example` edit untouched.
- Refresh the committed offline screenshot gallery after UI changes, as required by `frontend/AGENTS.md`.
- Do not claim screen-reader, deployment, server authorization or external-source checks as verified without evidence.

## 2. Discovery baseline

### Stack and versions

| Item | Baseline |
|---|---|
| Runtime | Node v24.11.1, npm 11.6.2 |
| Framework | React 18.3.1, React DOM 18.3.1 |
| Router | react-router-dom 6.30.6 |
| Build | Vite 5.4.21, @vitejs/plugin-react 4.7.0 |
| Tests | Vitest 2.1.9, jsdom 29.1.1, Testing Library 16.3.3 |
| Browser checks | Playwright 1.66.0 (Chromium, Firefox, WebKit configured) |
| Styling | Plain CSS with custom-property tokens in `src/styles/variables.css` and `src/styles/global.css`; no Tailwind (adapt handbook examples to CSS tokens) |
| Production animation libraries | None. Motion, GSAP, Lottie, Three.js and Rapier are not imported by `src/` |
| Studio dependencies | Isolated `reference-lab/package.json`: Three.js 0.180.0 and @dimforge/rapier3d-compat 0.19.3 only |

### Routes and user journeys

| Route / host | Access | Main journey |
|---|---|---|
| Bare base host | Public | Workspace launcher links to each demo workspace |
| `/login` | Public | Workspace login with validation, password visibility, session restoration |
| `/dashboard` | Authenticated | Stats, usage chart, recent activity, workspace details, role-aware quick actions |
| `/users` | `users.read` | Search, status filter, sort, clear filters, invite dialog, role assignment, suspend/activate/remove with confirmation |
| `/roles` | `roles.read` | Role list, grouped permission editor, unsaved change review, create/save/delete |
| `/settings` | `branding.update` | Brand name/colors/logo form, live preview, draft reset, feature flag switches |
| `/billing` | `billing.read` | Subscription summary, quota meters, daily usage bars, top routes, accessible data table |
| `*` | Authenticated | In-app not-found page |

### State, API, auth and permissions

- `ThemeContext`: light/dark theme and tenant palette applied through CSS custom properties.
- `TenantContext`: hostname/query tenant resolution, `/tenant` identity check, mock-only workspace configuration, tenant-scoped state clearing.
- `AuthContext`: login, logout, refresh/restore and one central 401 handler; permissions are checked by `usePermission` / `hasPermission` and are presentation-only in the frontend.
- `apiClient`: centralized timeout, cancellation, tenant-safe URL validation, payload sanitization, source tracking, opt-in live auth and mock fallback rules. No contract change is planned.
- Existing permission keys: `users.read`, `users.update`, `users.invite`, `users.remove`, `roles.read`, `roles.manage`, `roles.assign`, `branding.update`, `billing.read`.

### Existing reusable components

- Shell/navigation: `AppShell`, `Sidebar`, `Topbar`, `QuickJump` command palette, `ProtectedRoute`, `PageBoundary`, `NetworkNotice`, `BrandMark`.
- Feedback: `ToastProvider`, `StateFeedback` (loading/skeleton/empty/error), `ConfirmDialog`, `FieldFeedback` (`TextField`, `Alert`), `FilterChips`, `Primitives` (`Button`, `Badge`).
- Feature components: `StatsCards`, `UsageTrend`, `UsageData`, `FeatureFlagsPanel`, `UsageMetrics`, `InviteUserDialog`, `RoleEditor`, `PermissionSelector`, `WorkspaceLauncherPage`, brand preview.
- Existing motion: CSS transitions, dialog/menu enter animations, skeleton shimmer, reduced-motion global rule; no page transition, animated nav indicator, metric counter, chart draw, toast entry animation or drawer slide.

### Existing advanced component coverage

| Requested capability | Existing state | Upgrade decision |
|---|---|---|
| Global command palette | `QuickJump` searches permitted pages with Ctrl/Cmd+K, arrows, Enter, Escape and focus return | Extend with permitted actions, groups, icons and clearer result metadata |
| Global search | Page command search + Users search | Extend command palette; do not fetch unrelated data globally |
| Advanced data tables | Users search, status filter, sort, filter chips, empty/loading/error states | Retain and restyle; bulk actions deferred because no confirmed bulk endpoint exists |
| Multi-filter interfaces | Users search + status + clear chips | Retain; add clearer premium toolbar treatment |
| Workspace switcher | Sidebar workspace card links to launcher | Keep behavior; make isolation host more visible |
| Activity timeline | Dashboard recent activity | Restyle and retain real API/mock data source |
| Notification centre | Toast stack only | Keep toast feedback; do not fake persistent notifications without a contract |
| Advanced analytics | Dashboard usage trend, billing usage bars/meters | Add chart motion and refined surfaces using existing data |
| Customizable dashboard widgets | Not present | Add a local browser-only guided setup checklist; avoid fake server persistence |
| Tenant health overview | Workspace card shows status, slug, plan, seats | Add explicit workspace isolation/health cues from existing data |
| Live tenant branding preview | Exists on Settings | Keep and restyle; preserve validation and save behavior |
| Session management | Login/logout/refresh/expiry centrally handled | Add session context summary in account menu; do not change auth storage or contracts |
| Guided onboarding | Not present in production app | Add dismissible, permission-aware local setup checklist on dashboard |

### Baseline checks and evidence

| Check | Result |
|---|---|
| `git status` | 1 modified file: unrelated `frontend/nginx.conf.example` only |
| `npm test` | Pass — 26 files, 308 tests, no React `act` or Router warnings |
| `npm run build` | Pass — 105 modules; total 396,736 bytes; entry JS 284,076 bytes (89,567 gzip); CSS 69,861 bytes (12,834 gzip) |
| `npm run ui:screenshots` | Pass — 85 images across 29 views, 0 failures; 28 desktop, 28 tablet, 29 mobile; capture uses reduced motion |
| `node scripts/check-gallery.mjs` | Pass — 85 offline images, manifest, filters and lightbox |
| Baseline screenshot copy | Saved outside the repository at `C:/Users/Nitesh/AppData/Local/Temp/tenantos-baseline-gallery` for before/after comparison |

## 3. Implementation plan

### Phase 2 — Design system

- Keep light and dark themes because both are existing, user-visible, tested behavior.
- Update semantic tokens in `src/styles/variables.css`:
  - Deep navy and charcoal surfaces for the dark theme and application chrome.
  - Electric blue default interactive accent (`#2563eb` primary, `#38bdf8` secondary).
  - Restrained fluorescent yellow highlight token for small accents only, with dark text on yellow.
  - Consistent radii, elevation, focus ring, motion durations and chart colors.
- Keep tenant branding overrides functional. Update the default demo palette to electric blue while preserving tenant-specific custom colors and contrast calculation.
- Restyle shared shell and components through existing CSS classes: sidebar, topbar, cards, stats, tables, buttons, badges, forms, dialogs, toasts, auth and launcher.
- Update `ThemeContext` theme-color metadata and default palette constants. Preserve `accentInk` contrast tests.

### Phase 3 — Motion system

- Use CSS for simple transitions and React state/requestAnimationFrame for state-driven counters. Do not add Motion, GSAP, Three.js or R3F to production dependencies: the required effects fit CSS/React, the production bundle stays small, and no external component source/licence needs to be incorporated.
- Add:
  - Route-stage enter transition on route change.
  - Animated active navigation indicator and sidebar collapse/mobile drawer transitions.
  - Metric count-up with reduced-motion fallback and cleanup in `StatsCards`.
  - Usage chart draw/fade and range transitions; CSS transitions for meters and bars.
  - Button hover/press/elevation feedback.
  - Dialog, modal and toast entry motion; toast progress indicator paused with hover/focus.
  - Refined loading shimmer and form feedback entry motion.
  - Subtle table row entry/hover transitions.
- All new motion sits behind `prefers-reduced-motion: no-preference` or a JS media-query check. Existing global reduced-motion rule stays active. Clean up timers, frames and listeners.
- Screenshot tooling uses reduced motion and disables transition durations, so captures remain deterministic.

### Phase 4 — Advanced components

- Upgrade `QuickJump` command palette: grouped page and action results, icons, search keywords, and a theme/workspace/sign-out action path supplied by `Topbar`. Keep permission filtering and keyboard/focus behavior.
- Add `SetupChecklist` on the dashboard: permission-aware links, local-browser-only progress and dismiss/reset controls; label storage clearly.
- Enhance dashboard workspace card with explicit workspace isolation/health indicators using existing tenant, plan and usage data.
- Add session context rows to the account menu (workspace host, role, demo/protected session state). Preserve existing sign-out behavior.
- Improve visual hierarchy of existing tables, filters, preview and activity timeline without changing API calls.
- Existing handlers and mock services remain the only mutation paths. No fake endpoints.

### Phase 5 — Tenant-specific experience

- Keep tenant hostname visible in shell, account menu and workspace health card.
- Keep `NAV_ITEMS` filtered by `can(routePermissions[to])`; action commands use existing permissions/context.
- Keep frontend permission checks as presentation only; no change to server authorization assumptions.
- Do not alter authentication storage, refresh logic or API contracts.

### Phase 6 — Source and licensing

- No external component code or new dependency is planned. All motion/components are original implementations using existing project code and CSS.
- Verify no new third-party snippets or media are added. Update notices only if dependency or asset facts change.

### Phase 7 — Verification

- Run `npm test` and `npm run build`.
- Regenerate `npm run ui:screenshots` and run `node scripts/check-gallery.mjs`.
- Inspect key before/after screenshots in light and dark themes, including login, dashboard, users, roles, settings, billing and mobile navigation.
- Run relevant existing browser checks against the mock build: engine/layout/focus/offline check (`reference-lab/check-engines.mjs`), dashboard/users state check (`reference-lab/audit-app.mjs`) and palette contrast check (`reference-lab/check-palette.mjs`), plus unit tests for new interactions.
- Check production bundle does not include studio dependencies.
- Report changed files, tests, screenshots, accessibility findings, performance observations and unresolved risks.

## 4. Acceptance criteria

- All existing tests and production build pass.
- No new dependency is added; Reference Studio remains unimported by production.
- Keyboard, focus, reduced-motion and existing permission behavior remain intact.
- Both themes use the new palette with readable contrast.
- Screenshot gallery is regenerated, checked and visually inspected.
- No backend, auth contract, unrelated nginx file or Reference Studio isolation is changed.
