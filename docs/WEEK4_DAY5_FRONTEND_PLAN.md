# Combined Week 3 + Week 4 Sprint — Day 5 Frontend Plan

**Member:** M3 — Nitesh  
**Branch:** `Nitesh`  
**Starting Commit:** `ac3b8394e2d824c610adb3077d51104ef4e7bc4b`  
**Date:** 2026-12-30

## 1. Objective
Strengthen Day 4's billing & usage presentation for **data correctness, API readiness, independent request lifecycle, error recovery, data provenance, and verification** — without redesigning the UI, adding new dependencies, installing Stripe SDKs, or enabling live billing/metering operations.

## 2. Subphase Execution Plan
| Subphase | Scope | Status |
|---|---|---|
| 5A | Source audit, baseline verification, teammate SHA inspection | Planned / executed |
| 5B | Billing HTTP contract reconciliation (`origin/Godson` @ `c180d9b`) | Executed (`LIVE_BILLING_ENABLED = false`) |
| 5C | Strict allowlisted `cleanUsage` & `cleanSubscription`, impossible calendar dates, reversed period rejection, duplicate bucket handling, safe-integer overflow protection | Implemented |
| 5D | Usage accuracy & reporting (`UsageMetrics`, `UsageReport` reversed-range block, duplicate/ambiguous notices, demo vs plan seat policy copy) | Implemented |
| 5E | Independent billing resource lifecycle (3 `useApiResource` loaders, independent retry, auth-revocation fence across all panels, scope-keyed stale-response protection) | Implemented |
| 5F | Freshness & sync display (separate frontend `fetchedAt` vs backend/demo `lastSyncedAt`, future/unknown/stale > 24h heuristic, read-only refresh) | Implemented |
| 5G | Subscription & billing history alignment (unified `cleanSubscription` onto `normalizeSubscriptionDto`, strict invoice envelope/duplicate-ID errors) | Implemented |
| 5H | Tenant isolation & canonical RBAC (`billing.read`, `billing.update`, fail-closed live permissions) | Verified |
| 5I | Accessibility, responsive widths (`320–1440px`), dark/light themes, reduced motion | Verified |
| 5J | Focused Day 5 test suite (`tests/day5Usage.test.jsx`) | Implemented |
| 5K | Cross-engine Day 5 browser script (`scripts/check-day5-usage.mjs`) | Implemented |
| 5L | Read-only backend integration readiness handoff | Documented |
| 5M–5P | Full regression suite, bundle comparison, screenshots, Day 5 docs | Running / finalizing |

## 3. Hard Boundaries
- No backend or database edits.
- No browser-side usage metering (`POST /billing/usage` never called from React).
- No automatic fallback from live failures to demo fixtures.
- No staging, commits, pushes, branch switches, or Day 6 work.
