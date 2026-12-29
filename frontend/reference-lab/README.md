# TenantOS reference studio

Install studio-only Three.js once with `npm ci --prefix reference-lab --ignore-scripts` from frontend. Three.js 0.180.0 and its matching addons use the MIT license in THREE-LICENSE.txt. The 30,764,975-byte unpacked npm package serves isolated 3D studies. No production imports.

Per-ID PNG captures under `docs/TenantOS-Kit/evidence/` and raw reference extracts under `docs/TenantOS-Kit/references/` are local-only and excluded from Git. Run the checks below to recreate the evidence captures. See `THIRD_PARTY_NOTICES.md` at the repository root.

From frontend run `node node_modules/vite/bin/vite.js reference-lab --host 127.0.0.1 --port 4319 --strictPort`. Open http://127.0.0.1:4319/#FA1. Use Interactive only for runnable examples. Arrow keys move between results. Enter opens an item. Stop the server before running node reference-lab/verify.mjs and node reference-lab/check-buttons.mjs from frontend. These launch their own local Vite instance. No backend or kit required to browse.

Run the following from frontend sequentially with the dev server stopped. Playwright uses local fixtures only. Each command writes evidence under docs/TenantOS-Kit/evidence.

```powershell
node reference-lab/verify.mjs
foreach ($name in 'buttons','controls','surfaces','navigation','type','fields','filters','fallback','heroes','lifecycle','access','budget','index') {
  node "reference-lab/check-$name.mjs"
  if ($LASTEXITCODE) { throw "Studio check failed for $name" }
}
```

The index comparison expects the kit in docs/TenantOS-Kit. The application audit uses the offline build produced by npm run ui:screenshots. Run node reference-lab/audit-app.mjs before restoring the normal production bundle with npm run build.

Additional isolated checks from frontend include node reference-lab/check-analytics.mjs, node reference-lab/check-hooks.mjs and node reference-lab/check-recipes.mjs. Run the application checks after npm run ui:screenshots and before npm run build.

```powershell
foreach ($name in 'jump','engines','account-menu','reflow','branding','billing','filters-app','recovery','members','palette') {
  node "reference-lab/check-$name.mjs"
  if ($LASTEXITCODE) { throw "Application check failed for $name" }
}
```

Rapier 3D compatibility build 0.19.3 (Apache-2.0, see APACHE-2.0.txt, https://github.com/dimforge/rapier.js) adds 8,209,064 unpacked bytes in the isolated studio for fixed-step contacts, heightfields, joints and raycast suspension. No production dependency.

## Complete local regression

Run in frontend. Install the isolated lockfile as above. Stop standalone Vite first. The studio starts its own local servers and blocks remote traffic in browser fixtures. The script list records the completed run. The shell input checks exercise Reset across the registry. Interaction details are tested by the individual suites.

```powershell
$checks = Get-Content -Raw ../docs/TenantOS-Kit/evidence/studio-regression.json | ConvertFrom-Json
foreach ($check in @($checks.check) + @('check-remount','check-inputs','audit-records')) {
  node "reference-lab/$check.mjs"
  if ($LASTEXITCODE) { throw "Failed $check" }
}
```

After the normal production build, run node reference-lab/audit-bundle.mjs. The mock checks above must run before restoring the production build. For R21-011 and R21-018 through 021 choose an audio file you control, up to 8 MB. The local audio never leaves the browser. The automated check decodes silent PCM and separately injects numeric analyser values for a pixel-response assertion. It does not verify listening quality.
