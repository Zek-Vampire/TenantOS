# TenantOS Frontend Phase 5 Test Matrix

## Automated tests

- `npm test`: 33 files, 366 tests passing.
- `tests/phase5Logic.test.js`: 11 tests (preference keys, notice allowlist, tour model, brand contrast/colour helpers).
- `tests/phase5Ui.test.jsx`: 14 tests (notification centre, tour, preferences, help, brand studio, responsive/preference isolation).

## Browser verification

- `scripts/check-phase5-verification.mjs`: passes for Chromium, Firefox and WebKit (acme + globex). Covers CSV download, preference isolation/migration, notification centre, tour, preferences, help, account menu, QuickJump, Brand Studio, responsive widths (320–1920), reduced motion, three-engine regression.
- Evidence: `docs/TenantOS-Kit/evidence/application/phase5.json`.

## Existing checks run

| Check | Result |
| --- | --- |
| `npm test` | PASS (366/366) |
| `npm run build` | PASS (production) |
| `check-workflows` | PASS |
| `check-auth-contract` | PASS |
| `check-cookie-session` | PASS |
| `check-live-boundary` | PASS |
| `check-gallery` | PASS (114 images, 44 views) |
| `check-phase4-verification` | PASS |
| `check-phase5-verification` | PASS (3 engines) |
| `check-palette` | PASS (min contrast 7.00) |
| `check-engines` | PASS (6 engine/tenant combos) |
| `check-reflow` | PASS (70 layouts) |
| `audit-bundle` | PASS (589,047 bytes total; entry JS 303,365 / 94,692 gzip; CSS 146,453 / 25,206 gzip) |

## Bundle budget note

Entry JS gzip grew 6,901 bytes (87,791 → 94,692) and CSS 2,299 bytes (22,907 → 25,206). Total bundle 589,047 bytes (+13.6%). Growth is justified by lazy-loaded notification, onboarding, preferences and help modules plus Phase 5 styles. No optimization was applied beyond existing lazy loading.

## Not tested

- Screen-reader speech and physical-device tests.
- Browser fault injection for bulk failures (component-level coverage used).
- Live backend notification/analytics/audit/directory/RBAC/logout-all (blocked).