# Combined Week 3 + Week 4 Sprint — Day 6 Test Matrix

Date: 2026-12-31  
Branch: `Nitesh` (on top of `26d501b6f0c7b178cceba0fbf9cc257f64798b1a`)

## 1. Automated Verification Results
| Check | Mode | Result | Exit Code | Details |
|---|---|---|---:|---|
| `npm test` | Vitest (`jsdom`) | **PASS** | `0` | `42/42` test files, `453/453` tests (`+19` tests in `tests/day6IntegrationReadiness.test.jsx`: includes `USD`/`INR`/`JPY`/zero/signed/malformed currency checks, mid-tour revocation, and `QuickJump` handler revalidation), `28.82s`, zero warnings |
| `npm run build` (final) | Normal prod | **PASS** | `0` | `143` modules in `1.89s` (non-mock production build restored) |
| `node reference-lab/audit-bundle.mjs` | Normal prod | **PASS** | `0` | `668,393 B` total (`index-BGuuWjbo.js`: `318,941 B` / `100,287 B` gzip; `index-DhcphvF0.css`: `157,647 B` / `26,684 B` gzip) |
| `node scripts/check-live-boundary.mjs` | Normal prod | **PASS** | `0` | Synthetic tenant verified, pending sign-in disabled, no protected or authentication HTTP calls |
| `node scripts/capture-day6-fixtures.mjs` | Vite fixture harness | **PASS** | `0` | `6` styled controlled M2 contract-fixture PNGs (`05`–`10` under `docs/TenantOS-Kit/evidence/upgrade/day6/`), each explicitly labelled `"CONTROLLED CONTRACT FIXTURE — not live backend data"` |
| `node scripts/check-day6-readiness.mjs` | Mock preview | **PASS** | `0` | Chromium `160.0.8195.19`, Firefox `162.0`, WebKit `27.2` × Acme & Globex × Admin/Manager/Viewer (`18` role runs + direct `/billing` denial + mobile drawer + settled light/dark `04-billing-dark.png` with `darkHidden === 0`). Widths `320/375/768/1024/1280/1440`: all `0` overflow. |
| `node scripts/check-day5-usage.mjs` | Mock preview | **PASS** | `0` | 3 engines × 2 tenants, `14` rows, `57% === 57%`, `0.64s` / `meter-grow 0.76s`, `0` overflow, reduced motion PASS |
| `node reference-lab/check-billing.mjs` | Mock preview | **PASS** | `0` | Acme `1280px` (`57% === 57%`, `0.64s`) + Globex `320px` reduced motion (`57% === 57%`, `0s`) |
| `node scripts/check-phase5-verification.mjs` | Mock preview | **PASS** | `0` | 3 engines × 2 tenants (tour, preferences, help, brand preview, CSV all PASS) |
| `node scripts/check-phase4-verification.mjs` | Intercepted | **PASS** | `0` | Multi-tab refresh, tab close, logout propagation, fallback restore |
| `node scripts/check-workflows.mjs` | Mock preview | **PASS** | `0` | Launcher, invalid workspace, Acme & Globex full workflows |
| `node scripts/check-theme-refinement.mjs` | Mock preview | **PASS** | `0` | Chromium, Firefox, WebKit PASS |
| `node reference-lab/audit-app.mjs` | Mock preview | **PASS** | `0` | Two tenants, five routes, four widths, filter & draft recovery |
| `node reference-lab/check-palette.mjs` | Mock preview | **PASS** | `0` | Minimum contrast `7.004729208035935` |
| `node reference-lab/check-reflow.mjs` | Mock preview | **PASS** | `0` | `70` layouts passed |
| `node reference-lab/check-engines.mjs` | Mock preview | **PASS** | `0` | Chromium, Firefox, WebKit × Acme & Globex ALL PASS |
| `node scripts/capture-scroll-motion.mjs` | Mock preview | **PASS** | `0` | **All 3 engines PASS in telemetry:** Chromium `160.0.8195.19` (`29/29 visible`, `opacityZero: 0`), Firefox `162.0` (`29/29 visible`, `opacityZero: 0`), **WebKit `27.2` (`29/29 visible`, `opacityZero: 0`, `overflowX: 0`)**. Replaced fixed `700ms` sleep with deterministic `getAnimations()` settling and added nonzero `process.exitCode = 1` on any engine failure. |
| `node scripts/capture-cinematic-motion.mjs` | Mock preview | **PASS** | `0` | Chromium, Firefox, WebKit ALL PASS (`cinematic-motion-demo.webm`, `4,536,655 B`) |
| `node scripts/check-auth-contract.mjs` | Intercepted | **PASS** | `0` | Login, retry, profile, denial, expiry, logout, workspace errors |
| `node scripts/check-cookie-session.mjs` | Intercepted | **PASS** | `0` | HTTP cookie rotation, reload, retry, expiry, tenant isolation, logout |
| `npm run ui:screenshots` | Mock preview | **PASS** | `0` | `114` images across `44` views in `130.8s` |
| `node scripts/check-gallery.mjs` | Offline | **PASS** | `0` | `114` offline images, manifest, filters, lightbox |
| `git diff --check` | Working tree | **PASS** | `0` | LF→CRLF warnings only |

## 2. Not Run / Blocked / Known Limitations
- Live combined Express + M2 service + M4 MongoDB + frontend integration: **BLOCKED** (M1 HTTP routes still on older contracts and missing `GET /subscription` / `GET /usage`).
- Provider-specific currency minor-unit contract (Stripe rules vs CLDR/`Intl.NumberFormat` + unknown 3-letter ISO codes): **PENDING M2 CONFIRMATION** (no universal Stripe currency compatibility claimed).
- Real Stripe test-mode transactions: **BLOCKED / OUT OF SCOPE** (`LIVE_BILLING_ENABLED = false`).
- Manual NVDA / VoiceOver screen-reader verification: **NOT PERFORMED**.

## 3. Preserved Open Release Gates
`RG`, `U19`, `U27`, `U35`, `F07`, `F17`, `F26` — all remain **OPEN**.
