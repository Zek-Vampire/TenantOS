# Combined Week 3 + Week 4 Sprint — Day 4 Test Matrix

Date: 2026-12-30  
Branch: `Nitesh`

## 1. Automated Verification Suites

| Command | Result | Details |
|---|---|---|
| `npm test` | **PASS** (exit `0`) | `40/40` test files, `421/421` tests in `23.22s` (`+8` tests in `tests/day4Billing.test.jsx`). Executed outside sandbox (`NPM_TEST_EXIT=0`). Zero `act(...)` warnings after calling `cleanup()` before resetting `documentElement.dataset.motion` in `tests/scrollMotion.test.jsx`. |
| `npm run build` (final prod) | **PASS** (exit `0`) | `143` modules built in `2.34s` (normal non-mock production build restored, `PROD_BUILD_EXIT=0`) |
| `node reference-lab/audit-bundle.mjs` | **PASS** (exit `0`) | `653,645 B` total listed assets (`index-B_JKTzH0.js`: `318,700 B` / `100,211 B` gzip; `index-DhcphvF0.css`: `157,647 B` / `26,684 B` gzip; `AUDIT_BUNDLE_EXIT=0`) |
| `node scripts/capture-cinematic-motion.mjs` | **PASS** | Captured `2026-12-30T13:04:02.833Z`: Chromium `160.0.8195.19`, Firefox `162.0`, WebKit `27.2` all `PASS` (`deckOk: true`, `darkApplied: true`, `overflow: 0`, `errors: []`). Comet `0.2572 → 0.5474 → 1` (`ariaHidden: "true"`), deck `1 → 2 → 4 → 1`, `filteredCommandCount: 1`, `spotlightActiveCount: 1`, `reducedMotion.storyButtonCount: 0`, `tabletOverflow: 0`, `mobileOverflow: 0`, video `cinematic-motion-demo.webm` (`4,397,389 B`). |
| `node scripts/check-auth-contract.mjs` | **PASS** | Login, retry, profile, denial, expiry, logout, workspace errors |
| `node scripts/check-cookie-session.mjs` | **PASS** | HTTP cookie rotation, reload, profile retry, expiry, tenant isolation, logout |
| `node scripts/check-live-boundary.mjs` | **PASS** (exit `0`) | Synthetic tenant verified, pending sign-in disabled, no protected or authentication HTTP calls (`LIVE_BOUNDARY_EXIT=0`) |
| `npm run ui:screenshots` | **PASS** | `114` images across `44` views in `126.2s` |
| `node scripts/capture-day4-billing.mjs` | **PASS** | `9` focused screenshots saved to `docs/TenantOS-Kit/evidence/day4-billing/` |
| `node scripts/capture-day3-rbac.mjs` | **PASS** | `5` regression screenshots saved to `docs/TenantOS-Kit/evidence/day3-rbac/` |
| `node scripts/check-gallery.mjs` | **PASS** | `114` offline images, manifest, filters, lightbox |
| `node scripts/check-workflows.mjs` | **PASS** | Launcher, invalid workspace, Acme & Globex full workflows |
| `node scripts/check-theme-refinement.mjs` | **PASS** | Chromium, Firefox, WebKit theme refinement PASS |
| `node reference-lab/audit-app.mjs` | **PASS** | Two tenants, five routes, four widths, filter & draft recovery |
| `node reference-lab/check-palette.mjs` | **PASS** | Minimum contrast `7.004729208035935` |
| `node reference-lab/check-reflow.mjs` | **PASS** | `70` layouts passed |
| `node reference-lab/check-engines.mjs` | **PASS** | Chromium, Firefox, WebKit × Acme & Globex ALL PASS |
| `node reference-lab/check-billing.mjs` | **PASS** (exit `0`) | `CHECK_BILLING_EXIT=0`. Exact table selector (`Daily API requests`, `exact: true`), deterministic wait for `.meter__fill` `meter-grow` animation, pixel-rounding tolerance, `0.64s` transition assertion, and independent reduced-motion check. **Acme** (`1280px`, `no-preference`): `14` rows, `57% === 57%` (`235.98 / 414 px`), `motion: 0.64s`, `animationName: meter-grow` (`0.76s`), `runningAnimations: 0`. **Globex** (`320px`, `reducedMotion: reduce`): `14` rows, `57% === 57%` (`125.4 / 220 px`), `motion: 0s`, `animationName: none`, `runningAnimations: 0`. |
| `git diff --check` | **PASS** (exit `0`) | `DIFF_CHECK_EXIT=0` (LF→CRLF notices only) |

## 2. Day 4 Test Coverage (`tests/day4Billing.test.jsx` — 15 Scenarios)
1–4. Valid/malformed subscription DTOs, missing monetary values (`null`, never `0`), currency ISO allowlist, card summary stripping (`cvc`/`number`/raw Stripe fields removed), unknown status handling.  
5. Quota classification through `cleanUsage` (`metrics.js:1,17`, `Number.isSafeInteger(value) && value >= 0`) and `percent(used, limit)` (`src/utils/format.js:42`, `limit > 0`):
   - **Zero quota (`0`):** preserved as `0` by `cleanUsage`; `percent(used, 0)` returns `null` → `"Quota unavailable."` / `"Quota unknown"`.
   - **Missing quota (`undefined` / `null`):** stripped to `undefined` → `"Quota unavailable."` / `"Quota unknown"`.
   - **Invalid quota (`-1`, fractional, `NaN`, non-numeric):** stripped to `undefined` → `"Quota unavailable."` / `"Quota unknown"`.
   - **Unsupported unlimited quota (`Infinity`):** fails `Number.isSafeInteger`, stripped to `undefined` through `BillingPage → cleanUsage → UsageMetrics` → `"Quota unavailable."` / `"Quota unknown"` (`tests/billingGating.test.jsx:106`). `UsageMetrics.jsx:7-9,112-113` renders `"Unlimited quota"` only when `includedRequests: Infinity` is passed directly bypassing `cleanUsage` (`tests/day4Billing.test.jsx:229`). No backend unlimited-quota wire representation was invented.  
6–7. Invoice history rendering, missing amounts, status filtering (`open`, empty `void`), date sorting, empty workspace state, zero fake links.  
8–9. `billing.read` route denial & `billing.update` disabled action state.  
10. Tenant-scoped demo invoice isolation (`ACM-` vs `GLX-`, status query filtering).  
11–12. Partial billing failure & no live-to-demo fallback.  
13–14. Gated `gatedLiveBillingAdapter` (`BILLING_CONTRACT_PENDING`, server-only `reportUsage` `403 SERVER_ONLY_OPERATION`), unsafe redirect rejection (`http:`, `javascript:`, credentials, non-allowlisted hosts, relative paths), browser `tenantId` rejection.  
15. Existing `UsageReport` local CSV export preserved.
