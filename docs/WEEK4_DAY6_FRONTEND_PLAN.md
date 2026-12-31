# Combined Week 3 + Week 4 Sprint — Day 6 Frontend Plan

**Member:** M3 — Nitesh  
**Branch:** `Nitesh`  
**Starting Commit:** `26d501b6f0c7b178cceba0fbf9cc257f64798b1a` (Day 5 baseline)  
**Date:** 2026-12-31

## 1. Objective
Complete Member 3's Day 6 frontend refinement & M2 billing synchronization contract alignment — without redesigning the UI, installing Stripe SDKs, adding dependencies, building browser metering/cron workers, or activating live billing (`LIVE_BILLING_ENABLED = false`).

## 2. Subphase Execution Plan
- **6A:** Baseline audit & read-only teammate SHA inspection (`origin/Godson` `c180d9b`, `origin/Siddharth` `cc4a30f`, `origin/Rojin` `e944d00`).
- **6B:** M2 Subscription DTO alignment (all 8 statuses, `intervalCount`, `metered`, `cancelAtPeriodEnd`, `periodStart`, valid `null`, `formatBillingInterval`, zero-decimal `formatMinorUnits`).
- **6C:** M2 Usage DTO alignment (`metric: 'api_requests'` allowlist, `retrying`/`failed`, nullable `lastSyncedAt`, UTC boundary display).
- **6D:** Synchronization status presentation (`pending`, `syncing`, `retrying`, `failed`, `synced`, `unknown` with honest non-fabricated copy).
- **6E:** M2 InvoicePage alignment (distinct `amountDue`/`amountPaid`, signed safe integers, `hasMore` without invented pagination, explicit dual demo/M2 compatibility).
- **6F:** HTTP contract reconciliation matrix (demo vs M1 vs M2 vs proposed vs verified integrated).
- **6G:** Permission-aware navigation audit (fixed `Sidebar.jsx` sliding indicator dependency on `visibleNavKey`; stopped unauthorized tour steps mid-tour in `AssistContext.jsx`).
- **6H:** Action-level authorization audit across Users, Roles, Branding, Billing, Notifications, QuickJump.
- **6I:** Dashboard & responsive refinement (`DashboardPage.jsx` scope fencing + unified M2 `plan-strip` rendering).
- **6J:** Focused tests (`tests/day6IntegrationReadiness.test.jsx`).
- **6K:** M2 `billing-frontend.js` compatibility review (frontend-owned fixtures, no edits to M2 file).
- **6L–6O:** Team handoff, full regression/browser matrix, Day 6 screenshots, gallery refresh, bundle audit, final report.
