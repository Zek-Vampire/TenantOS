# Third-party notices and provenance audit

Audit date: 2026-12-24. Branch: `Nitesh`.

This file records the third-party materials that touch the proposed frontend commit. It does not replace the licence files shipped with installed packages. Requirement **RG** (external source and licensing verification) remains blocked until external source revisions and redistribution permissions are checked. This audit does not mark RG as verified.

## 1. TenantOS application and reference studio source

- `frontend/src/**`, `frontend/tests/**`, `frontend/scripts/**` and `frontend/reference-lab/**` (`.jsx`, `.js`, `.mjs`, `.css`, `.json`) are independently written project code and local fixtures.
- The reference studio uses original local React, CSS, canvas and SVG implementations. It does not embed third-party component source code, remote iframes, remote media or paid assets.
- External links in `frontend/reference-lab/*.json` and `docs/TenantOS-Kit/catalogue.json` are design references only.
- `docs/TenantOS-Kit/progress.json` has provenance for all 780 verified records. The entries describe original implementations, local reviews, supplied descriptions, or unavailable source implementations. The studio JSON specs contain 299 reviewed entries: 223 note no usable source implementation, 52 reviewed a public description, 21 used the kit description where the direct demo was unavailable, and 3 reviewed a GitHub description. All are recorded as original local implementations. No entry claims copied third-party source code. RG stays open because not every linked source was reachable for revision and licence checks.

## 2. External reference documents (local only)

The following raw reference extracts are in `docs/TenantOS-Kit/references/`:

- `U.txt` — `Universal_Frontend_Engineering_Manual_V3.docx`, Version 3.0
- `F.txt` — `Frontend_Component_and_Code_Library_Final.docx`, Version 1.0
- `R.txt` — `React_Motion_Sourcebook_Edition_02.docx`, Edition 02, 03 December 2026

The extracts contain no redistribution licence. They stay local only and are excluded from Git by the root `.gitignore` rule `docs/TenantOS-Kit/references/`. The sourcebook itself says it is an index, not a licence grant.

`docs/TenantOS-Kit/catalogue.json`, `index.html`, `progress.json`, `coverage.md` and the studio `*.json` files contain requirement IDs, short titles, descriptions, source line references and links derived from these references. They remain in the proposed commit for implementation traceability. Copyright in that reference metadata stays with the original authors. Do not republish these records as a standalone copy of the external documents. RG remains blocked.

## 3. npm dependencies

### Frontend (`frontend/package.json`, `frontend/package-lock.json`)

Direct runtime dependencies:

| Package | Version | Licence |
|---|---|---|
| `react` | 18.3.1 | MIT |
| `react-dom` | 18.3.1 | MIT |
| `react-router-dom` | 6.30.6 | MIT |

Direct development and test dependencies:

| Package | Version | Licence |
|---|---|---|
| `@testing-library/dom` | 10.4.2 | MIT |
| `@testing-library/react` | 16.3.3 | MIT |
| `@vitejs/plugin-react` | 4.7.0 | MIT |
| `jsdom` | 29.1.1 | MIT |
| `playwright` | 1.66.0 | Apache-2.0 |
| `vite` | 5.4.21 | MIT |
| `vitest` | 2.1.9 | MIT |

The lockfile contains 195 package records with declared licences: MIT (173), ISC (7), Apache-2.0 (6), MIT-0 (2), BSD-2-Clause (2), BSD-3-Clause (2), CC-BY-4.0 (1: `caniuse-lite`), BlueOak-1.0.0 (1: `lru-cache` 11.6.0), and CC0-1.0 (1: `mdn-data`). `node_modules/` is ignored and not committed. Installed packages carry their own licence files.

### Reference studio (`frontend/reference-lab/package.json`, `frontend/reference-lab/package-lock.json`)

| Package | Version | Licence | Notice file |
|---|---|---|---|
| `three` | 0.180.0 | MIT | `frontend/reference-lab/THREE-LICENSE.txt` |
| `@dimforge/rapier3d-compat` | 0.19.3 | Apache-2.0 | `frontend/reference-lab/APACHE-2.0.txt` |

These packages are installed separately with `npm ci --prefix reference-lab --ignore-scripts`. Their `node_modules/` is ignored and not committed. The production bundle does not import them; `reference-lab/audit-bundle.mjs` checks the built assets for studio and engine markers.

## 4. Images, media, 3D assets and fonts

- `docs/ui-screenshots/**/*.png` are captures of the local TenantOS demo with synthetic data. They contain no real accounts, customer data or third-party artwork.
- `docs/TenantOS-Kit/evidence/*.jpg` contact sheets and evidence JSON are local verification outputs from the project browser checks.
- `frontend/reference-lab/tide.webm` is an original synthetic silent clip produced by `frontend/reference-lab/make-clip.mjs`. It is not third-party footage.
- `frontend/reference-lab/pyramid.gltf` is a small original local geometry used by the R19 studio study. It was not downloaded from an external asset library.
- `frontend/reference-lab/pyramid.gltf`, inline SVG artwork and canvas drawings are project assets.
- No font files are bundled. The application and studio use the system font stack and existing CSS tokens.
- Individual generated evidence PNGs and two stale JPG captures stay local only and are ignored by Git (see `.gitignore`).

## 5. Required attribution and redistribution notes

- Keep `frontend/reference-lab/THREE-LICENSE.txt` and `frontend/reference-lab/APACHE-2.0.txt` with the studio source.
- Keep `frontend/package-lock.json` and `frontend/reference-lab/package-lock.json` in the commit for reproducible installs and licence versions.
- Do not add third-party example code, media, fonts or models to the studio without checking the exact source revision and licence. No permission to redistribute third-party examples is assumed.
- Keep `docs/TenantOS-Kit/references/` local until permission to redistribute the raw reference documents is confirmed.
- RG remains blocked. This notice records current findings only; it does not certify external source or licence clearance.
