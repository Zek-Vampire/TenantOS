# Combined Week 3 + Week 4 Sprint — Day 5 Test Matrix

Date: 2026-12-30  
Branch: `Nitesh` (on top of `ac3b8394e2d824c610adb3077d51104ef4e7bc4b`)

## 1. Automated Verification Results
| Check | Build Mode | Result | Exit Code | Details |
|---|---|---|---|---|
| `npm test` | Vitest (`jsdom`) | **PASS** | `0` | `41/41` test files, `434/434` tests (`+1` file / `+13` tests in `tests/day5Usage.test.jsx`, including same-account logout/re-login session generation isolation), `25.30s`, **zero `act(...)` warnings** |
| `npm run build` (final) | Normal prod | **PASS** | `0` | `143` modules in `1.84s` (non-mock production build restored) |
| `node reference-lab/audit-bundle.mjs` | Normal prod | **PASS** | `0` | `662,714 B` total (`index-CRHzS4Vx.js`: `318,708 B` / `100,209 B` gzip; `index-DhcphvF0.css`: `157,647 B` / `26,684 B` gzip) |
| `node scripts/check-live-boundary.mjs` | Normal prod | **PASS** | `0` | Synthetic tenant verified, pending sign-in disabled, no protected or authentication HTTP calls |
| `node scripts/check-day5-usage.mjs` | Mock preview | **PASS** | `0` | Chromium `160.0.8195.19`, Firefox `162.0`, WebKit `27.2` × Acme & Globex ALL PASS (`14` rows, `57% === 57%`, `0.64s` / `meter-grow 0.76s`, `overflow: 0`, zero `POST /billing/usage` mutations, pending Stripe buttons disabled). Responsive `320/375/768/1024/1280/1440`: all `0` overflow. CSV download `tenantos-demo-usage-acme-2026-12-01-to-2026-12-14.csv`. Reduced motion: `0s`, `none`, `runningAnimations: 0`. Settled `07-billing-dark-desktop.png` recaptured after View Transition finished. |
| `node reference-lab/check-billing.mjs` | Mock preview | **PASS** | `0` | Acme (`1280px`): `14` rows, `57% === 57%`, `0.64s`, `meter-grow 0.76s`. Globex (`320px`, reduced motion): `14` rows, `57% === 57%`, `0s`, `none`, `runningAnimations: 0`. |
| `node reference-lab/audit-app.mjs` | Mock preview | **PASS** | `0` | Two tenants, five routes, four widths, filter & draft recovery |
| `node reference-lab/check-palette.mjs` | Mock preview | **PASS** | `0` | Minimum contrast `7.004729208035935` |
| `node reference-lab/check-reflow.mjs` | Mock preview | **PASS** | `0` | `70` layouts passed |
| `node reference-lab/check-engines.mjs` | Mock preview | **PASS** | `0` | Chromium, Firefox, WebKit × Acme & Globex ALL PASS |
| `node scripts/check-workflows.mjs` | Mock preview | **PASS** | `0` | Launcher, invalid workspace, Acme & Globex full workflows |
| `node scripts/check-theme-refinement.mjs` | Mock preview | **PASS** | `0` | Chromium, Firefox, WebKit theme refinement PASS |
| `node scripts/capture-scroll-motion.mjs` | Mock preview | **PASS** | `0` | Scroll reveal & progress PASS (`scroll-motion-demo.webm`, `5,541,221 B`) |
| `node scripts/capture-cinematic-motion.mjs` | Mock preview | **PASS** | `0` | Chromium, Firefox, WebKit PASS (`cinematic-motion-demo.webm`, `4,436,002 B`) |
| `node scripts/check-phase4-verification.mjs` | Intercepted | **PASS** | `0` | Multi-tab refresh, tab close, logout propagation, fallback restore |
| `node scripts/check-auth-contract.mjs` | Intercepted | **PASS** | `0` | Login, retry, profile, denial, expiry, logout, workspace errors |
| `node scripts/check-cookie-session.mjs` | Intercepted | **PASS** | `0` | HTTP cookie rotation, reload, retry, expiry, tenant isolation, logout |
| `npm run ui:screenshots` | Mock preview | **PASS** | `0` | `114` images across `44` views in `130.1s` |
| `node scripts/check-gallery.mjs` | Offline | **PASS** | `0` | `114` offline images, manifest, filters, lightbox |
| `git diff --check` | Working tree | **PASS** | `0` | LF→CRLF warnings only |
| `node scripts/check-phase5-verification.mjs` | Mock preview | **PASS** | `0` | Chromium, Firefox, WebKit × Acme & Globex ALL PASS. Fixed test sync race on line 660 (waited deterministically for `SetupChecklist`'s `560ms` scroll-reveal transition before clicking `Start guided tour`) and both `.report-card` collisions (lines 159 & 710 → `getByRole('region', { name: 'Usage report' })`). |

## 2. Not Run / Blocked
- Integrated live billing & usage API tests: **BLOCKED** (`GET /billing/subscription` and `GET /billing/usage` missing on `origin/Godson` @ `c180d9b`; no billing service on `origin/Siddharth`; no billing/usage persistence on `origin/Rojin`).
- Live Stripe test-mode transactions: **BLOCKED / OUT OF SCOPE** (`LIVE_BILLING_ENABLED = false`).
- Screen-reader manual audit & full WCAG certification: **NOT PERFORMED**.

## 3. Preserved Open Release Gates
`RG`, `U19`, `U27`, `U35`, `F07`, `F17`, `F26` — all remain **OPEN**.
