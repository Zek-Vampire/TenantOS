# TenantOS Frontend Phase 5 Plan

## Starting repository state (2026-12-27)

- Branch: `Nitesh`.
- Actual HEAD at the start of Phase 5: `a4b8c18` (`feat(frontend): enhance TenantOS administration, analytics and session security`). The Phase 3, Phase 3.5 and Phase 4 changes are already committed in this commit; `git status --short` reports a clean working tree (0 entries). The prompt expected `bb14c25` with 89 working-tree entries; the real repository state differs. No Git mutation was performed to change that state.
- Reference Studio stays isolated. Backend, database and teammate source are not modified.
- Mock-mode build is used for browser captures. The production build is restored at the end.

## Baseline (measured before Phase 5 edits)

- `npm test`: 31 files, 341 tests passed.
- `npm run build`: 115 modules, 518,730 bytes total.
- `node reference-lab/audit-bundle.mjs`: entry JS 278,752 bytes / 87,791 gzip; CSS 131,747 bytes / 22,907 gzip.
- Gallery baseline: 91 images / 31 views.

## Existing Phase 5 functionality found

- Topbar with QuickJump command palette, theme toggle, demo switcher and account menu (email, role, workspace address, session context, sign out).
- ToastProvider for transient feedback, NetworkNotice for offline state.
- SetupChecklist with local progress, dismiss and reset; branding live preview, draft reset, validation and feature flags.
- Dashboard layout preferences keyed by tenant and account only (no demo/live mode scope).
- Session context menu already shows verified workspace hostname and demo/live session type.

## Planned changes

1. **5A verification**: browser CSV download check, dashboard preference mode isolation with safe legacy migration, bulk-failure component coverage, browser interaction timing, evidence inventory.
2. **5B notification centre**: local notice model, scoped read/dismiss state, topbar trigger and dialog, honest sources (browser connectivity, derived pending-invitation and quota notices from existing demo data). No server notification API.
3. **5C onboarding**: extend SetupChecklist with a permission-aware, target-resolved guided tour; scoped minimal progress; skip/finish/restart.
4. **5D Brand Studio**: preview context/size/theme controls, sign-in preview, contrast feedback, colour reset, unsaved-change indicator, discard confirmation and navigation warning, logo fallback.
5. **5E preferences centre**: appearance (existing theme), table density, motion reduction (system always wins), dashboard layout reset, tutorial restart; scoped versioned storage.
6. **5F help centre**: searchable local help topics, current-page help, shortcut reference, tour restart, demo/live and unavailable-feature explanations; QuickJump integration, lazy-loaded.
7. **5G account menu**: extend with Preferences and Help entries; keep existing verified fields only.
8. **5H error/recovery**: cover storage failure notes, logo load failure, tour target absence, export errors.
9. **5I/5J/5K/5L/5M/5N**: styling, security review, tests, browser/accessibility checks, bundle budget, screenshots and docs.

## Progress

- [x] Baseline tests/build recorded.
- [x] Phase 5A baseline inspection.
- [x] Pure modules + tests.
- [x] Notification centre.
- [x] Guided onboarding.
- [x] Brand Studio.
- [x] Preferences centre.
- [x] Help and account experience.
- [x] Browser verification, screenshots, docs.
- [x] Browser verification script (`scripts/check-phase5-verification.mjs`) passes for Chromium, Firefox and WebKit.
- [x] Production build restored and re-audited.

## Known limitations / blockers

- No live notification API, live analytics, audit, directory, granular RBAC or logout-all contract; these stay blocked.
- Browser fault injection for in-bundle mock bulk handlers is unavailable without production test hooks; component-level coverage and documentation are used.
- Screen-reader speech and physical-device tests are not available in this environment.
- Entry JS gzip grew by 6,901 bytes (87,791 -> 94,692) and CSS by 2,299 bytes; total bundle 589,047 bytes (13.6% above baseline). Justified by lazy-loaded notification, onboarding, preferences and help modules plus Phase 5 styles.