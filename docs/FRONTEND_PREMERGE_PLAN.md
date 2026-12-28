# TenantOS Member 3 Pre-Merge Integration Plan

Date: 2026-12-28
Owner: Member 3 — Nitesh (`Nitesh` branch)
Scope: Pre-merge integration audit, RBAC persistence reconciliation, release gate closure, deployment example correction, regression verification, and teammate handoff. No Day 3 feature implementation, no Week 4 billing work, no backend/database modifications in the active repo, no Git history mutations.

## 1. Exact Inspected Branch Revisions

| Member | Branch | Inspected Commit | Author Date | Layer |
|---|---|---|---|---|
| M1 — Godson | `origin/Godson` | `b871f0c08a78924d7d754b7cd48b3d1cd76a3c6d` | 2026-12-27 18:01 +0530 | Express HTTP layer, middleware, routes, `permission.middleware.js` |
| M2 — Siddharth | `origin/Siddharth` | `7579974ed6e3e7df697c3c183ab7f3f56bf1e9b4` | 2026-12-28 14:02 +0530 | Core services, hybrid auth, provisioning, RBAC policy/services, runtime hooks |
| M3 — Nitesh | `Nitesh` (`origin/Nitesh`) | `f8d0a6466dc9beb5a7d41b0e875f24f26ee67b26` | 2026-12-28 18:49 +0530 | React + Vite frontend, Day 1–2 RBAC UI, neutral dark theme, docs |
| M4 — Rojin | `origin/Rojin` | `8d0c85fe69bda1e985ea8f3cb2bfb7ea3fc7511c` | 2026-12-28 15:16 +0530 | MongoDB layer, RBAC models/repos/seeding, retention rollout |
| Main | `origin/main` | `65ccd6f3245dfcf25d7549b407cea82b73698b34` | Baseline | `LICENSE` only |

> **Offline note:** `git ls-remote` was not run against the network in the sandboxed environment; revisions above are the exact local tracking refs currently fetched in the repository.

## 2. Verified Starting Baseline

- Working branch: `Nitesh` at `f8d0a64` (ahead of earlier `NEXT.md` checkpoint reference `4131b65` and Phase 6 reference `a4b8c18`).
- Working tree before edits: clean for all tracked files; untracked local-only evidence/references under `docs/TenantOS-Kit/evidence/` and `docs/TenantOS-Kit/references/`.
- Runtime tools on host: Node `v24.11.1` (note backend `engines.node` specifies `26.x`), npm `11.6.2`, Git, Docker CLI `29.4.0` (**daemon not running**). Absent: `mongod`, `nginx`, `NVDA` (`nvda.exe`).
- Frontend unit tests: 36 files / 387 tests (Vitest 2.1.9).
- Production bundle (`dist/assets/`): `598,594 B` total (`index-BoKUkKZR.js` `303,316 B` / `95,315 B` gzip; `index-3swynyL3.css` `147,314 B` / `25,030 B` gzip; lazy `NotificationCentre` `4,556 B` / `1,640 B` gzip).
- Screenshot gallery: 44 pages, 114 PNGs (`desktop` 43, `tablet` 35, `mobile` 36), `failures: []`.
- Verification registry (`docs/TenantOS-Kit/progress.json`): 780 verified / 7 blocked / 0 open / 0 invalid / 787 total.
- Open release gates: `U19`, `F07`, `F17`, `U27`, `U35`, `F26`, `RG`.

## 3. Disposable Assembly Plan (Phase C)

Assembled outside the working tree in `<artifact-dir>/scratch/tenantos-premerge/assembly`:
- `assembly/backend/`: base from `origin/Godson:backend` (91 files), overlaid with `origin/Siddharth:backend` (73 files) for the canonical Phase 6 file set (`src/start.js`, `services.js`, `tenant-integration.js`, `tenant-handlers.js`, `tenant-browser.js`, `provision-worker.js`, `database-bindings.js`, `config/runtime.js`, `utils/service-error.js`, `modules/auth/*`, `modules/rbac`, `modules/tenant/tenant.service.js`, `modules/tenant/frontend-origin.js`, `package*.json`, `integration/`, `scripts/`, `tests/`, `.env.example`).
- `assembly/database/`: exact archive of `origin/Rojin:database` (101 files).
- Exact overlap count between `origin/Godson:backend/` and `origin/Siddharth:backend/`: **27 files** (see `FRONTEND_PREMERGE_REPORT.md` Section C).

## 4. Phase Execution & Checkpoint Status

| Phase | Goal | Status |
|---|---|---|
| A | Repo, branch, doc, and baseline inspection | Done |
| B | RBAC persistence reconciliation (Rojin `8d0c85f` ↔ Siddharth `7579974` ↔ Nitesh `f8d0a64`) | Done (3-way static match verified) |
| C | Isolated assembly + startup check | Partial (assembly + offline contract check done; live `mongod`/Express startup blocked — no running MongoDB/Docker or backend `node_modules` offline) |
| D | API readiness & security reconciliation | Done (all 10 Godson blockers rechecked against `b871f0c` source) |
| E | Auth & multi-tab verification | Partial (mock/fixture auth + cookie + cross-tab Phase 4 scripts ran; live backend run blocked pending isolated backend + MongoDB) |
| F | Live RBAC server authorization (`U35`) | Blocked (no RBAC HTTP routes mounted on Godson `b871f0c`; no live DB) |
| G | Accessibility & screen-reader (`U19`, `F07`, `F17`) | Blocked (no NVDA/VoiceOver on host; step-by-step manual script prepared) |
| H | Deployment & `nginx.conf.example` (`U27`) | Partial (`nginx.conf.example` fixed & hardened; `nginx -t` + live deploy/monitoring/rollback blocked) |
| I | Source provenance & licensing (`RG`) | Partial (lockfiles audited: 195/195 + 2/2 SPDX declared, 0 missing; unreachable external design refs remain open) |
| J | Dependent release acceptance (`F26`) | Blocked (`F07`, `F17`, `U35` remain blocked) |
| K | Frontend regression suite & build restore | Done (with exact sandbox/headless caveats recorded in `FRONTEND_PREMERGE_TEST_MATRIX.md`) |
| L | Verification registry reconciliation | Done (`780/787`, `open: 0`, `invalid: []`, `audit-records.mjs`: `787 692 []`) |
| M–N | Team handoff & consolidated pre-merge docs | Done |
