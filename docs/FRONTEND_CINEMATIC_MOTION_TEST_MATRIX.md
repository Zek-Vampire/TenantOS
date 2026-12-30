# TenantOS — Cinematic Interactive Motion Test Matrix

Date: 2026-12-30  
Branch: `Nitesh`

## 1. Automated Unit & Regression Suites

| Command | Result | Details |
|---|---|---|
| `npm test` | **PASS** | `38` test files, `404` tests passed, `0` failed (includes `8` focused tests in `tests/cinematicMotion.test.jsx` covering all 16 requested scenarios) |
| `npm run build` (final prod) | **PASS** | `140` modules transformed, clean production build restored |
| `node reference-lab/audit-bundle.mjs` | **PASS** | `634,890 B` total listed assets, no studio/wasm/webm/glb in `dist/` |
| `node scripts/check-auth-contract.mjs` | **PASS** | Login, retry, profile, denial, expiry, logout, workspace errors |
| `node scripts/check-cookie-session.mjs` | **PASS** | HTTP cookie rotation, reload, profile retry, expiry, tenant isolation, logout |
| `node scripts/check-live-boundary.mjs` | **PASS** | Synthetic tenant verified, pending sign-in disabled, no protected/auth HTTP calls |
| `node scripts/check-gallery.mjs` | **PASS** | `114` offline images, manifest, filters, and lightbox |
| `node scripts/check-workflows.mjs` | **PASS** | Launcher, invalid workspace, Acme & Globex full workflows |
| `node scripts/check-theme-refinement.mjs` | **PASS** | Chromium, Firefox, and WebKit theme refinement PASS |
| `node reference-lab/audit-app.mjs` | **PASS** | Two tenants, five routes, four widths, filter & draft recovery |
| `node reference-lab/check-palette.mjs` | **PASS** | Minimum sampled contrast `7.004729208035935` |
| `node reference-lab/check-reflow.mjs` | **PASS** | `70` layouts passed |
| `node reference-lab/check-engines.mjs` | **PASS** | Chromium, Firefox, WebKit × Acme & Globex ALL PASS |
| `node scripts/capture-cinematic-motion.mjs` | **PASS** | Live telemetry, 16 screenshots, playable WebM video, 3-engine smoke check |

## 2. Requested 16 Test Scenarios (`tests/cinematicMotion.test.jsx`)

| # | Scenario | Status |
|---|---|---|
| 1 | Scroll progress calculation and clamping | **PASS** |
| 2 | Insight card deck activation | **PASS** |
| 3 | Forward and reverse deck progression | **PASS** |
| 4 | Restoring the regular insight list | **PASS** |
| 5 | Keyboard accessibility of story mode | **PASS** |
| 6 | Reduced-motion fallback | **PASS** |
| 7 | Unsupported browser fallback | **PASS** |
| 8 | Chart comet movement | **PASS** |
| 9 | Invalid or missing chart data | **PASS** |
| 10 | Circular theme transition fallback | **PASS** |
| 11 | Rapid theme switching cancellation | **PASS** |
| 12 | Theme persistence | **PASS** |
| 13 | Command palette focus restoration & origin transform | **PASS** |
| 14 | Observer and animation cleanup | **PASS** |
| 15 | Tenant switching during animated interactions | **PASS** |
| 16 | Existing permission restrictions | **PASS** |

## 3. Cross-Browser & Viewport Telemetry (`docs/TenantOS-Kit/evidence/cinematic-motion/telemetry.json`)

| Browser / Viewport | Version / Size | Story Deck | Theme Switch | Overflow X | Status |
|---|---|---|---|---:|---|
| Chromium (Desktop) | `160.0.8195.19` (`1440×900`) | 6 insights, forward/reverse verified | Mid-frame circular reveal verified (L↔D) | `0` | **PASS** |
| Firefox | `162.0` (`1280×800`) | Deck activate/restore verified | Theme toggle applied | `0` | **PASS** |
| WebKit | `27.2` (`1280×800`) | Deck activate/restore verified | Theme toggle applied | `0` | **PASS** |
| Tablet | `768×1024` | Regular list fallback verified | Light & dark checked via gallery | `0` | **PASS** |
| Mobile | `390×844` | Regular list fallback verified | Light & dark checked via gallery | `0` | **PASS** |
| Reduced Motion | `1440×900` (`reduce`) | `Scroll story` hidden (`0` buttons) | Instant theme switch | `0` | **PASS** |

### Live Comet SVG Geometry Telemetry (Chromium)
- Start scroll (`progress: 0.2571`): `cx = 181.87`, `cy = 18.55`, `guideX1 = 181.87`, `aria-hidden = "true"`
- Mid scroll (`progress: 0.5474`): `cx = 331.66`, `cy = 52.76`, `guideX1 = 331.66`, `aria-hidden = "true"`
- Late scroll (`progress: 1.0000`): `cx = 588.00`, `cy = 98.10`, `guideX1 = 588.00`, `aria-hidden = "true"`

### Live Story Deck Telemetry (Chromium)
- Activated: `Insight 1 of 6` (`card 0`: `opacity: 1, scale(1)`, `card 1`: `opacity: 1, translateY(12px), rotate(-1.5deg), scale(0.958)`)
- Mid-transition: `Insight 2 of 6` (`card 0`: `translate3d(-112%, 6px, 24px) rotate(-16deg) scale(0.95)`, `card 1`: `translate3d(54.55%, 2.9px, 11.7px) rotate(7.79deg) scale(0.976)`, `opacity: 0.823`)
- Deep scroll: `Insight 4 of 6`
- Reverse scroll: `Insight 1 of 6` (`card 0`: `translate3d(-48.5%, 2.6px, 10.4px) rotate(-6.93deg) scale(0.978)`, `opacity: 0.913`)
