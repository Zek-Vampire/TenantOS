# Combined Week 3 + Week 4 Sprint — Member 3 Day 3 Frontend Plan

Date: 2026-12-30  
Owner: Member 3 — Nitesh  
Working branch: `Nitesh` (`e323b5510464f844e0405564161b816bdc8b68b7`)

## Inspected Branch Snapshots
| Member | Branch | Inspected Commit SHA |
|---|---|---|
| Nitesh (M3) | `Nitesh` | `e323b5510464f844e0405564161b816bdc8b68b7` |
| Godson (M1) | `origin/Godson` | `2a40498edacc4aa28eec5d737a53cd7b7d18d330` |
| Siddharth (M2) | `origin/Siddharth` | `f9ca6e6a74f2b30959ed0701a57d9c4c6e885568` |
| Rojin (M4) | `origin/Rojin` | `7bfb3b4f11ca0b54f607046f32892de733d12303` |

## Verified Frontend Baseline (before Day 3 edits)
- Tests: `38` test files, `404` passed, `0` failed
- Build: `140` modules, `634,890 B` total audited production assets
- Gallery: `114` screenshots across `44` views

## Subphase Plan
| Subphase | Goal | Scope |
|---|---|---|
| 3A | Existing implementation audit | Read Day 1–2 docs, RBAC frontend modules, and teammate backend branches (read-only) |
| 3B | Backend contract reconciliation | Document Godson candidate routes vs Siddharth service vs Rojin repository vs demo endpoints |
| 3C | Membership role assignment | Add accessible confirmation dialog, immutable role keys, descriptions, and eligibility states in `UsersPage.jsx` |
| 3D | Conflict & stale-data handling | Support all 10 RBAC error codes, halt + reload on conflict, never silently retry, reject stale tenant responses |
| 3E | User invitation workflow | Show immutable role keys for custom/system roles, clear stale selected roles, preserve explicit demo-only disclaimer |
| 3F | Feature-flag controls | Keep existing 4 flags, add demo-only label, per-flag `aria-busy` / "Updating…", tenant/seq stale-response guard |
| 3G | Role-management API alignment | Strict DTO normalizers and gated `rbacContract.js` adapter (`LIVE_RBAC_ENABLED = false`) |
| 3H | Permission & session refresh | Keep `AuthContext.can` denying live granular permissions; never derive live grants from role names or storage |
| 3I | Security verification | Test owner/self/suspended/inactive/cross-tenant/revision/malformed/live-gate safeguards |
| 3J | Testing & visual evidence | Add `tests/day3Rbac.test.jsx`, capture `docs/TenantOS-Kit/evidence/day3-rbac/`, run full regression & restore prod build |
| 3K | Documentation & handoff | Produce the 6 Day 3 documentation files with concrete teammate blockers |

## Guardrails
- No Git commits, staging, pushes, merges, resets, stashes, or branch switches.
- No backend or database modifications.
- No unapproved live RBAC routes enabled; no fallback to mocks after failed live requests.
- Preserve completed cinematic motion system and Day 4 billing remains untouched.
