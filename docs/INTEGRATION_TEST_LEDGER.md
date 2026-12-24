# Integration test ledger

Results below overlap. Do not sum rows. Node counts failed parent tests as well as failed children. All final rows had zero skips.

| Scope | Passed | Failed | Interpretation |
|---|---:|---:|---|
| Siddharth backend unit | 282 | 0 | Includes controlled auth, bulk races, recovery, approval and policy arithmetic |
| Combined backend npm test | 899 | 14 | 12 Godson PATCH fixtures lack verified slug resolution and use older validation/clearing contracts. One method list omits logoutAllSessions. One middleware fixture regenerates expiry on reread. |
| Database unit | 399 | 0 | Repository, connection and Saga doubles |
| Frontend Vitest | 308 | 0 | Node built-in storage disabled for jsdom. Default Node 26 run had 198 passes and 110 failures with storage unavailable. |
| assignment-contract, auth-repositories, frontend-auth-contract | 1 + 2 + 1 | 0 | Controlled storage and real client decoders |
| team-contracts | 10 | 1 | Alternate registry adapter omits frontendOrigin. Lifecycle checks passed. |
| Database live integration | 5 | 0 | See persistence matrix |
| retention-live | 1 | 0 | Real TTL monitor removed both due fixtures, retained active and recent revoked sessions |
| provisioning-live | 1 | 2 | Restart and invitation passed. Index conflict code 85 failed one child and parent. |
| auth-live HTTP and storage | 9 | 5 | Three failed checks and two parents. PATCH accepts extra tenantId (200 vs 400), global CLIENT_URL receives preflight grant, trailing slash and explicit default port reach credential checks (401 vs 403). |
| browser-live | 1 | 0 | Both tenants, HttpOnly cookie, profile, reload, real one-minute renewal, server expiry, bounded retry, coordinated wake, switch, logout, suspended workspace. Allow over 160 seconds. |

The combined backend requires CLIENT_URL. An initial unset run failed environment validation. The first short browser timeout interrupted renewal. The full run completed without bypassing middleware. Simulated failed master open now uses its own close double to avoid shutting down the real process singleton before the next test. Failed cleanup asserts Godson's individual stage flags.

## Reproduction

Use a clean split checkout with the current changes. Use Node 26.13.1, a populated npm cache for offline installation, Playwright's matching installed Chromium and Docker with mongo:8.0. Run the first test before assembly. Use a private temporary tree and no .env files. Pinned archives can also be supplied from an authenticated GitHub download.

```bash
set -euo pipefail
root=$PWD
(cd backend && node --test --test-isolation=none tests/*.test.js)
d=$(mktemp -d)
cd "$d"
for spec in Godson:f03fc6c9033fca92a754f2d64c725d8f243f6015 Rojin:677f8575348f66406553264a3c1be4f73f506937 Nitesh:9aa71ea1c07f9495c5408578b7da1d11cf52ad32
do
  mkdir "${spec%:*}"
  curl -fsSL "https://codeload.github.com/Zek-Vampire/TenantOS/tar.gz/${spec#*:}" |
    tar xz --strip-components=1 -C "${spec%:*}"
done
cp -R Godson/backend backend
cp -R Rojin/database database
cp -R Nitesh/frontend frontend
cp -R "$root"/backend/{src,tests,integration,scripts,package*.json} backend/
for pkg in backend frontend database
do
  (cd "$pkg" && npm ci --offline --no-audit --no-fund)
done
mongo=$(docker run -d --rm -p 127.0.0.1:27018:27017 mongo:8.0 --setParameter ttlMonitorSleepSecs=1)
trap 'docker stop "$mongo" >/dev/null' EXIT
export TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018
for attempt in {1..30}
do
  if docker exec "$mongo" mongosh --quiet --eval 'db.runCommand({ping:1})'
  then
    break
  fi
  if [[ $attempt == 30 ]]; then exit 1; fi
  sleep 1
done
failed=0
(cd database && node --test tests/database/*.js) || failed=1
(cd database && node --test tests/integration/*.js) || failed=1
(cd frontend && NODE_OPTIONS=--no-experimental-webstorage npm test) || failed=1
cd backend
CLIENT_URL=http://tenantos.local:5173 npm test || failed=1
for suite in assignment-contract auth-repositories frontend-auth-contract team-contracts retention-live provisioning-live auth-live browser-live
do
  node "integration/$suite.js" || failed=1
done
exit "$failed"
```

Run in a dedicated shell. If the ping races startup, wait for readiness before testing. Never reuse an existing server on port 27018. Database integration cases drop fixture databases. The original run used read-only git archive for Rojin and GitHub archives for Godson and Nitesh. The dedicated container was stopped after testing.
