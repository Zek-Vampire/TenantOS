# Nitesh working tree

## Pre-merge verification continuation (2026-12-28)

780/787 verified, 7 blocked (`U19`, `U27`, `U35`, `F07`, `F17`, `F26`, `RG`), 0 open, 0 invalid.

Nitesh HEAD `f8d0a6466dc9beb5a7d41b0e875f24f26ee67b26` (Godson `b871f0c`, Siddharth `7579974`, Rojin `8d0c85f`, main `65ccd6f`). See `docs/FRONTEND_PREMERGE_REPORT.md` and `docs/FRONTEND_PREMERGE_TEAM_HANDOFF.md`.

Verified in this pass:
- `npm test`: **36/36 files, 387/387 tests passed (exit 0)**.
- `npm run build` (restored production build) + `reference-lab/audit-bundle.mjs`: **PASS (exit 0, `598,594 B`)**.
- `git diff --check`: **PASS (exit 0)**.
- `check-workflows.mjs`, `check-phase5-verification.mjs` (3 engines × 2 tenants), `check-theme-refinement.mjs` (3 engines): **PASS (exit 0)**.
- Real disposable MongoDB 6.0.14 replica set + cached Node `v26.13.1` + integrated assembly:
  - Canonical production `buildContainer` **now succeeds** with `permissionService` and `roleService` (**`RBAC_CONFIGURATION_ERROR` resolved**).
  - Isolated two-tenant RBAC seeding (`acme`, `globex`): 20 permissions, 5 roles, 50 associations each, repeat idempotent (`0, 0, 0`).
  - `permissionService.evaluate`: manager allow/deny, member deny, cross-tenant deny all PASS.
  - `check-integrated-auth.mjs` (Chromium): **PASS (exit 0)**.
  - `check-phase6-multitab.mjs` (Chromium, Firefox, WebKit): **PASS 3/3 engines (exit 0)**.
  - `auth-live.js`: **15/21 passed** (6 failures match the 5 open Godson HTTP defects).
  - New live findings for Siddharth: `browser-live.js` fails with `ROLE_NOT_FOUND` (Globex `'editor'` membership without custom role), `frontend-origin-live.js` fails with `RBAC_CONFIGURATION_ERROR` (missing `authModelDefinitions` in test mode), `auth-repositories.js` 1/2 fails (`AUTH_REPOSITORY_FAILURE` vs `AUTH_CONFIGURATION_ERROR`).
- `frontend/nginx.conf.example` fixed (removed invalid `npm` token and duplicate `Cache-Control` header; TLS/HSTS, `Host`-only forwarding, security headers, upstream note).

Remaining blocked gates (run `node docs/TenantOS-Kit/queue.mjs . --strict` from root; exit 1 expected):
- **U19, F07, F17** — NVDA not installed; macOS VoiceOver unavailable. Follow `docs/FRONTEND_PREMERGE_ACCESSIBILITY.md`.
- **U27** — Local `nginx:alpine` (`nginx/1.31.11`, `sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8`) verified: `nginx -t` exit 0, 14/14 checks PASS (fixed spoofed `X-Forwarded-Host` passthrough with `proxy_set_header X-Forwarded-Host ""`; evidence `docs/TenantOS-Kit/evidence/application/u27-nginx-local.json`). Still blocked pending real staging/production deployment, CA TLS certs, live monitoring/alerting, and production rollback drill.
- **U35** — Live persistence + `permissionService.evaluate` verified, but Godson `b871f0c` mounts no protected RBAC HTTP routes and no isolated Phase 8C deployment exists.
- **F26** — Depends on `F07`, `F17`, and `U35`.
- **RG** — Lockfile SPDX licenses clean (`195/195` + `2/2`, 0 missing); unreachable external design links and gitignored reference extracts remain open.

## Earlier checkpoints, superseded by the entry above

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

## Earlier checkpoints, superseded by the entry above

## Chapter crosswalk and duplicate audit

771/787 verified. Outstanding IDs U04, U19, U24, U27, U29, U30, U31, U32, U33, U34, U35, F07, F17, F26, R30, RG.

All 48 studio commands passed. Ten groups of duplicate images were investigated and corrected. Follow-up runs of type, fields, surfaces, onboarding, controls, feed and remount passed. A port conflict on the follow-up onboarding check cleared on standalone rerun. The check-remount and audit-records results cover 692 previews and 787 records respectively. Continue with the keyboard and touch reset pass and the engineering review. Do not infer manual or live verification from local tests.

## Earlier checkpoints, superseded by the entry above

## Product and component review

763/787 verified. Outstanding IDs U04, U19, U24, U27, U29, U30, U31, U32, U33, U34, U35, F07, F17, F26, R01, R02, R03, R04, R05, R06, R07, R08, R30, RG.

304 tests passed. Both tenants passed the 480-layout matrix. Gallery and recovery checks passed with 85 images. Normal build restored. To roll back a deployment, restore the last known-good immutable frontend build through the existing deployment process and smoke-test both tenant sign-ins and protected URLs. Do not reset this working tree. Next verify updated duplicate pairs via check-type, check-fields, check-surfaces and check-onboarding, then reconcile R01–08 against studio-regression.json.

## Earlier checkpoints, superseded by the entry above

# Resume from combined scenes

Nitesh at 4131b6559ca21264649995878a2ff006341de71f. 760 of 787 verified, 27 open. No invalid or blocked IDs. 692 lab examples, 571 of 571 linked motion IDs. No Git writes. Preserve unrelated frontend/nginx.conf.example line 6. It has unexpected npm text and trailing whitespace. Full git diff --check fails there. Scoped frontend/src and docs check passed.

Read START-HERE.md, check branch, HEAD, git status --short and node docs/TenantOS-Kit/queue.mjs . --strict. Strict exit 1 while IDs remain. See docs/FRONTEND_REFERENCE_REPORT.md and coverage.md for source decisions. Recheck from frontend with node reference-lab/check-index.mjs, check-lifecycle.mjs, check-access.mjs, check-budget.mjs and check-heroes.mjs as described in reference-lab/README.md.

Latest full regression after R13 passed 304 tests across 25 files, 53 screenshots across 27 views, 70 reflow checks, three browser engines, auth and cookie fixtures, workflow, offline gallery and production rebuild at 284.09 kB JS. No live backend exercise.

Next R29 paragraphs R0978–0988 need portfolio scroll and AI workspace behavior (R09, R17) in addition to existing dashboard, hero and form evidence. R30 and RG are final gates. U04 U0171–0194 read, delivery gate still open. U05 passed. U27 release still open. F07 and F17 manual screen reader review remains open. Continue product re-audit and open chapter reviews onward in order. Revisit chapter crosswalks R01–08 separately. Keep RX scenes and release audit open. Do not treat structural queue validation as implementation evidence.
U05 docs/FRONTEND_REFERENCE_REPORT.md, frontend/reference-lab/audit-app.mjs, frontend/scripts/check-workflows.mjs, docs/TenantOS-Kit/evidence/application/run.json
U06 frontend/src/components/ConfirmDialog.jsx, frontend/src/features/users/pages/UsersPage.jsx, frontend/reference-lab/check-members.mjs, docs/TenantOS-Kit/evidence/application/membership.json, docs/FRONTEND_REFERENCE_REPORT.md
U07 frontend/src/styles/global.css, frontend/src/styles/variables.css, frontend/reference-lab/check-palette.mjs, docs/TenantOS-Kit/evidence/application/palette.json
U08 frontend/package.json, frontend/src/components/ConfirmDialog.jsx, frontend/src/hooks/useApiResource.js, frontend/reference-lab/Heroes.jsx, docs/TenantOS-Kit/evidence/lifecycle.json
U09 docs/TenantOS-Kit/evidence/comparison.jpg, docs/TenantOS-Kit/evidence/comparison.json, frontend/reference-lab/check-members.mjs, frontend/reference-lab/check-palette.mjs
U10 frontend/src/components/AppShell.jsx, frontend/src/components/PageBoundary.jsx, frontend/tests/pageBoundary.test.jsx, frontend/reference-lab/check-recovery.mjs, docs/TenantOS-Kit/evidence/application/recovery.json
U11 frontend/src/components/ConfirmDialog.jsx, frontend/src/features/users/pages/UsersPage.jsx, frontend/reference-lab/check-members.mjs, docs/TenantOS-Kit/evidence/application/membership.json
U12 frontend/src/app/router.jsx, frontend/src/features/users/pages/UsersPage.jsx, frontend/src/hooks/useApiResource.js, frontend/reference-lab/check-filters-app.mjs, docs/TenantOS-Kit/evidence/application/filter-state.json

U13, F9.2 and FX04-07 in frontend/reference-lab/Feed.jsx. Recheck with node reference-lab/check-feed.mjs and check-index.mjs.
U14 frontend/src/features/branding/pages/BrandingSettingsPage.jsx, frontend/tests/brandingValidation.test.jsx, frontend/reference-lab/check-branding.mjs, docs/TenantOS-Kit/evidence/application/branding.json
U15 frontend/src/components/UsageData.jsx, frontend/src/features/billing/components/UsageMetrics.jsx, frontend/src/features/dashboard/components/UsageTrend.jsx, frontend/src/styles/global.css, frontend/reference-lab/check-billing.mjs, docs/TenantOS-Kit/evidence/application/billing.json
U16 frontend/src/hooks/useApiResource.js, frontend/src/features/billing/metrics.js, frontend/tests/metricsBoundary.test.js, frontend/tests/requestLifecycle.test.jsx
U17 frontend/src/services/tokenStore.js, frontend/tests/returnPath.test.js, frontend/scripts/check-cookie-session.mjs, frontend/scripts/check-auth-contract.mjs, docs/FRONTEND_INTEGRATION.md
U18 frontend/src/styles/global.css, frontend/reference-lab/check-reflow.mjs, docs/TenantOS-Kit/evidence/application/reflow.json, docs/TenantOS-Kit/evidence/application/enlarged.jpg
U20 frontend/index.html, frontend/reference-lab/index.html, frontend/src/utils/pageTitles.js, frontend/src/app/router.jsx, frontend/reference-lab/check-account-menu.mjs, docs/TenantOS-Kit/evidence/application/account-menu.json
U21 frontend/src/utils/format.js, frontend/reference-lab/check-vitals.mjs, frontend/reference-lab/measure-format.mjs, docs/TenantOS-Kit/evidence/application/vitals-after.json, docs/TenantOS-Kit/evidence/format-after.json
U22 frontend/src/utils/format.js, frontend/tests/formatLocale.test.js, frontend/reference-lab/check-engines.mjs, docs/TenantOS-Kit/evidence/application/engines.json
U23 frontend/src/components/NetworkNotice.jsx, frontend/src/components/AppShell.jsx, frontend/src/app/router.jsx, frontend/reference-lab/check-engines.mjs, docs/TenantOS-Kit/evidence/application/engines.json
U25 docs/TenantOS-Kit/evidence/comparison.json, docs/TenantOS-Kit/evidence/billing-comparison.jpg, docs/TenantOS-Kit/evidence/application/reflow.json, frontend/scripts/capture-ui-screenshots.mjs
U26 frontend/reference-lab/check-recovery.mjs, frontend/scripts/check-auth-contract.mjs, docs/TenantOS-Kit/evidence/application/recovery.json, docs/TenantOS-Kit/evidence/application/auth-failures.json, docs/FRONTEND_REFERENCE_REPORT.md

foundations: frontend/reference-lab/Foundations.jsx, frontend/reference-lab/specimen.css, frontend/src/styles/variables.css, frontend/src/styles/global.css, frontend/src/components/Primitives.jsx. cd frontend && node reference-lab/check-foundations.mjs. Next F3.1–3, then F4.1.

layouts: frontend/reference-lab/Layouts.jsx, frontend/reference-lab/layouts.css, frontend/src/utils/navigation.js, frontend/src/components/Topbar.jsx, frontend/src/components/QuickJump.jsx, frontend/reference-lab/check-jump.mjs. cd frontend && node reference-lab/check-layouts.mjs. Next F05 F0107.

feedback: frontend/reference-lab/Feedback.jsx, frontend/reference-lab/Foundations.jsx, frontend/src/components/FieldFeedback.jsx, frontend/src/components/StateFeedback.jsx, frontend/src/components/ToastProvider.jsx. cd frontend && node reference-lab/check-feedback.mjs. Next F06 F0138.

data: frontend/reference-lab/DataViews.jsx, frontend/reference-lab/Foundations.jsx, frontend/src/components/FilterChips.jsx. cd frontend && node reference-lab/check-data.mjs. Next F07 and F08.

F08 check-controls.mjs passed. F09 complete. Continue F10.

avatars: frontend/reference-lab/Foundations.jsx, frontend/reference-lab/Controls.jsx, frontend/reference-lab/Feed.jsx, frontend/reference-lab/check-controls.mjs, frontend/reference-lab/check-feed.mjs. cd frontend && node reference-lab/check-avatars.mjs. Next F10.1–3.

analytics: frontend/reference-lab/Analytics.jsx, frontend/reference-lab/Foundations.jsx, frontend/src/features/dashboard/components/UsageTrend.jsx. cd frontend && node reference-lab/check-analytics.mjs. Next F11 F0235.
F11 frontend/reference-lab/patterns.jsx, docs/TenantOS-Kit/evidence/account.json
F12 frontend/src/features/branding/pages/BrandingSettingsPage.jsx, frontend/tests/brandingValidation.test.jsx, frontend/reference-lab/check-branding.mjs
F13 frontend/src/features/users/pages/UsersPage.jsx, frontend/src/contexts/ThemeContext.jsx, frontend/src/hooks/useApiResource.js, frontend/tests/requestLifecycle.test.jsx, frontend/reference-lab/check-filters-app.mjs, frontend/src/features/branding/pages/BrandingSettingsPage.jsx
F14 frontend/src/services/apiClient.js, frontend/src/services/apiError.js, frontend/tests/apiClient.test.js, frontend/scripts/check-auth-contract.mjs, frontend/scripts/check-cookie-session.mjs

hooks: frontend/reference-lab/HookExamples.jsx, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-hooks.mjs. Next F16 F0298.

recipes: frontend/reference-lab/MotionRecipes.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-recipes.mjs. Next F17 F0325.
F18 frontend/reference-lab/check-reflow.mjs, docs/TenantOS-Kit/evidence/application/reflow.json, frontend/reference-lab/audit-app.mjs
F19 frontend/tests/defensiveReview.test.js, frontend/tests/returnPath.test.js, frontend/src/services/tokenStore.js, frontend/scripts/check-cookie-session.mjs, docs/FRONTEND_INTEGRATION.md
F20 frontend/tests/brandingValidation.test.jsx, frontend/tests/uiReview.test.jsx, frontend/scripts/check-workflows.mjs, frontend/reference-lab/check-branding.mjs, docs/TenantOS-Kit/evidence/comparison.json
F22 frontend/src/components/AppShell.jsx, frontend/src/hooks/useDialogFocus.js, frontend/src/hooks/useApiResource.js, frontend/src/features/dashboard/pages/DashboardPage.jsx, frontend/reference-lab/check-reflow.mjs, frontend/reference-lab/check-recipes.mjs
F23 frontend/package.json, frontend/reference-lab/README.md, frontend/reference-lab/check-index.mjs, frontend/reference-lab/Analytics.jsx
F24 docs/FRONTEND_REFERENCE_REPORT.md, frontend/reference-lab/check-hooks.mjs, frontend/reference-lab/audit-app.mjs, frontend/reference-lab/README.md
F25 docs/FRONTEND_REFERENCE_REPORT.md, frontend/reference-lab/check-hooks.mjs, frontend/reference-lab/audit-app.mjs, frontend/reference-lab/README.md

directory: frontend/reference-lab/WorkspaceNav.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-directory.mjs. Next FX02 F0500.

access-forms: frontend/reference-lab/AccessForms.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-access-forms.mjs. Next FX03 F0502.

delivery: frontend/reference-lab/Delivery.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-delivery.mjs. Next FX04 F0504.

records: frontend/reference-lab/Records.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-records.mjs. Next FX05 F0506.

collaboration: frontend/reference-lab/Collaboration.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-collaboration.mjs. Next FX06 F0508.

reporting: frontend/reference-lab/Reporting.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-reporting.mjs. Next FX07 F0510.

overlays: frontend/reference-lab/Overlays.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-overlays.mjs. Next FX08 F0512.

writing: frontend/reference-lab/Writing.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-writing.mjs. Next FX09 F0514.

media-tools: frontend/reference-lab/MediaTools.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-media-tools.mjs. Next FX10 F0516.

textures: frontend/reference-lab/Textures.jsx, frontend/reference-lab/specimen.css, frontend/reference-lab/Foundations.jsx. cd frontend && node reference-lab/check-textures.mjs. Next FX11 F0518.
F27 frontend/reference-lab/patterns.jsx, frontend/reference-lab/check-index.mjs, docs/TenantOS-Kit/evidence/registry.json

R09 frontend/reference-lab/Scroll.jsx, frontend/reference-lab/scroll.css, frontend/reference-lab/scroll.json, frontend/reference-lab/check-scroll.mjs, docs/TenantOS-Kit/evidence/scroll.json. cd frontend && node reference-lab/check-scroll.mjs. Next R10-001 R0484.

R10 frontend/reference-lab/GalleryStudies.jsx, frontend/reference-lab/gallery.css, frontend/reference-lab/gallery.json, frontend/reference-lab/check-gallery.mjs, docs/TenantOS-Kit/evidence/gallery.json, frontend/reference-lab/tide.webm. cd frontend && node reference-lab/check-gallery.mjs. Next R11-001 R0515.

R11 frontend/reference-lab/PointerStudies.jsx, frontend/reference-lab/pointer.css, frontend/reference-lab/pointer.json, frontend/reference-lab/check-pointer.mjs, docs/TenantOS-Kit/evidence/pointer.json. cd frontend && node reference-lab/check-pointer.mjs. Next R12-001 R0547.

R12 frontend/reference-lab/VectorStudies.jsx, frontend/reference-lab/vectors.css, frontend/reference-lab/vectors.json, frontend/reference-lab/check-vectors.mjs, docs/TenantOS-Kit/evidence/vectors.json. cd frontend && node reference-lab/check-vectors.mjs. Next R13-001 R0578.

R13 frontend/reference-lab/Onboarding.jsx, frontend/reference-lab/onboarding.css, frontend/reference-lab/onboarding.json, frontend/reference-lab/check-onboarding.mjs, docs/TenantOS-Kit/evidence/onboarding.json, frontend/src/features/users/components/InviteUserDialog.jsx, frontend/scripts/check-workflows.mjs, frontend/reference-lab/filters.js. cd frontend && node reference-lab/check-onboarding.mjs. Next R14-001 R0606.

R14 frontend/reference-lab/StatusStudies.jsx, frontend/reference-lab/status.css, frontend/reference-lab/status.json, frontend/reference-lab/check-status.mjs, docs/TenantOS-Kit/evidence/status.json. cd frontend && node reference-lab/check-status.mjs. Next R15-001 R0643.

R15 frontend/reference-lab/DataStudies.jsx, frontend/reference-lab/charts.css, frontend/reference-lab/charts.json, frontend/reference-lab/check-charts.mjs, docs/TenantOS-Kit/evidence/charts.json. cd frontend && node reference-lab/check-charts.mjs. Next R16-001 R0673.

R16 frontend/reference-lab/Widgets.jsx, frontend/reference-lab/widgets.css, frontend/reference-lab/widgets.json, frontend/reference-lab/check-widgets.mjs, docs/TenantOS-Kit/evidence/widgets.json, frontend/reference-lab/widgetChecks.json. cd frontend && node reference-lab/check-widgets.mjs. Next R17-001 R0745.

R17 frontend/reference-lab/ChatStudies.jsx, frontend/reference-lab/chat.css, frontend/reference-lab/chat.json, frontend/reference-lab/check-chat.mjs, docs/TenantOS-Kit/evidence/chat.json, frontend/reference-lab/filters.js. cd frontend && node reference-lab/check-chat.mjs. Next R18-001 R0764.

R18 frontend/reference-lab/Devices.jsx, frontend/reference-lab/devices.css, frontend/reference-lab/devices.json, frontend/reference-lab/check-devices.mjs, docs/TenantOS-Kit/evidence/devices.json, frontend/reference-lab/Viewport.jsx, frontend/reference-lab/THREE-LICENSE.txt. cd frontend && node reference-lab/check-devices.mjs. Next R19-001 R0783.

R19 frontend/reference-lab/Geometry.jsx, frontend/reference-lab/geometry.css, frontend/reference-lab/geometry.json, frontend/reference-lab/check-geometry.mjs, docs/TenantOS-Kit/evidence/geometry.json, frontend/reference-lab/Viewport.jsx, frontend/reference-lab/pyramid.gltf, frontend/reference-lab/packed.json. cd frontend && node reference-lab/check-geometry.mjs. Next R20-001 R0819.

R20 frontend/reference-lab/LightStudies.jsx, frontend/reference-lab/lighting.css, frontend/reference-lab/lighting.json, frontend/reference-lab/check-lighting.mjs, docs/TenantOS-Kit/evidence/lighting.json, frontend/reference-lab/Viewport.jsx, frontend/reference-lab/check-viewport-fallback.mjs, docs/TenantOS-Kit/evidence/viewport-fallback.json. cd frontend && node reference-lab/check-lighting.mjs. Next R21-001 R0854.

R21 frontend/reference-lab/Simulation.jsx, frontend/reference-lab/simulation.css, frontend/reference-lab/simulation.json, frontend/reference-lab/check-simulation.mjs, docs/TenantOS-Kit/evidence/simulation.json, frontend/reference-lab/LocalAudio.jsx, frontend/reference-lab/Viewport.jsx, frontend/reference-lab/APACHE-2.0.txt, frontend/reference-lab/package-lock.json. cd frontend && node reference-lab/check-simulation.mjs. Next RX1 R0887.

RX1–4 cd frontend && node reference-lab/check-compositions.mjs. Next product matrix, chapter reviews and final audit. Check R21 with non-silent audio when available.
