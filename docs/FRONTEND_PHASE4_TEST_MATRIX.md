# TenantOS Frontend Phase 4 Test Matrix

## Before and after

- Before: 29 test files, 322 tests passing.
- After: 31 test files, 341 tests passing.
- New files: `frontend/tests/phase4Analytics.test.js` (12 tests) and `frontend/tests/phase4Ui.test.jsx` (7 tests). All 322 existing tests still pass.

## Automated unit and component coverage

| Area | Test | Level | Status / limit |
| --- | --- | --- | --- |
| Usage summary, invalid/missing/zero values, overage, quota cap | `phase4Analytics.test.js` | Pure | PASS |
| Date range filtering, inclusive bounds, reversed bounds, invalid dates | `phase4Analytics.test.js` | Pure | PASS |
| Period comparison, incomplete history, zero baseline, invalid size | `phase4Analytics.test.js` | Pure | PASS |
| Seat utilization: unlimited, missing, zero, attention, over, invalid | `phase4Analytics.test.js` | Pure | PASS |
| Workspace health categories, no score, source labels, unavailable categories | `phase4Analytics.test.js` | Pure | PASS |
| Insights: top route, quota, seats, membership, peak day, change, unavailable comparison, no data | `phase4Analytics.test.js` | Pure | PASS |
| Layout preferences: allowlist, version, dedupe, required widgets, permissions | `phase4Analytics.test.js` | Pure | PASS |
| Preference storage: persistence, tenant/account isolation, corrupted JSON, unavailable storage | `phase4Analytics.test.js` | Pure with in-memory storage | PASS |
| Widget move/hide edge cases and reset defaults | `phase4Analytics.test.js` | Pure | PASS |
| CSV escaping, quotes, line breaks, formula-injection prefixes, numbers | `phase4Analytics.test.js` | Pure | PASS |
| CSV row builder and filename sanitization | `phase4Analytics.test.js` | Pure | PASS |
| Chart keyboard arrow/Home/End/Enter/Escape, point selection, live region | `phase4Ui.test.jsx` | React Testing Library | PASS |
| Chart range select, custom range, reversed empty state, comparison text | `phase4Ui.test.jsx` | React Testing Library | PASS |
| Stat cards unavailable values, no zero placeholders, no links without permission | `phase4Ui.test.jsx` | React Testing Library | PASS |
| Workspace health permission-gated actions and source labels | `phase4Ui.test.jsx` | React Testing Library | PASS |
| Layout editor checkboxes, move up/down, disabled edges, required widget note | `phase4Ui.test.jsx` | React Testing Library | PASS |
| Usage report filter, sort, scope label, empty state, demo label | `phase4Ui.test.jsx` | React Testing Library | PASS |
| Usage report export call, object URL revoke, notice text | `phase4Ui.test.jsx` | React Testing Library with stubbed URL and anchor click | PASS; real file download not verified |
| Billing page gate and existing billing behaviour | `billingGating.test.jsx` | React Testing Library | PASS |
| Existing dashboard card values and reduced-motion rendering | `premiumExperience.test.jsx` | React Testing Library | PASS |

## Real-browser checks run

| Check | Result | Notes |
| --- | --- | --- |
| `npm test` | 341 / 341 passed | 31 files |
| `npm run ui:screenshots` | 91 images / 31 views | Mock build; two new views (`dashboard-week`, `dashboard-layout`) |
| `node scripts/capture-phase4-evidence.mjs` | 16 images | Phase 4 evidence folder |
| `node reference-lab/audit-app.mjs` | PASS | Two tenants, five routes, four widths, filter and draft recovery |
| `node reference-lab/check-palette.mjs` | PASS, minimum contrast 7.0047 | Sampled CSS palette calculation, not full WCAG |
| `node reference-lab/check-engines.mjs` | PASS | Chromium (via capture), Firefox and WebKit, both demo tenants |
| `node reference-lab/check-reflow.mjs` | PASS, 70 layouts | No horizontal overflow at tested widths |
| `node scripts/check-workflows.mjs` | PASS | Includes dashboard chart keyboard, role, settings, theme, mobile nav, denial, history |
| `node scripts/check-gallery.mjs` | PASS | 91 offline images, manifest, filters and lightbox |
| `node scripts/check-auth-contract.mjs` | PASS | Intercepted login, retry, profile, denial, expiry, logout, workspace errors |
| `node scripts/check-cookie-session.mjs` | PASS | Intercepted cookie rotation, reload, expiry, tenant isolation, logout |
| `node scripts/check-phase4-verification.mjs` | PASS | Multi-tab fixture checks; see below |
| `node scripts/check-live-boundary.mjs` | PASS | Production build, no protected or auth HTTP calls |
| `node reference-lab/audit-bundle.mjs` | PASS | Entry JS gzip 87,791 bytes; CSS gzip 22,907 bytes |
| `git diff --check` | PASS | No whitespace errors; only CRLF notices |

## Multi-tab Playwright verification (`check-phase4-verification.mjs`)

Real Chromium pages in one browser context, live-auth dev build, local loopback auth fixture. **Not a real backend; responses are intercepted fixture data.**

- Tab A signs in; Tab B restores with refresh + me and no login/logout call.
- Simultaneous expiry (clock fast-forward on both tabs): 2 refresh requests across two tabs; both tabs stay authenticated; no logout call.
- Third tab closed during coordination: remaining tabs stay authenticated.
- Live-mode browser storage has no key matching token, refresh, password or user records.
- Tab A sign out clears Tab B through `BroadcastChannel` without a page navigation.
- Context with `navigator.locks` removed restores the session across a reload (conservative fallback).
- Not covered here: delayed logout message after a newer session (unit test only), logout with a failing backend, and cross-device behavior (not applicable; preferences are browser-local).

## Not tested or not verified

- Forced partial bulk failure, mid-flight permission change and stale target during bulk action in a real browser (demo handlers run in-bundle; no test-only production fault hooks were added).
- Real large-dataset browser rendering, React Profiler, long tasks, Lighthouse or frame timing. Only pure helper timings were measured.
- Real file-system CSV download in a browser (export path is covered by unit tests with stubbed URL/anchor).
- Analytics empty/error screenshots in mock mode (mock handlers always return data).
- Screen-reader speech, physical devices, native 200% zoom and full touch matrix.
- Full WCAG compliance (not claimed).
- Live backend analytics, live RBAC or cross-tenant analytics (not available; gated).
