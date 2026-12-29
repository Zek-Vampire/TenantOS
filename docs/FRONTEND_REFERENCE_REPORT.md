# TenantOS frontend verification on Nitesh

**Current checkpoint** — 780/787 verified locally. All 571 motion IDs have runnable studies. 141/144 component-library records verified, including all 116 interactive component patterns. Seven gates remain blocked. See [NEXT.md](TenantOS-Kit/NEXT.md) for U19, U27, U35, F07, F17, F26 and RG. [Inventory](TenantOS-Kit/evidence/inventory.json) is the pre-cleanup working-tree snapshot (92 tracked changes and 1499 untracked paths). Local-only generated captures and raw reference extracts are excluded from Git; see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

The 2026-12-24 premium UI upgrade is documented separately in [FRONTEND_UPGRADE_REPORT.md](FRONTEND_UPGRADE_REPORT.md). Counts and asset totals below describe the earlier audit checkpoint unless the upgrade report states otherwise. This is an enhancement of the existing tenant administration product. The current per-ID decisions live in [progress.json](TenantOS-Kit/progress.json), [paragraph coverage](TenantOS-Kit/coverage.md) and the [audit index](TenantOS-Kit/evidence/audit.json). Earlier checkpoint totals below are historical. [Changed files](TenantOS-Kit/evidence/inventory.json) lists the working tree against HEAD including pre-existing changes. It is not an attribution of authorship.

## Scope and integration

Workspace administrators need to identify the right tenant, inspect consumption, manage people and review access safely. Preserve existing route and session ownership. The launcher and sign-in copy distinguish demo use. Navigation retains tenant context, account menu focus and permission-aware commands. Member filters, table ordering and confirmation remain reversible before mutation. The grouped permission editor now previews grants and removals and refocuses invalid names. The preview disappears after undo or cancel. Dashboard and billing retain readable numeric alternatives. Settings preview and draft recovery, offline feedback and failed-route recovery were retested. No new API contract, migration, production dependency or authentication storage was introduced for these changes.

The studio runs separately. Its shaders, device mockups, 3D lighting and postprocessing, particle and physics studies, local-file audio, account simulations, marketing and portfolio scenes stay outside customer pages. RX3 reads a local guide via a cancellable request and retains the draft after a 204 response. It does not use a live model. The catalogue contains 43 component recipes, six account examples and 67 expansion examples. All 116 are interactive. Of the 692 interactive examples, 571 have motion catalogue links and four are combined scenes. The remaining example is the U13 stream simulation.

## Verification record

- PASS — npm test, 308 tests across 26 files, with no React act or React Router future-flag warnings. Four role-change cases exercise bidirectional deltas, validation focus, blocked editing and pending saves. Production build restored after every mock session.
- PASS — Chromium 160, Firefox 162 and WebKit 27.2 covered Acme and Globex, light and dark, five authenticated routes at 320, 375, 390, 768, 1024, 1280, 1440 and 1920 CSS pixels. All 480 layout samples had no document overflow. See [engine results](TenantOS-Kit/evidence/application/engines.json). The 70 reflow cases include doubled root type in a 640 × 450 viewport. This is an approximation of 200% zoom. Mixed scripts, Escape, dialog focus return, offline/reconnect, history and permission denial have separate assertions. The palette test reported a minimum ratio of 7.00 for the sampled pairs.
- PASS — intercepted authentication contracts, HTTP cookie rotation, reload, expiry, logout, profile retry, tenant isolation and pending live boundary. These are local fixtures. No database harness was run.
- PASS — [offline gallery](ui-screenshots/index.html), 85 decoded images in 29 views plus seven responsive checks. Desktop, tablet and mobile include loading, empty, failure, validation, dialogs, role changes, usage data and a dedicated feature-flag panel capture. All 85 PNGs have unique hashes. [Overview](TenantOS-Kit/evidence/gallery-review.jpg), [before and after](TenantOS-Kit/evidence/comparison.jpg) and [53 matching paths](TenantOS-Kit/evidence/comparison.json) compare HEAD with the current tree. Changes outside shared image bounds are reflected by dimensions.
- PASS — 48 studio commands in [regression results](TenantOS-Kit/evidence/studio-regression.json), plus 692 dark reduced-motion remount checks at 320px and 692 Enter and touch resets at 390px. The latter exercise shell reset, not every possible gesture inside each example. See the specific assertions in each linked suite. Eight overflowing previews were repaired. Ten groups of identical captures prompted separate motion and interaction changes. Later fixes made R13-002 show its invalid halo state and kept the FX10-05 reduced-motion depth layer visible at 320px; the regenerated evidence set has no duplicate captures. Image uniqueness does not prove behavioral equivalence to inaccessible external examples.
- PASS — disposable clean copy (tracked files plus proposed commit files only, without ignored captures, private `.env`, `node_modules`, raw references or the unrelated nginx edit) ran `npm ci`, 26 files / 308 tests, production build, gallery check, isolated studio install and startup, and 51 studio commands (48 regression entries plus remount, inputs and audit-records). The regenerated evidence covered 1,087 studio PNGs and 75 JSON files; registry returned 787/692/571 and audit returned 787 rows with no duplicate hashes. Clean production build measured 396,703 bytes, including entry JS 284,043 bytes (89,570 gzip) and CSS 69,861 bytes; the local build measured 396,736 bytes because the private `.env` was excluded from the clean copy.
- PASS — 77 WebGL-disabled checks, including the RX1 receiver fallback and operable specifications dialog. R21 includes steering angle, spatial orientation, timing and filtering. Silent PCM verifies local decoding and playback lifecycle. Injected numeric analyser arrays separately test pixel response. These do not establish audible fidelity. Some GPU fallbacks are labelled simplified diagrams.
- NOT RUN — physical devices, native browser zoom, screen-reader speech, live integration, deployment, production traffic and listening tests. No lint or type-check script is declared. The studio check is limited to browser observations and selected cleanup probes. No exhaustive memory-leak or security certification is implied.
- FAIL — full git diff --check flags pre-existing trailing whitespace in frontend/nginx.conf.example line 6. Its npm token also corrupts the server directive. This template is outside Vite. It was preserved. Validate an owner-corrected copy with nginx -t before deployment. Scoped checks pass.

## Measurements and decisions

[Asset scan](TenantOS-Kit/evidence/application/production.json) currently measures 437,443 bytes for all built assets after the 2026-12-24 premium UI upgrade, including entry JS 291,678 bytes (91,727 gzip) and CSS 102,966 (18,488 gzip); see [FRONTEND_UPGRADE_REPORT.md](FRONTEND_UPGRADE_REPORT.md). Before that upgrade (checkpoint 9aa71ea) the same scan measured 396,736 bytes, including entry JS 284,076 bytes (89,567 gzip) and CSS 69,861 (12,834 gzip). Compared with the earlier reported 276.43 kB and 64.64 kB at that checkpoint, entry sizes had increased by about 7.6 and 5.2 kB. No studio markers or wasm were found in production. The isolated lockfile pins Three.js 0.180.0 including matching addons (MIT, THREE-LICENSE.txt, 30,764,975 unpacked bytes) and @dimforge/rapier3d-compat 0.19.3 (Apache-2.0, APACHE-2.0.txt, 8,209,064 unpacked bytes). Their purpose is GPU rendering and rigid-body dynamics. React and React DOM 18.3.1, React Router DOM 6.30.6, Vite 5.4.21, Vitest 2.1.9 and Playwright 1.66.0 remain in the npm frontend installation. See frontend/reference-lab/README.md and package-lock.json for source and installation details. Catalogue links are design references. The per-ID provenance distinguishes independent implementations from inspected sources. No permission to redistribute third-party examples is assumed.

Licence and provenance details are in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md). Frontend dependencies use MIT, ISC, Apache-2.0, BSD, CC-BY-4.0, BlueOak-1.0.0 and CC0 licences from the lockfile. The isolated studio pins Three.js 0.180.0 (MIT) and Rapier 0.19.3 (Apache-2.0) with their notice files. Raw reference extracts under TenantOS-Kit/references/ have no redistribution grant and stay local only. RG remains blocked.

Local mock Chromium timings in milliseconds, saved baseline versus median of three repeat runs in TenantOS-Kit/evidence/application/vitals-run-*.json. Acme and Globex respectively measured LCP 620 → 492 and 636 → 536, maximum event duration 88 → 56 and 80 → 64, dashboard-to-members navigation 380 → 401 and 363 → 386. Layout shift sums remained zero. Route time increased about 21–23 ms. Local browser timing includes automation and machine load. These observations do not establish field performance or causation.

### Engineering rubric U0880–0926

| Dimension | Rating /5 | Weighted | Evidence |
|---|---:|---:|---|
| Functionality | 4 | 16 | Tenant workflows and cookie fixtures, live service pending |
| Visual design | 4 | 12 | Gallery, permission review and consistent controls |
| Responsiveness | 4 | 12 | 480 layouts and 70 reflow checks, simulated devices |
| Accessibility | 3 | 9 | Focus, reduced motion and sampled contrast, speech pending |
| Performance | 3 | 6 | Stable layout, larger assets and slower route median |
| Architecture | 4 | 8 | Studio separated, some large study modules |
| Security | 3 | 6 | Auth boundaries exercised locally, server verification pending |
| Testing | 4 | 4 | 308 tests, browser suites, no live release check |

**73/100**. Motion rubric R0995 gives **12/16**. Task completion 1 for pending release gates, hierarchy 2 for the access review, consistency 2 for shared controls, responsive behavior 2 for the verified matrix, accessibility 1 for pending assistive technology, purposeful motion 2 for restrained product effects and reduced previews, performance 1 for route and asset growth, maintainability 1 for the large isolated catalogue. Neither score establishes release readiness.

## Reproduction and delivery

From frontend, run npm run dev for the existing configuration. For a local demo in a dedicated PowerShell session set $env:VITE_USE_MOCKS='true' then run npm run dev -- --host localhost. Use the displayed local port. Run npm ci --prefix reference-lab --ignore-scripts to install the isolated studio dependencies, then node node_modules/vite/bin/vite.js reference-lab --host 127.0.0.1 --port 4319 --strictPort. Open http://127.0.0.1:4319/#RX1. Do not use personal data in fixtures.

From frontend run npm test, npm run build, npm run ui:screenshots, node scripts/check-workflows.mjs and node scripts/check-gallery.mjs. Run the mock checks from reference-lab/README.md plus node reference-lab/audit-app.mjs and node reference-lab/check-vitals.mjs before npm run build restores production. Then run node reference-lab/audit-bundle.mjs, node scripts/check-auth-contract.mjs --diagnostics, node scripts/check-cookie-session.mjs and node scripts/check-live-boundary.mjs. Studio replay commands are in its README. From the root run node docs/TenantOS-Kit/queue.mjs . --strict and git diff --check. The queue validates records only.

For a disposable clean copy, copy only tracked files and proposed commit files (no `node_modules`, `dist`, `.env`, ignored evidence captures, raw references or the unrelated `nginx.conf.example` working edit). From `frontend` run `npm ci`, `npm test`, `npm run build`, `node scripts/check-gallery.mjs`, `npm ci --prefix reference-lab --ignore-scripts`, the studio check loop from `reference-lab/README.md`, `node reference-lab/check-index.mjs`, `node reference-lab/audit-records.mjs`, and `node reference-lab/audit-bundle.mjs`. `check-index` and `audit-records` expect the evidence PNGs recreated by the studio checks. The final `npm run build` restores the normal production bundle.

For rollback use the previous approved deployment artifact and verify tenant login, reload and protected navigation on both hosts. No Git state change is needed here. Suggested future commit summary **Improve tenant access review and isolate interactive reference studies**. Description — expose permission deltas, improve recovery and reflow, add browser regressions and record separate studio evidence. Exclude unrelated edits. No staging, commit or push was performed.

## Historical verification notes

# TenantOS reference implementation — in progress

Base Nitesh 4131b6559ca21264649995878a2ff006341de71f started clean. Existing application at frontend/src retains the Router, Theme → Tenant → Auth ordering, API gates and permission boundaries. Admin tasks remain managing members, reading usage and configuring a workspace. No new public routes. High priority audit found custom palettes could erase links and chart strokes. ThemeContext now computes separate ink for each theme without changing stored colors. No P0 observed in the tested demo or authentication fixtures.

Original baseline 286/286 in 20 files, entry 276.05 kB JS and 64.74 kB CSS. After ink change npm test 292/292 in 21 files, including six palette tests. npm run build 276.43 kB and 64.64 kB. Both auth and cookie fixture scripts passed. npm run ui:screenshots 53 images, 27 views. check-workflows and check-gallery passed before regular rebuild. No Phase 8C live run. Browser evidence is Chromium simulation only.

## Independent lab
See [launch and tests](../frontend/reference-lab/README.md). Only the selected example mounts. Index-only IDs are open, never counted as previews. Local state, CSS, React, Vite, native controls and synthetic data. Original implementations, no copied source, paid assets or new dependencies. The external links are discovery references, no exact visual equivalence claimed. No live sign-in or provisioning in the lab.

See [progress](TenantOS-Kit/progress.json), [paragraph inventory](TenantOS-Kit/coverage.md), [checkpoint](TenantOS-Kit/NEXT.md) and [visual evidence](TenantOS-Kit/evidence/sheet.jpg). Open rows still require semantic reconciliation. Both final rubrics and release sign-off remain open.

## Baseline and interface audit

Run npm run ui:screenshots then node reference-lab/audit-app.mjs from frontend with the mock build still in place. The [run log](TenantOS-Kit/evidence/application/run.json) records elapsed navigation to the first settled main in local Chromium, not field metrics. [Contact sheet](TenantOS-Kit/evidence/application/sheet.jpg) covers the populated states, alongside existing login validation, permission denial and empty results in ui-screenshots. Normal build remains separate. R22–R25 use the original [interface review](FRONTEND_UI_REVIEW.md) for the route inventory, before/after design decisions, interaction matrix and documented limitations.

| Route and task | Evidence and priority | Decision and verification |
|---|---|---|
| Launcher and login | Two workspaces share field structure. A misdirected user needs a clear exit | Keep workspace links, inline validation, password toggle and reset-free focus. Synthetic host and query login passed |
| Dashboard and billing | P1 fixed. Custom primary could match the canvas, obscuring quota strokes | Keep original fill on actions. Separate accessible line and text ink via ThemeContext and six luminance tests. Compare light, dark and tenant screenshots |
| Users and roles | P1 previously fixed. Filtering could leave the operator stranded | Keep clear and focus return, invitation dialog, editable custom role, and visible permission checks. No unsupported sort. Both workflow runs passed |
| Settings | P2. Draft preview can be mistaken for persistence | Retain unsaved label and reset. Long workspace name and saved flag recovery checked |
| Unknown, forbidden, expired | Avoid confusing permission loss with empty data | Retain protected redirects, back-history checks and safe error surfaces. See both authentication fixtures and routing tests |

Application style remains restrained with the existing type and spacing scales, neutral canvas, accent actions and semantic feedback. No marketing motion in management workflows. For the lab, interaction maps are in the adjacent JSON specs. Controls have immediate state changes. R01 uses button feedback, R02–03 surface selection, R04 navigation, R05 headline inspection. The lab timelines use manual selection or explicit play. Default CSS easing, reset via remount and reduced static states apply unless overridden. Manual assistive technology and physical devices remain untested.

## Discovery and integration boundaries

Node 24.11.1 and npm 11.6.2 used the existing package-lock installation. npm ls --depth=0 reported React and React DOM 18.3.1, React Router DOM 6.30.6, Vite 5.4.21, Vitest 2.1.9, Playwright 1.66.0. No reinstall or additional libraries. Native CSS, JSX, context state and feature services remain in place. From frontend use npm run dev for the application. npm test passes without React act or React Router future-flag warnings after test synchronization and explicit router future flags. No standalone lint or type script. The product build contains no studio marker.

The launcher and verified workspace routes are in src/app/router.jsx. AppShell wraps protected tasks. Roles are evaluated through src/utils/authorization.js. Login, current user, refresh and logout remain opt-in. Tenant verification precedes restoration. See [integration contracts](FRONTEND_INTEGRATION.md) and src/services/endpoints.js for VITE_API_BASE_URL, live method gates and demo fixtures. Registration stays disabled. No live database or external account testing. An unrelated edit on line 6 of frontend/nginx.conf.example contains an unexpected npm token and fails git diff --check for whitespace. Preserved untouched. Check that template before deployment.

## Studio evidence through R08

The [registry check](TenantOS-Kit/evidence/registry.json) matched 297 interactive examples including 272 motion entries to individual PNGs. The [background](TenantOS-Kit/evidence/R06.jpg), [shader](TenantOS-Kit/evidence/R07.jpg) and [hero](TenantOS-Kit/evidence/R08.jpg) sheets show local visual results. These are original interpretations. In particular R08-001 through 004, 010 and 011 lacked directly readable demos. The shader fallback test disables WebGL for all 24 IDs. The access sweep samples F7.1 with synthetic touch and keyboard. The lifecycle sweep checks GL teardown, hidden document simulation, timer cleanup, media pause and pin drift. No physical device or screen reader sign-off.

The budget comparison uses one throttled local development run before and after deferring the hero and field modules. Account startup transferred 1,560,991 then 1,459,807 resource bytes. The full interaction trace had 16 then 17 layouts. These samples do not establish field performance. See evidence/budget-before.json and budget-after.json under the kit.

## Decision record

The product is a multi-tenant SaaS admin console. Workspace members need predictable sign-in and navigation. Administrators need legible member lists and explicit permission boundaries. Preserve the existing typography, light and dark palettes, responsive shell and tenant-selected accent. Constrain decorative motion to the independent lab. Retain local form validation, context and feature-owned REST calls, with server decisions authoritative. Another router, global store, styling framework or animation dependency would duplicate existing capabilities and add a licensing and compatibility review. No new third-party code was imported.

Accept changes when the app keeps tenant-gated navigation, passes current auth fixtures and tests, reflows at the reviewed widths, and excludes studio code from the build. Use keyboard-operable actions and static alternatives. Keep English copy and current date conventions pending translated requirements. Authenticated tenant pages do not need public search marketing. Avoid exposing workspace data through metadata. Chromium is the measured browser. Deployment and other browser engines remain unverified. Leave unsupported operations gated. Do not change live endpoints or deploy based on local checks. If a rendering engine is unavailable the lab should keep functional controls or explanatory static content.

## U06 · 312 verified of 787

### Member journey and access map

Launcher → workspace verification → login → dashboard. Task links use the active tenant and permission guards, including deep links and the mobile drawer. Demo Admin has all actions. Manager can read, invite, suspend, remove and assign team members, read roles and edit branding. Viewer reads users and roles. Billing Manager reads users and billing. Permission keys control access. Live sessions never inherit demo permissions.

Users → search and status → matching row → confirmation → update. The dialog names the workspace and member. Cancel or Escape leaves the row unchanged. Membership actions stay off the current account. Pending requests disable row actions. Confirmed changes refresh data and show feedback. Failed requests keep an alert and retry path. Loading uses skeletons, no matches offer filter reset, and authorization failures stay behind the protected route. Advanced role controls and usage details stay on their task pages.

### nginx template finding

The working copy adds npm after the opening brace of server on line 6. The next semicolon ends the combined npm listen 80 directive. Standard nginx would reject the unknown directive before serving the SPA or proxy. This is a deployment template outside the Vite inputs. The local build and preview do not consume it. No nginx binary was available to run a configuration test. Preserve this edit for its owner. The intended template in HEAD opens the server block without that token. Validate the deployment copy with nginx -t before reload.

Both demo hosts passed keyboard cancel and return, confirmed suspension, activation and removal. Checked desktop and dark reduced 320px. Workflow and application audits passed.

## U07 · 313 verified of 787

Semantic token audit found an unresolved text-muted fallback, fixed white selection symbols and repeated type sizes. Replaced these with theme-aware color variables and a rem scale. Existing info colors, switch-knob, accent-hover, extra spacing and slow transition tokens remain reserved without current global.css consumers. The shell keeps its 960px sidebar threshold and compact cards respond to container width. Use a 2px outline with 2px offset. Check text at 4.5:1 and meaningful control outlines and symbols at 3:1. Forced color mode delegates checkbox drawing to the browser. Manual high-contrast mode remains untested.

Saved white and black in isolated workspaces, then verified both themes on settings switches and permission checks. Minimum mark contrast 7.00:1. 292 product tests passed.

## U08 · 314 verified of 787

Retain native controls, local validation, context and the abortable feature resource hook. Registry and effect libraries remain optional references. Current scroll, dialog and state transitions work with browser primitives. Studio loading is independent of the application.

Local rendering lifecycle and catalogue registry passed. No dependencies added.

## U09 · 315 verified of 787

[Visual comparison](TenantOS-Kit/evidence/comparison.jpg) uses committed images at left and new ones at right. [Measurements](TenantOS-Kit/evidence/comparison.json) count pixels where the grayscale absolute difference exceeds eight. Includes work already present when this session resumed. Intentional changes include clearer checkmarks and keyboard outlines.

All 53 PNGs shared dimensions with HEAD. Inspected roles, flags, mobile users and validation comparisons.

## U10 · 316 verified of 787

PageBoundary wraps the protected outlet. Keep providers, guards and navigation outside this boundary. A rejected lazy import can require a full reload. No exception text appears in UI. This handles rendering and import failures. Event and network errors remain the responsibility of feature handlers.

Two tests passed. Blocked one Users page import per demo host. Acme reloaded Users and Globex navigated to Dashboard.

## U11 · 317 verified of 787

The dialog takes content through children. Consumers own permission checks, loading and errors. Mounting starts modal interaction. Either callback unmounts it. Used for both suspension and removal.

Native modal keyboard and focus restoration passed on two hosts.

## U12 · 318 verified of 787

UsersRoute shares only valid status values. Draft search, invitations and confirmation targets remain local. The data hook tracks tenant, permissions, filter and search. Mutations refresh only after confirmation. API authorization remains a server responsibility and no backend contract changed.

Reload, Back, clear and malformed status checks passed for Acme host and Globex query mode. Search email absent from history.

## U13 and activity feeds

321 verified, 466 open. Three new interactive studio IDs bring the total to 300. [Feed results](TenantOS-Kit/evidence/feed.json) cover two widths and explicit ordering, filtering, empty state and recovery. The simulated transport uses local timers with synthetic events. Actual WebSocket traffic, SSE proxy buffering and production reconnect behavior remain untested. No server contract was introduced. The latest application build has a 277.85 kB JS entry. 294 tests in 22 files passed.

## U14 · 322 verified of 787

Brand settings now collect all invalid fields together and associate each with its own message. Submission focuses the first invalid field. The demo save confirmation receives focus after success. The service payload still uses displayName.

13 validation tests and both browser flows passed including 320px.

## U15 · 323 verified of 787

The dashboard and billing now share a disclosure table. Hover hints are optional. Enter and Space toggle the daily breakdown. Quota indicators use transforms and adjusted ink. Switch feedback uses a short settling curve. Studio-only interactions include menus and keyboard alternatives to dragging.

16 tests passed. 14 billing rows matched chart titles per tenant. 57% progress matched geometry at 1280 and 320. Reduced transition was zero.

## U16 · 324 verified of 787

The existing JavaScript hook keeps its public status names and now transitions atomically. Typed JSDoc documents the union and the nonempty string guard. No standalone type-check is configured.

26 targeted tests passed. Nonstring labels and invalid-date-only usage are rejected. Explicit aborts propagate.

## U17 · 325 verified of 787

Frontend-only review. No new dependencies, unsafe HTML rendering or application console calls found. Memory tokens remain separate from demo identity. Backend authorization, deployment CSRF configuration and dependency advisory clearance remain external release checks. No new credentials or endpoints.

Intercepted failure, profile retry, expiry, cookie rotation, logout and isolation tests passed.

## U18 · 326 verified of 787

Five routes, two hosts and seven layouts. Includes 844×390 landscape, a 640px viewport at 200% root font and 1920px desktop. [Enlarged layouts](TenantOS-Kit/evidence/application/enlarged.jpg) are synthetic. This does not emulate every browser zoom algorithm or physical device.

70 combinations passed measured horizontal overflow assertions.

## U20 · 327 verified of 787

Workspace and section labels appear in browser tabs. The application and reference studio request no indexing or following of links. These directives have no authorization role.

Verified all five titles on both workspaces and checked robots metadata. 46 routing, authorization and isolation tests passed.

## U21 · 328 verified of 787

Only formatter instances are reused. The 32-entry limit prevents unbounded retention. See [before](TenantOS-Kit/evidence/application/vitals-before.json) and [after](TenantOS-Kit/evidence/application/vitals-after.json). Dashboard to Users was 380/363 ms then 312/363 ms, with no observed layout shift. Max sampled event durations are not field INP. Single runs cannot attribute navigation changes to formatting.

Median 1,500 calls dropped from 152.18 ms to 4.27 ms. Local LCP samples 620/636 ms before, 520/544 ms after.

## U22 · 329 verified of 787

Product copy remains English. Explicit locales support German dates and currency, Indian digit grouping, Polish and Arabic plural categories. Tested Japanese, Arabic and German text in a single brand name. No product translation catalogue or language picker was requested.

Three locale tests and six browser/tenant journeys passed.

## U23 · 330 verified of 787

[Browser matrix](TenantOS-Kit/evidence/application/engines.json) records desktop engine versions. Playwright browser cache was extended outside the repository. No package change. The new in-shell notice reports offline mode and clears when connectivity returns. It never starts an implicit write. No installable offline app or authenticated page cache.

Checked login, native modal Escape return, offline warning and recovery, settings reflow and logout on both tenants in Chromium, Firefox and WebKit.

## U25 · 331 verified of 787

[Billing comparison](TenantOS-Kit/evidence/billing-comparison.jpg) shows the disclosure and adjusted ink. This supersedes the U09 dimension count after the billing work. New chart colors preserve distinct tracks. Full-page capture heights reflect the additional interactive row.

53 PNGs compared with HEAD. Four full-page billing captures grew by 62px. All other dimensions matched.

## U26 · 332 verified of 787

Local diagnostics only. Overwrite the synthetic evidence with each run. Allow only the build asset names, known route paths, operation names, aggregate counts and statuses. No bodies, cookies, headers or identities. For a blank page compare the failing chunk with the deployed version and restore matching assets. For denied requests inspect the contract and retry eligibility. For stale data inspect query identity and invalidation. For layout or focus failures rerun reflow and control tests. Compare measured work for slow interactions. For build failures check Node, npm and lock compatibility before isolating new imports. Production monitoring remains a deployment decision.

Recorded two aborted Users chunk recoveries and eight operation/status combinations including login 429 and profile 401.

## foundations · 339 verified, 305 interactive

F1.1–3 and F2.1–2 use a shadow root to share the application’s CSS without leaking into studio navigation. Buttons and badges use the actual application primitives. F3.4 now shares the product page finder. Previous studio coverage lacked shortcut, arrow and permission checks. Both host and tenant-query navigation remain guarded.

## layouts · 347 verified, 311 interactive

F3.1–3 and F4.1–3 were checked in isolation, including mobile drawer Escape, viewer filtering, role navigation, heading focus, simulated retry, CTA and grid reflow. Topbar now links the workspace breadcrumb to its own dashboard. The studio does not authenticate or mutate tenant information.

## feedback · 354 verified, 317 interactive

The branding form and studio use TextField with linked error descriptions. The offline notice uses a warning instead of the green success treatment. The studio can pause notifications. Search in the product retains automatic debounce. The isolated recipe demonstrates explicit submit.

## data · 360 verified, 322 interactive

F6.1–5 cover independent card controls, period comparison, keyboard-scrolling data, bounded pagination and filters. Acme hostname and Globex tenant query passed independent removal, reload, Back, and clear with focus return. No pagination contract assumed for the product.

## F08 · 361 verified of 787

Nested drag, two-file drop, named file removal and sequential simulated queue verified at both widths. All file operations are local. F07 still requires manual assistive-technology review. Post-filter tests 302/302 across 24 files. Normal JS entry 283.26 kB, 89.32 kB gzip.

## avatars · 364 verified, 324 interactive

F9.1 has three counted columns, names, keyboard moves and drop. F9.2 has stable localized timestamps. F9.3 renders named images or initials. FX05-01 hides decorative stacks and lists names separately. Board changes stay local.

## analytics · 368 verified, 327 interactive

Dashboard filters all available readings or the last seven dates locally. Chart and table update together on both tenants. Arbitrary date ranges remain local studio examples.

## F11 · 369 verified of 787

Recovery, MFA, confirmation and draft retention remain simulations. Full F10 regression passed 302 tests, 53 images, 70 layouts, three engines, workflow and auth fixtures. Production JS 283.84 kB gzip 89.49.

Seven keyboard flows passed at desktop and reduced 320px.

## F12 · 370 verified of 787

Kept controlled validation and existing server boundary. No backend validation certification.

Three invalid fields, progressive correction, reset and save verified on both tenants.

## F13 · 371 verified of 787

Search text stays transient. Confirmed changes avoid speculative writes.

Lifecycle tests plus status history, reload, invalid value and search privacy checks.

## F14 · 372 verified of 787

Reused established API contracts. No real backend exercised.

HTTP cookie rotation, tenant isolation, retries and rejection passed in F10 run.

## hooks · 375 verified, 329 interactive

Shared product hooks preserve immediate filter clearing and react to desktop drawer transitions. Browser examples at 320 and 1280. 302 tests passed.

## recipes · 380 verified, 333 interactive

CSS motion with keyboard activation and reduced-motion checks. Both textures remain studio only.

## F18 · 381 verified of 787

Reviewed product responsiveness after F15. All 302 tests, 53 screenshots, browser matrices, app and gallery workflows, authentication fixtures and production rebuild passed. Studio registry matched 333 examples.

70 reflow cases passed in two themes and tenants. Text enlargement simulated via CSS.

## F19 · 382 verified of 787

No raw HTML injection in frontend/src. Existing credential transport remains scoped. No backend assurance inferred.

Frontend review and cookie fixtures passed. No live CSRF or backend authorization audit.

## F20 · 383 verified of 787

Testing layers mapped to actual tools. The project defines no lint or type-check scripts. F21 and F26 remain final gates.

302 tests, demo workflows, 53 captures and selected side-by-side review.

## F22 · 384 verified of 787

Client-side mitigations reviewed. Server permission enforcement remains a deployment dependency.

Reviewed eight failure patterns using lifecycle, layout and keyboard evidence.

## F23 · 385 verified of 787

Existing React, router and browser APIs cover the reviewed use cases.

333 interactive records with evidence. No optional dependencies added.

## Component delivery · usage and navigation

- frontend/src/features/dashboard/pages/DashboardPage.jsx keys UsageTrend by tenant. frontend/src/features/dashboard/components/UsageTrend.jsx owns the selected window and active reading. Its usage prop supplies available readings. The native Usage window select appears above seven readings. It changes the total, chart and records passed to frontend/src/components/UsageData.jsx together. Left and right arrows inspect points. The live region and expandable table provide text equivalents. The dashboard handles loading, failure and permissions. Empty data does not offer a selector.
- frontend/src/hooks/useDebouncedValue.js takes value and delay in milliseconds, default 300. frontend/src/features/users/pages/UsersPage.jsx passes zero on clear. The API resource hook retains request cancellation. frontend/src/hooks/useMediaQuery.js subscribes to a query string and returns a boolean. frontend/src/components/AppShell.jsx closes the drawer on desktop from 961px and restores body scrolling. Neither hook requires animation or a dependency.
- Reused React, native controls and project tokens. From frontend, npm test passed 302 tests. npm run ui:screenshots generated 53 captures. node reference-lab/audit-app.mjs and node reference-lab/check-reflow.mjs passed against the demo build. node reference-lab/check-hooks.mjs passed at 320 and 1280px. npm run build restored production output. No lint or type-check scripts exist. The last seven dates are available records, which may have gaps. No live data or manual screen reader verification.

## F24 · 386 verified of 787

Applied discovery through verification to dashboard and hooks.

Recorded component interfaces, existing dependencies, responsive checks and limitations.

## F25 · 387 verified of 787

Delivery record above includes file paths, ownership, states and executed checks.

Recorded component interfaces, existing dependencies, responsive checks and limitations.

## directory · 392 verified, 338 interactive

Five isolated keyboard flows verified, including workspace change with search reset. No real tenant changes.

## access-forms · 400 verified, 346 interactive

Eight form patterns passed keyboard and narrow viewport checks. Access expiry supports an open end, unlike the reporting interval.

## delivery · 407 verified, 353 interactive

Seven feedback cases, including real browser offline events on both notice variants.

## records · 413 verified, 359 interactive

Users now sorts returned members locally with default order restoration and aria-sort. Two new tests exercise immutable sorting. Both demo tenants passed filtering and sorting.

## collaboration · 418 verified, 364 interactive

Member selection, escaped comments, partial handle completion, unread filtering and presence status are local examples. Product regression passed all 304 tests and browser checks.

## reporting · 424 verified, 370 interactive

Six analytics checks cover totals, a shared UsageTrend panel, peak comparison, date filtering, local views and keyboard pinning.

## overlays · 427 verified, 373 interactive

Native popover, hover and focus help, Shift F10 and pointer context actions passed in Chromium. Popover API required.

## writing · 432 verified, 378 interactive

Local selection formatting, code wrapping, clipboard adapter with mocked browser clipboard, restricted Markdown subset and paged preview. No HTML injection or external document loading.

## media-tools · 436 verified, 382 interactive

Original SVG samples, keyboard lightbox, native silent WebM controls and canvas crop pixel checks passed. No remote media.

## textures · 443 verified, 389 interactive

Seven visual effects tested with computed styles, canvas pixels and reduced-motion scroll checks. Decorative surfaces remain isolated.

## F27 · 444 verified of 787

Each expansion recipe has an individual browser check in progress.json. F07, F17, F21 and F26 remain open for accessibility and final gates.

389 interactive entries including all 67 expansion IDs matched local PNG files.

## R09 · 466 verified, 410 interactive, 293 linked motion

Scoped sticky panels use local scroll geometry. Verified keyboard scrubbing, velocity recovery, viewport intersection, pause, replay, reset and static reduced alternatives. R09-019 through 021 compared to public descriptions only. cd frontend && node reference-lab/check-scroll.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/scroll.json.

## R10 · 483 verified, 426 interactive, 309 linked motion

All 16 local media studies passed. Explicit offline WebM dialog replaces third-party video transport. Browser picture-in-picture support is optional and untested. cd frontend && node reference-lab/check-gallery.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/gallery.json.

## R11 · 505 verified, 447 interactive, 330 linked motion

Fine-pointer tracking with keyboard alternatives and native cursor retained. Confirmed keyboard tab selection, pendulum motion, localized and full-frame particles and static fallbacks. cd frontend && node reference-lab/check-pointer.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/pointer.json.

## R12 · 526 verified, 467 interactive, 350 linked motion

All 20 SVG controls passed play, stop, frame changes and static reduced previews. SVG definitions scoped via useId. cd frontend && node reference-lab/check-vectors.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/vectors.json.

## R13 · 546 verified, 486 interactive, 369 linked motion

Local form examples passed 38 browser cases. Actual invite modal now focuses invalid fields, clears corrected errors and describes selected roles. 304 tests, gallery, reflow, browser workflows, production rebuild and auth fixtures passed. cd frontend && node reference-lab/check-onboarding.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/onboarding.json.

## R14 · 571 verified, 510 interactive, 393 linked motion

24 explicitly simulated feedback studies include patterned loading shapes, timed notifications, determinate and indeterminate feedback, scrolling count and text output. cd frontend && node reference-lab/check-status.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/status.json.

## R15 · 589 verified, 527 interactive, 410 linked motion

17 visual data cases checked with matching text updates, intermediate globe projection, sorted voting, elapsed clock and keyboard scrolling. Map geometry is schematic. cd frontend && node reference-lab/check-charts.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/charts.json.

## R16 · 649 verified, 586 interactive, 469 linked motion

59 individual widget cases, keyboard selections, explicit local oscillator playback, counters, tasks and hover-paused ticker. Data is synthetic. cd frontend && node reference-lab/check-widgets.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/widgets.json.

## R17 · 662 verified, 598 interactive, 481 linked motion

Twelve local examples use computed text results, real file streams and local message state. No inference, shell execution or remote writes. Clipboard mocked during verification. cd frontend && node reference-lab/check-chat.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/chat.json.

## R18 · 673 verified, 608 interactive, 491 linked motion

10 unbranded mockups with separate live controls. Three.js 0.180.0 (MIT, 30.76 MB unpacked) isolated in reference-lab with retained license, matching addons and no production imports. Local interactive 3D replaces remote scene embedding. cd frontend && node reference-lab/check-devices.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/devices.json.

## R19 · 703 verified, 637 interactive, 520 linked motion

29 Three.js geometry studies. Original glTF with gzip transport, a through-hole via extruded planar difference, analytical two-link IK and a procedural joint walk. Keyboard control and middle-cube selection tested. Globe is schematic. cd frontend && node reference-lab/check-geometry.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/geometry.json.

## R20 · 734 verified, 667 interactive, 550 linked motion

Thirty lighting and material scenes passed desktop and reduced 320px touch, keyboard, reset and pixel checks. Point lights now cast shadows. The WebGL-disabled pass checked 60 static fallbacks. cd frontend && node reference-lab/check-lighting.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/lighting.json.

## R21 · 756 verified, 688 interactive, 571 linked motion

21 cases at both widths including GPU double buffering and Rapier bodies. Five audio cases exercised decoding, scheduling, Web Audio and GPU frames using silent PCM only. Audible response and non-silent spectral fidelity pending. No listening signoff. cd frontend && node reference-lab/check-simulation.mjs. Original local interpretations. Per-link access recorded in frontend/reference-lab/simulation.json.

## Combined scenes · 760 tracker records

RX1–4 passed at 1280 and reduced 320px. Local guide response uses fetch, cancellation and response streams. No language model calls. See evidence/compositions.json and frontend/reference-lab/Compositions.jsx.

## Product and component review

763/787 verified. Outstanding IDs U04, U19, U24, U27, U29, U30, U31, U32, U33, U34, U35, F07, F17, F26, R01, R02, R03, R04, R05, R06, R07, R08, R30, RG.

304 tests passed. Both tenants passed the 480-layout matrix. Gallery and recovery checks passed with 85 images. Normal build restored. To roll back a deployment, restore the last known-good immutable frontend build through the existing deployment process and smoke-test both tenant sign-ins and protected URLs. Do not reset this working tree. Next verify updated duplicate pairs via check-type, check-fields, check-surfaces and check-onboarding, then reconcile R01–08 against studio-regression.json.


## Chapter crosswalk and duplicate audit

771/787 verified. Outstanding IDs U04, U19, U24, U27, U29, U30, U31, U32, U33, U34, U35, F07, F17, F26, R30, RG.

All 48 studio commands passed. Ten groups of duplicate images were investigated and corrected. Follow-up runs of type, fields, surfaces, onboarding, controls, feed and remount passed. A port conflict on the follow-up onboarding check cleared on standalone rerun. The check-remount and audit-records results cover 692 previews and 787 records respectively. Continue with the keyboard and touch reset pass and the engineering review. Do not infer manual or live verification from local tests.


## Local verification and external gates

780/787 verified. Outstanding IDs U19, U27, U35, F07, F17, F26, RG.

Nitesh HEAD 4131b6559ca21264649995878a2ff006341de71f. 571 motion IDs, 116 component patterns and 692 interactive previews. 308 tests, 26 files, 85 offline images, 29 views. Normal production build restored. All 48 studio commands plus input and remount passed. See evidence/inventory.json for files and evidence/audit.json for claims. Full git diff --check fails on the preserved nginx.conf.example line 6. No Git writes.

Next run node docs/TenantOS-Kit/queue.mjs . --strict from root. Exit 1 is expected until the following gates have genuine evidence. After each gate update its specific coverage lines, progress.json and this checkpoint, rerun node reference-lab/audit-records.mjs from frontend and repeat strict validation.

- **U19** No active screen-reader session or verified speech capture. Run a genuine NVDA or VoiceOver workflow for sign-in errors, dialog announcement, cancellation, focus return and status updates. Record version and observations.
- **F07** No active screen-reader session or verified speech capture. Run a genuine NVDA or VoiceOver workflow for sign-in errors, dialog announcement, cancellation, focus return and status updates. Record version and observations.
- **F17** No active screen-reader session or verified speech capture. Run a genuine NVDA or VoiceOver workflow for sign-in errors, dialog announcement, cancellation, focus return and status updates. Record version and observations.
- **U27** No deployment environment or monitoring evidence. The preserved nginx example has an invalid npm token. Validate a corrected deployment copy with nginx -t and test rollback and tenant routing after deployment.
- **U35** Only docs and frontend directories are present. Verify server-side authorization with a dedicated isolated Phase 8C deployment and permitted test accounts. Never target shared data.
- **F26** Release acceptance depends on F07 and F17 assistive technology evidence and server enforcement under U35.
- **RG** Source links were not all reachable for direct comparison and revision checks. See per-ID provenance. Provide accessible source revisions and license notices before certifying the full external source checklist. Original studies remain separate.

