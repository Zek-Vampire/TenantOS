## Current frontend verification · Nitesh

The offline gallery now covers 85 captures across 29 views at 1440, 768 and 390 pixels. See TenantOS-Kit/evidence/gallery-review.jpg and comparison.jpg. The 53 paths shared with HEAD are compared over their common bounds in comparison.json, with dimensions recorded separately. Added states include delayed route loading, page recovery and an expanded permission delta. The feature-flags view now shows the feature flag panel itself at all three widths, and the R13-002 and FX10-05 mobile evidence captures show their distinct states. The browser matrix covers 480 route layouts across two tenants and themes, five pages, eight widths and three engines. No document overflow was measured. Separate reflow tests include 200% root type at 640 × 450. This approximates enlarged reading and does not certify native browser zoom. Keyboard focus and offline recovery passed. Screen-reader speech and physical devices remain untested.

## Earlier project records

# TenantOS UI review

## A · Discovery — PASS
Nitesh started clean. Existing React/Vite, Router, CSS, icon and permission patterns retained. Baseline npm test 279/279 (19 files), regular build 274.53 kB entry JS and 60.72 kB CSS. Saved gallery and 15 Acme admin light captures outside Git in Temp/TenantOS-ui-83cf2. Fixed clock, system font, synthetic accounts. No page exceptions or overflow across five routes at eight widths.

| Priority / route | Task and evidence | Change / check |
|---|---|---|
| P1 shared | Source shows repeated Tab stops before main and uninterrupted toast timeout | Skip link and paused timer tests |
| P1 users | Filter miss has no direct recovery | One reset, focus and settled count |
| P1 dashboard | Chart has two announcements and no data table | Disclosure and keyboard check |
| P2 dashboard, billing | Captures show low-emphasis labels and disconnected figures | Group counters, compare quota units |
| P2 launcher, login, settings | Inspect identity, password errors and preview contrast | Check keyboard and wrapping |
| P2 roles | Keep permission gates, Escape and inline recovery | Demo role workflow |

Launcher chooses workspace, login submits credentials, dashboard links to allowed tasks. Users and roles use route permissions plus action checks. Billing is read-only where gated. Settings saves authorized changes. Denied and unknown routes retain safe return links. Next B, C, D and final gate.

## B · Shared controls — PASS
AppShell adds skip focus and drawer inertness. ToastProvider keeps notify/dismiss, moves countdown ownership into each mounted notification and protects focused items on eviction. StateFeedback accepts emptyAction. Updated neutral and status tokens. Focused Vitest 40/40 after isolating toast timers from unrelated jsdom timers. Reviewed dashboard and checked reflow. Next C.

## C · Workflow improvements — PASS
UsersPage resets both query states and status, returns focus and retains useApiResource cancellation. UsageTrend uses local details and matching values, including zero and missing counts. DashboardPage keys usage by tenant and names the workspace. StatsCards keeps quota distinct. BrandingSettingsPage distinguishes drafts. Reviewed mobile empty and disclosure captures and desktop comparison strip. 67/67 targeted tests. Next D.

## D · Interaction — PASS
54 focused tests, then 7/7 UI review cases including a touch regression. Playwright exposed a disappearing tooltip at touch release and 12px outer overflow in Users at 200% CSS zoom. Touch now persists until blur and a header container query collapses secondary text. Retest at 1280px returned scrollWidth 1280. Native browser zoom was not automated. RoleEditor is an inline form, not a modal. Associated name validation. Kept one success announcement on roles and branding.

| Trigger | Start → result / timing | Interrupt and reduced mode | Check |
|---|---|---|---|
| Nav selection | Neutral → tinted background, 150ms ease, instant marker | New link wins, instant in reduce | Current page and keyboard |
| Enabled press / toggle | Rest → 1px press 100ms / thumb change 150ms ease | Release reverses, no press travel in reduce | Mouse, Space |
| Drawer / invite | Offset → open 200ms ease / ease-out | Escape closes immediately, no travel in reduce | Reopen, tab trap, return and scroll unlock |
| Toast | 6px offset and transparent → visible 180ms ease | Dismiss unmounts, reduced shows text immediately | Hover and focus overlap |
| Chart | Hollow → selected point, 150ms ease color | Next point replaces immediately, no transition in reduce | Arrow extremes, touch and disclosure |

No screen exit delay or animation completion dependencies. Next final gate.

## Final gate

- PASS — npm test 286/286 across 20 files. Seven added cases. Both node scripts/check-auth-contract.mjs and node scripts/check-cookie-session.mjs passed their isolated fixtures.
- PASS — npm run ui:screenshots produced 53 images / 27 views in 52.8s, preserving the original 49 paths plus usage-data and users-empty in desktop and mobile. Seven built-in widths from 360 through 1920. Reviewed the gallery contact sheet, focus, disclosure, empty state and same-size comparisons. Additional 320px reflow, touch, long workspace and email, CSS zoom, two drawer cycles, breakpoint cleanup, light/dark, denied access and both tenants passed. No page exceptions in the comparison sweep.
- PASS — node scripts/check-workflows.mjs and node scripts/check-gallery.mjs including offline images, manifest, filters and enlargement. npm run build restored ordinary production output in 1.40s. node scripts/check-live-boundary.mjs confirmed disabled live sign-in. git diff --check passed.
- PASS sampled contrast — muted light/canvas 5.54, dark/surface 7.36, primary text 16.36 and 18.07, white on default launcher accents 6.29 and 5.47. Status text against matching backgrounds 5.65–6.42. Ratios computed from CSS colors. Custom palettes and all interactive states need separate checks.
- NOT RUN — no lint/typecheck scripts. No new live backend run, device farm, screen reader certification, exhaustive target-size audit or field performance assessment. Phase 8C acceptance issues remain separate. Next verify native zoom, custom palettes, small icon hit areas, broken logo fallback and assistive technology on real devices.

### Manual V3 — 85/100

| Area | Weight | /5 | Points | Evidence |
|---|---:|---:|---:|---|
| Functionality | 20 | 5 | 20 | Both tenant journeys, filters, chart and draft feedback |
| Visual | 15 | 4 | 12 | Stronger workspace identity, grouped metrics, dense secondary controls remain |
| Responsiveness | 15 | 4 | 12 | Eight widths, touch and zoom reflow. Chromium only |
| Accessibility | 15 | 4 | 12 | Skip, drawer, status, table and contrast samples. Manual AT outstanding |
| Performance | 10 | 3 | 6 | Small bundle increase and local timing only |
| Architecture | 10 | 5 | 10 | Existing resource owner, tokens and primitives retained |
| Security | 10 | 4 | 8 | Fixtures and access gates passed. No live retest |
| Reliability and tests | 5 | 5 | 5 | Regression tests and reproducible gallery |

Sourcebook **14/16** — task completion 2, hierarchy 2, consistency 2, responsiveness 2, accessibility 1, purposeful motion 2, performance 1, maintainability 2. These are scoped reviewer judgments. No claim of WCAG compliance or deployment readiness.

Regular entry JS 274.53 → 276.05 kB, CSS 60.72 → 64.74 kB. Combined gzip 97.20 → 98.45 kB. Local dashboard sweep (navigation, fixed waits, eight resizes, three captures) 1299 ms baseline vs 1171 ms B. Later sweeps add interactions so timings are not directly comparable. No speedup claim. Temporary comparison file in Temp/TenantOS-ui-83cf2/Comparison.png.

### Scope and reversal

Original JSX/CSS adapted from supplied principles. No external snippets, assets, licenses or dependencies added. No changes to authorization, API contracts or session code. To reverse, isolate the presentation and test changes below, recover the corresponding pre-pass versions while preserving later edits, then rebuild the gallery and repeat checks. No rollback performed.

<details><summary>Changed files including this review</summary>

~~~text
docs/FRONTEND_UI_REVIEW.md
docs/ui-screenshots/desktop/additional-pages.png
docs/ui-screenshots/desktop/billing-dark.png
docs/ui-screenshots/desktop/billing-denied.png
docs/ui-screenshots/desktop/billing.png
docs/ui-screenshots/desktop/branding-dark.png
docs/ui-screenshots/desktop/branding.png
docs/ui-screenshots/desktop/dashboard-dark.png
docs/ui-screenshots/desktop/dashboard.png
docs/ui-screenshots/desktop/feature-flags.png
docs/ui-screenshots/desktop/globex-branding.png
docs/ui-screenshots/desktop/globex-dashboard.png
docs/ui-screenshots/desktop/globex-login.png
docs/ui-screenshots/desktop/invite-user.png
docs/ui-screenshots/desktop/login-validation.png
docs/ui-screenshots/desktop/permissions.png
docs/ui-screenshots/desktop/role-editor.png
docs/ui-screenshots/desktop/roles-dark.png
docs/ui-screenshots/desktop/roles.png
docs/ui-screenshots/desktop/tenant-login-dark.png
docs/ui-screenshots/desktop/tenant-login.png
docs/ui-screenshots/desktop/usage-data.png
docs/ui-screenshots/desktop/users-dark.png
docs/ui-screenshots/desktop/users-empty.png
docs/ui-screenshots/desktop/users.png
docs/ui-screenshots/desktop/workspace-launcher-dark.png
docs/ui-screenshots/desktop/workspace-launcher.png
docs/ui-screenshots/index.html
docs/ui-screenshots/manifest.json
docs/ui-screenshots/mobile/additional-pages.png
docs/ui-screenshots/mobile/billing-dark.png
docs/ui-screenshots/mobile/billing-denied.png
docs/ui-screenshots/mobile/billing.png
docs/ui-screenshots/mobile/branding-dark.png
docs/ui-screenshots/mobile/branding.png
docs/ui-screenshots/mobile/dashboard-dark.png
docs/ui-screenshots/mobile/dashboard.png
docs/ui-screenshots/mobile/feature-flags.png
docs/ui-screenshots/mobile/globex-branding.png
docs/ui-screenshots/mobile/globex-dashboard.png
docs/ui-screenshots/mobile/globex-login.png
docs/ui-screenshots/mobile/invite-user.png
docs/ui-screenshots/mobile/login-validation.png
docs/ui-screenshots/mobile/mobile-nav.png
docs/ui-screenshots/mobile/permissions.png
docs/ui-screenshots/mobile/role-editor.png
docs/ui-screenshots/mobile/roles-dark.png
docs/ui-screenshots/mobile/roles.png
docs/ui-screenshots/mobile/tenant-login-dark.png
docs/ui-screenshots/mobile/tenant-login.png
docs/ui-screenshots/mobile/usage-data.png
docs/ui-screenshots/mobile/users-dark.png
docs/ui-screenshots/mobile/users-empty.png
docs/ui-screenshots/mobile/users.png
docs/ui-screenshots/mobile/workspace-launcher-dark.png
docs/ui-screenshots/mobile/workspace-launcher.png
frontend/scripts/capture-ui-screenshots.mjs
frontend/scripts/check-workflows.mjs
frontend/src/components/AppShell.jsx
frontend/src/components/StateFeedback.jsx
frontend/src/components/ToastProvider.jsx
frontend/src/features/branding/pages/BrandingSettingsPage.jsx
frontend/src/features/dashboard/components/StatsCards.jsx
frontend/src/features/dashboard/components/UsageTrend.jsx
frontend/src/features/dashboard/pages/DashboardPage.jsx
frontend/src/features/roles/components/RoleEditor.jsx
frontend/src/features/roles/pages/RolesPage.jsx
frontend/src/features/users/pages/UsersPage.jsx
frontend/src/styles/global.css
frontend/src/styles/variables.css
frontend/tests/uiReview.test.jsx
~~~
</details>
