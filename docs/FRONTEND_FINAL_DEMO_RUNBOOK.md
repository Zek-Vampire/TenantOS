# TenantOS Frontend — Final Demo & Verification Runbook

Date: 2027-01-01  
Branch: `Nitesh` (`frontend/`)

## 1. Local Offline Demo (No Backend or MongoDB Required)
```powershell
cd frontend
$env:VITE_USE_MOCKS='true'
$env:VITE_ENABLE_DEMO_TOOLS='true'
$env:VITE_DEMO_TENANTS='acme,globex'
$env:VITE_APP_BASE_DOMAIN='tenantos.local'
$env:VITE_ENABLE_LIVE_AUTH='false'
npm run build
npm run preview
```
Open:
- `http://acme.localhost:4173/login` (Acme tenant branding)
- `http://globex.localhost:4173/login` (Globex tenant branding)

Synthetic demo accounts (password: `demo-password`):
- **Admin:** `admin@acme.tenantos.local` / `admin@globex.tenantos.local` (Dashboard, Users, Roles, Branding, Billing)
- **Manager:** `manager@acme.tenantos.local` / `manager@globex.tenantos.local` (Dashboard, Users, Roles, Branding; `/billing` denied)
- **Viewer:** `viewer@acme.tenantos.local` / `viewer@globex.tenantos.local` (Dashboard, Users, Roles; `/billing` denied)

*Every demo surface is explicitly labelled **Demo data** / **Demo Fixture** / **Integration Pending** — no live payments or backend mutations occur.*

## 2. Offline Screenshot Gallery
Open `docs/ui-screenshots/index.html` directly from disk (`114` screenshots across `44` views; no server needed).

## 3. Restore Normal Production Build (Required Before Packaging/Commit)
```powershell
cd frontend
Remove-Item Env:VITE_USE_MOCKS,Env:VITE_ENABLE_DEMO_TOOLS,Env:VITE_DEMO_TENANTS,Env:VITE_APP_BASE_DOMAIN,Env:VITE_ENABLE_LIVE_AUTH -ErrorAction SilentlyContinue
npm run build
node reference-lab/audit-bundle.mjs
node scripts/check-live-boundary.mjs
```

## 4. Full Automated Verification Commands
```powershell
cd frontend
npm test
node reference-lab/audit-records.mjs
node reference-lab/check-palette.mjs
node reference-lab/check-billing.mjs
node reference-lab/check-reflow.mjs
node reference-lab/check-engines.mjs
node reference-lab/audit-app.mjs
node scripts/check-workflows.mjs
node scripts/check-auth-contract.mjs
node scripts/check-cookie-session.mjs
node scripts/check-phase4-verification.mjs
node scripts/check-phase5-verification.mjs
node scripts/check-theme-refinement.mjs
node scripts/check-day5-usage.mjs
node scripts/check-day6-readiness.mjs
node scripts/capture-day6-fixtures.mjs
node scripts/capture-scroll-motion.mjs
node scripts/capture-cinematic-motion.mjs
node scripts/check-gallery.mjs
```

## 5. Manual Accessibility Verification (Required to Close `U19`, `F07`, `F17`)
Follow `docs/FRONTEND_PREMERGE_ACCESSIBILITY.md` with **NVDA (Windows)** or **VoiceOver (macOS)** and record verbatim speech output, OS/browser/SR versions.

## 6. Security Reminders
- Never set `VITE_USE_MOCKS=true` or `VITE_ENABLE_DEMO_TOOLS=true` in production.
- Never place Stripe secret keys or webhook signing secrets in `VITE_*` variables.
- Keep `LIVE_BILLING_ENABLED = false` until cross-team contract and runtime gates pass.
