# TenantOS Frontend Phase 6 Plan

## Objective

Verify the TenantOS frontend against the latest teammate branches, reconcile contracts, and activate only separately approved and fully verified backend operations. No Phase 7 work.

## Starting state (2026-12-27)

- Working branch: `Nitesh`, HEAD `a4b8c189121dd937f1ce1fcd72df292a8e3173bf`. Phase 5 was uncommitted on top of it.
- Remote heads rechecked with `git ls-remote`:
  - `Nitesh` `a4b8c189121dd937f1ce1fcd72df292a8e3173bf`
  - `Godson` `b871f0c08a78924d7d754b7cd48b3d1cd76a3c6d` (local tracking ref was stale at `b17778c`)
  - `Siddharth` `e5820ee9e2e563a279841b1f5788e6d07d2ef798` (local tracking ref was stale at `a057004`)
  - `Rojin` `3baf52cc06a9c18243c6c34151fa9970dc6cf053` (local tracking ref was stale at `7e893c6`)
  - `main` `65ccd6f3245dfcf25d7549b407cea82b73698b34` (unchanged)
- Baseline: `npm test` 33 files / 366 tests; `npm run build` passed; total 589,047 bytes; entry JS 303,365 bytes / 94,692 gzip; CSS 146,453 bytes / 25,206 gzip; gallery 114 images / 44 views.
- Git restrictions: no stage, commit, push, branch switch, stash, reset, merge, fetch into the working repo, or deletion of untracked files. Teammate branches were exported read-only to a disposable temp directory with `git clone` and worktrees.

## Isolation strategy

- Disposable temp root: `%TEMP%/tenantos-phase6` (git bash `/tmp/tenantos-phase6`). Nothing outside the project was changed except this temp root.
- Disposable MongoDB 6.0.14 from the local npm/mongodb binary cache on `127.0.0.1:27018` with a fresh data directory. Docker daemon was unavailable.
- Node 26.13.1 for backend runs via `npx node@26.13.1`; host Node 24.11.1 for frontend commands.
- Assembly: Godson HTTP layer + Siddharth service/composition layer + Rojin database package (see report). No teammate file was edited. No arbitrary merge order was used.

## Phases

1. **6A Discovery** — branch heads, docs, routes, composition, contract matrix.
2. **6B Environment** — temp assembly, disposable MongoDB, dependency install.
3. **6C Live auth** — real HTTP/browser checks of tenant, login, me, refresh, logout.
4. **6D Multi-tab** — real browser multi-tab test against the combined backend.
5. **6E Security gates** — confirm CORS, origin, logout-all and provisioning blockers from source and live tests.
6. **6F–6J** — logout-all, frontend-origin, RBAC, analytics/billing/notifications, recovery: keep blocked unless every prerequisite passes. None were activated.
7. **6K Frontend hardening** — inspect client/auth/tenant/authorization code, fix confirmed defects.
8. **6L Tests** — regression tests and browser checks in Chromium, Firefox and WebKit.
9. **6M Performance and build** — lazy-load a nonessential overlay, measure, run all checks, restore production build, refresh screenshots.
10. **6N Reports** — plan, API matrix, report, test matrix, team handoff.

## Progress

- [x] Branch heads and docs inspected.
- [x] API/contract matrix created.
- [x] Isolated assembly and disposable MongoDB started.
- [x] Combined backend, database and integration suites run.
- [x] Real browser-to-Express-to-MongoDB journey run (Acme + Globex).
- [x] Real multi-tab browser check written and run in Chromium, Firefox and WebKit.
- [x] Cross-tab logout defect confirmed and fixed.
- [x] Notification centre lazy-loaded and bundle measured.
- [x] All existing frontend checks and screenshots rerun.
- [x] Production build restored.
- [x] Phase 6 docs written.

## Outcome summary

No new backend operation was activated. Existing live auth/tenant operations were reverified against the combined assembly. Logout-all, frontend-origin, RBAC administration, recovery and analytics remain gated by teammate-owned issues and pending CSRF/Origin policy approval.
