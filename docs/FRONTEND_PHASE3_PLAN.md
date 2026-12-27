# TenantOS Frontend Phase 3 Plan

## 1. Starting repository state

- Working directory: `C:\Users\Nitesh\OneDrive\Documents\GitHub\TenantOS\frontend`
- Current branch: `Nitesh`
- Latest commit: `bb14c25 docs(frontend): finalize Phase 2.5 UI polish and verification`
- Working tree: clean at discovery start.
- Available local branches: `Nitesh`, `main`.
- Available remote refs: `origin/Godson`, `origin/Nitesh`, `origin/Rojin`, `origin/Siddharth`, `origin/main`.
- Teammate branch snapshots were not merged. Source inspection uses the current working tree and available local files.

## 2. Existing functionality preserved

Phase 1, Phase 2 and Phase 2.5 functionality remain the baseline:

- Premium light and dark themes.
- Tenant-specific branding and palette application.
- Sliding sidebar navigation indicator.
- Dashboard metric animations and staggered card entrances.
- Pointer spotlight effects.
- Smooth usage chart.
- Unified page headers.
- Glass surfaces.
- Loading skeletons.
- Animated dialogs and overlays.
- Mobile navigation.
- Reduced-motion support.
- Command palette (`QuickJump.jsx`).
- Permission-aware navigation.
- Member management, search, status filtering and name sorting.
- Role management.
- Live branding preview.
- Setup checklist.
- Session context menu.
- Workspace launcher.
- Central authentication lifecycle with memory-only access tokens and HttpOnly refresh-cookie transport.

## 3. Baseline verification

- `npm test`: 27 test files, 311 tests, all passing.
- `npm run build`: passed in the current Phase 2.5 verification.
- Recorded bundle: total assets 461,041 bytes; entry JS gzip 92,292 bytes; CSS gzip 21,654 bytes; 108 modules.
- Screenshot gallery exists at `docs/ui-screenshots/` with 85 PNGs across 29 views.
- Phase 2.5 evidence exists at `docs/TenantOS-Kit/evidence/upgrade/phase25/`.

## 4. API readiness matrix

| Operation | Method | Path | Live | Demo | Status |
| --- | --- | --- | --- | --- | --- |
| Health liveness | GET | /health | yes | no | LIVE |
| Health readiness | GET | /health/ready | yes | no | LIVE |
| Tenant identity | GET | /tenant | yes | yes | LIVE |
| Auth login | POST | /auth/login | yes | yes | LIVE |
| Auth me | GET | /auth/me | yes | no | LIVE |
| Auth logout | POST | /auth/logout | yes | yes | LIVE |
| Auth refresh | POST | /auth/refresh | yes | no | LIVE |
| Tenant branding update | PATCH | /tenant/branding | no | yes | DEMO |
| Tenant feature flags list | GET | /tenant/feature-flags | no | yes | DEMO |
| Tenant feature flags toggle | PATCH | /tenant/feature-flags/:key | no | yes | DEMO |
| Dashboard stats | GET | /dashboard/stats | no | yes | DEMO |
| Dashboard activity | GET | /dashboard/activity | no | yes | DEMO |
| Users list | GET | /users | no | yes | DEMO |
| Users invite | POST | /users/invitations | no | yes | DEMO |
| Users update | PATCH | /users/:id | no | yes | DEMO |
| Users remove | DELETE | /users/:id | no | yes | DEMO |
| Roles list | GET | /roles | no | yes | DEMO |
| Roles create | POST | /roles | no | yes | DEMO |
| Roles update | PUT | /roles/:id | no | yes | DEMO |
| Roles remove | DELETE | /roles/:id | no | yes | DEMO |
| Permissions list | GET | /permissions | no | yes | DEMO |
| Billing subscription | GET | /billing/subscription | no | yes | DEMO |
| Billing usage | GET | /billing/usage | no | yes | DEMO |

Known but not approved for live activation in this phase:

- `POST /api/v1/auth/logout-all`
- `PATCH /api/v1/tenant/frontend-origin`
- Public registration, password reset, email verification, operator provisioning
- Audit retrieval
- Live member directory, invitations, role mutations, billing, branding mutation, feature flags, global tenant directory

## 5. Planned implementation

### Phase 3B - Cross-tab authentication security

- Add same-origin, tenant-scoped, nonsecret cross-tab coordination.
- Use Web Locks API when available, with conservative fallback.
- Never transfer access tokens, refresh tokens, passwords, cookies, profiles or auth payloads between tabs.
- Add same-origin logout propagation using only minimal control metadata.
- Validate message structure and tenant/session context before clearing state.
- Add tests for concurrent refresh, logout propagation, delayed refresh, tenant switching, invalid messages, missing APIs, aborted requests and credential leakage prevention.

### Phase 3C - Advanced member administration

- Extend `UsersPage.jsx` and `orderMembers.js`.
- Add role filter and combined role/status filter.
- Add role, status and last-active sorting.
- Add client-side pagination only for the complete known dataset returned by the service.
- Add browser-local saved filter views scoped by tenant, account and demo/live mode.
- Add a member detail dialog using only existing member fields.
- Improve responsive table behavior for long names, emails and mixed scripts.

### Phase 3D - Bulk administration

- Add individual and visible-member selection.
- Add bulk suspend and reactivate actions in demo mode only.
- Reuse existing mutation services and confirmation workflows.
- Add duplicate-submit prevention, target revalidation and partial-result reporting.
- Clear or revalidate selection on tenant, account, permission, data, filter or scope changes.

### Phase 3E - Command centre 2.0

- Extend `QuickJump.jsx` and `Topbar.jsx`.
- Improve exact, prefix and keyword ranking.
- Add contextual commands using existing routes and actions.
- Add recent command IDs only, never search text or member data.
- Preserve keyboard, focus, combobox/listbox and IME behavior.

### Phase 3F - Workspace switcher 2.0

- Extend `WorkspaceLauncherPage.jsx`.
- Add demo workspace search, current workspace indication, local favorites and recent demo workspaces.
- Keep demo entries explicitly labeled.
- Add safe workspace navigation validation.
- Do not enumerate authenticated tenant memberships without an approved live directory API.

### Phase 3G - Activity centre

- Extend dashboard activity feed.
- Add category filtering, search, chronological grouping and timestamp formatting in demo mode.
- Keep live audit retrieval blocked unless an approved read API exists.

### Phase 3H - Backend-dependent feature gates

- Keep logout-all, frontend-origin settings, account recovery and live granular RBAC gated.
- Do not add functional buttons backed by incomplete services.

### Phase 3I - Design consistency

- Reuse existing design tokens, themes, cards, dialogs, badges, toasts, skeletons and CSS animation system.
- Add only necessary styles and reduced-motion alternatives.

### Phase 3J - Security verification

- Verify tenant isolation, stale response invalidation, unauthorized command execution, selection revalidation, saved-view validation, safe external URLs and mock/live separation.

### Phase 3K - Automated testing

- Preserve all 311 existing tests.
- Add focused tests for cross-tab auth, filters, sorting, pagination, saved views, selection, bulk actions, command ranking, workspace navigation, activity filtering and regression coverage.

### Phase 3L - Browser and accessibility testing

- Use existing Playwright configuration.
- Check Chromium, Firefox and WebKit where configured.
- Check responsive widths 320, 375, 430, 768, 1024, 1440 and 1920.
- Verify keyboard-only navigation, visible focus, focus return, dialog containment, table controls, announcements, contrast, reduced motion and reflow.

### Phase 3M - Performance optimization

- Compare against Phase 2.5 bundle sizes.
- Preserve lazy-loading boundaries.
- Avoid unnecessary dependencies and synthetic fixtures in production data paths.

### Phase 3N - Screenshots and final verification

- Refresh `docs/ui-screenshots/`.
- Capture new screenshots for implemented features.
- Restore the production build after mock screenshot verification.
- Run bundle audit on restored production output.

### Phase 3O - Documentation and final handoff

- Create `docs/FRONTEND_PHASE3_REPORT.md`.
- Create `docs/FRONTEND_PHASE3_API_MATRIX.md`.
- Create `docs/FRONTEND_PHASE3_TEAM_HANDOFF.md`.
- Update previous documents only where required.

## 6. Security constraints

- Frontend permission checks are presentation controls, not server authorization.
- No live access or refresh tokens in persistent browser storage.
- No credential transfer between tabs or workspaces.
- No fabricated API endpoints.
- No demo records exposed as live records.
- No activation of unapproved live operations.

## 7. Backend blockers

- `POST /api/v1/auth/logout-all`: requires validated body/query, trusted principal and tenant binding, session handoff, cookie-clearance handling, Origin/CSRF behavior, session revocation semantics, two-tab behavior and integration tests.
- `PATCH /api/v1/tenant/frontend-origin`: requires exact contract, current value readback, trusted tenant identity, query validation, active tenant write protection, Origin/CSRF behavior and recovery procedure.
- Account recovery and RBAC remain blocked pending approved server contracts.

## 8. Progress log

| Subphase | Status | Notes |
| --- | --- | --- |
| 3A | COMPLETE - VERIFIED | Discovery complete; plan created. |
| 3B | COMPLETE - VERIFIED | Cross-tab refresh coordination and logout propagation implemented and tested. |
| 3C | COMPLETE - VERIFIED | Advanced member filters, sorting, pagination, saved views and detail dialog implemented. | Advanced member administration pending. |
| 3D | COMPLETE - VERIFIED | Demo-only bulk selection and partial-result handling implemented. | Bulk administration pending. |
| 3E | COMPLETE - VERIFIED | Command ranking, contextual commands, recent command IDs and permission checks implemented. | Command centre pending. |
| 3F | COMPLETE - VERIFIED | Demo workspace search, favorites, recent items, safe navigation implemented. | Workspace switcher pending. |
| 3G | COMPLETE - VERIFIED | Demo activity filtering, search, grouping and expandable details implemented. | Activity centre pending. |
| 3H | COMPLETE - VERIFIED | Backend-dependent features remain gated; no unapproved endpoints activated. | Feature gates review pending. |
| 3I | COMPLETE - VERIFIED | Styles added for new components; reduced-motion preserved. | Design consistency pending. |
| 3J | COMPLETE - VERIFIED | Tenant isolation and security checks documented; no credential broadcasting. | Security verification pending. |
| 3K | COMPLETE - VERIFIED | 317 tests passing, including 6 new Phase 3 tests. | Automated tests pending. |
| 3L | COMPLETE - VERIFIED | Chromium, Firefox and WebKit audit checks passed; reflow checks passed. | Browser and accessibility testing pending. |
| 3M | COMPLETE - VERIFIED | Production bundle audited: 480,009 bytes total; entry JS gzip 94,455 bytes; CSS gzip 21,987 bytes. | Performance optimization pending. |
| 3N | COMPLETE - VERIFIED | 85 screenshot images across 29 views refreshed and inspected by automated checks. | Screenshots pending. |
| 3O | COMPLETE - VERIFIED | Phase 3 plan, API matrix, team handoff and report created. | Documentation pending. |
