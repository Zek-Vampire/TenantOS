# TenantOS Frontend Phase 3.5 Test Matrix

## Before/after

- Before: 28 test files, 317 tests.
- After: 29 test files, 322 tests.
- New file: `frontend/tests/phase35Audit.test.jsx` (5 tests).
- New tests verify: accent-insensitive command search, safe launcher stored-list filtering, stale/invalid logout message rejection, session start time across rotation/new session, invalid/missing last-active timestamp sorting.

## Coverage matrix

| Area | Existing or new coverage | Level | Status / limit |
| --- | --- | --- | --- |
| Cross-tab refresh sharing | `liveAuth.test.js`, `phase3Admin.test.js` | Unit client simulation | PASS; no real multi-tab browser test |
| Web Locks available | `phase3Admin.test.js` | Unit stub | PASS, one refresh request |
| Web Locks missing fallback | `phase3Admin.test.js` | Unit stub | PASS, conservative fallback |
| Logout propagation | `phase35Audit.test.jsx` | Unit React + synthetic BroadcastChannel | PASS; real BroadcastChannel not browser-tested |
| Stale/invalid logout message | `phase35Audit.test.jsx` | Unit React + synthetic BroadcastChannel | PASS |
| Session rotation start time | `phase35Audit.test.jsx` | Unit tokenStore | PASS |
| Concurrent 401 / rotation / logout race | `liveAuth.test.js` | Unit client simulation | PASS |
| Cookie session | `scripts/check-cookie-session.mjs` | Intercepted browser HTTP | PASS |
| Auth HTTP contract | `scripts/check-auth-contract.mjs` | Intercepted browser HTTP | PASS |
| Tenant switching / stale response | `tenantIsolation.test.jsx`, `requestLifecycle.test.jsx`, `tenantRouting.test.jsx` | Unit React | PASS |
| Permission boundaries | `usePermission.test.jsx`, `authorization.test.js`, `billingGating.test.jsx` | Unit React / pure | PASS |
| Member sorting | `orderMembers.test.js`, `phase3Admin.test.js`, `phase35Audit.test.jsx` | Pure | PASS |
| Saved view validation/isolation | `phase3Admin.test.js` | Pure normalization | PASS; storage isolation by key reviewed |
| Member selection scope | Source review only | None added | FIXED; direct component test missing |
| Bulk permission/target revalidation | Source review + `check-workflows.mjs` all-success demo path | Intercepted mock browser workflow | PARTIAL; forced partial failure missing |
| Command palette keyboard/accent | `premiumExperience.test.jsx`, `phase35Audit.test.jsx`, workflows | Unit React + browser | PASS |
| Workspace slug safety | `hostname.test.js`, `phase35Audit.test.jsx`, workflows | Pure + React + browser | PASS |
| Demo/live separation | `mockPolicy.test.js`, `check-live-boundary.mjs`, `check-workflows.mjs` | Unit + production browser | PASS |
| Activity filtering | Source review + focused screenshot | Manual browser capture | No dedicated automated filter test |
| Accessibility keyboard/reflow | `uiReview.test.jsx`, `check-reflow.mjs`, workflows | Unit + browser | PASS for covered cases |
| Contrast | `check-palette.mjs` | CSS palette calculation | PASS sampled; not full WCAG |
| Screenshot gallery | `check-gallery.mjs`, `ui:screenshots` | Browser + offline HTML | PASS |
| Backend gates | `liveAuth.test.js`, `mockPolicy.test.js`, `check-live-boundary.mjs` | Unit + production browser | PASS |

## Not tested

- Real multi-tab Playwright refresh/logout races.
- Tab close while holding/awaiting a lock.
- Lost response after cookie rotation across real tabs.
- Browser becoming inactive and resuming during auth.
- Forced partial bulk failure and browser navigation during bulk action.
- 100 / 1,000 / 5,000 record runtime benchmarks.
- Screen-reader speech, physical devices, native 200% zoom and full touch matrix.
- Live backend integration or live RBAC enforcement.
