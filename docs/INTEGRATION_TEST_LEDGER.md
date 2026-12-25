# Integration test ledger

Results below overlap. Do not sum rows. Node counts failed parent tests as well as failed children. All final rows had zero skips.

## Verified snapshots

- Siddharth 678397fd806ebb6ab5a81ffd8201deeb3b58e9e1 plus the working tree
- Rojin fa8c13e11ddbf80d6c97e3935992906cd03b1b76
- Godson fab8c549e92f9403783ad3467e8211d569b2af1e
- Nitesh 9aa71ea1c07f9495c5408578b7da1d11cf52ad32

Commands run from the indicated package. Backend means the isolated assembly except for the first row. Results are passed / failed / skipped.

| Package and command | P / F / S | Environment and limits |
|---|---|---|
| Siddharth backend · `node --test --test-isolation=none tests/*.test.js` | 284 / 0 / 0 | Service, adapters, handoff, storage doubles, real crypto, retention, worker approval and lifecycle |
| backend · `CLIENT_URL=http://tenantos.local:5173 npm test` | 911 / 15 / 0 | Combined suites. 14 Godson PATCH cases use a fake missing verified slug resolution, old validators or clearing expectations. One runtime fixture regenerates session expiry per read. |
| database · `node --test tests/database/*.js` | 510 / 0 / 0 | Database unit tests |
| database · `node --test tests/integration/*.js` | 13 / 0 / 0 | Real MongoDB 8.0, including leases, reservations, terminal cleanup, session migrations and bulk races |
| frontend · `NODE_OPTIONS=--no-experimental-webstorage npm test -- --maxWorkers=2 --minWorkers=1` | 308 / 0 / 0 | Vitest and jsdom with Node storage disabled |
| backend · `node integration/assignment-contract.js` | 1 / 0 / 0 | Controlled assignment |
| backend · `node integration/auth-repositories.js` | 2 / 0 / 0 | Real repositories with simulated driver, including two-stage revocation |
| backend · `node integration/frontend-auth-contract.js` | 1 / 0 / 0 | Actual client decoders with simulated transport |
| backend · `node integration/team-contracts.js` | 10 / 1 / 0 | Real Express and simulated database. Alternate registry adapter drops frontendOrigin. Lifecycle checks passed. |
| backend · `node integration/retention-live.js` | 2 / 0 / 0 | Live provider reopened twice and real TTL deletion |
| backend · `node integration/provisioning-live.js` | 3 / 1 / 0 | Real worker interruption, lease expiry, replay, invite and clean initialization passed. Legacy unnamed index upgrade failed code 85. |
| backend · `node integration/auth-live.js` | 13 / 4 / 0 | Real HTTP and MongoDB. Three failed assertions plus failed parent. Global client preflight granted, noncanonical Origins reached login (401 vs 403), logout-all query returned 200 vs 400. |
| backend · `node integration/browser-live.js` | 1 / 0 / 0 | Chromium and Vite with live API, both tenants, HttpOnly cookie, renewal, server expiry, bounded retry, concurrent wake, switch, logout and suspension. Single browser context, no cross-tab proof. |

Compared with the preceding ledger, the backend gained two unit cases. Database coverage rose from 399 + 5 to 510 + 13. Combined failures rose from 14 to 15 because the method-list test was fixed and two clearing cases were added. PATCH body rejection is fixed. The new logout-all query check exposed an additional route gap. The expanded HTTP fixture initially reached its 50-request budget. It now configures a finite 100 requests in the isolated process. Rate limiting remains mounted. The old simulated collection ignored pipeline updates and now checks both stages. The fresh provisioning index conflict is resolved, while the new upgrade test exposes the existing-name conflict.

## Reproduction

Use a clean split checkout with the current changes. Use Node 26.13.1, a populated npm cache for offline installation, Playwright's matching installed Chromium and Docker with mongo:8.0. Run the first test before assembly. Use a private temporary tree and no .env files. Pinned archives can also be supplied from an authenticated GitHub download.

```bash
set -euo pipefail
root=$PWD
(cd backend && node --test --test-isolation=none tests/*.test.js)
d=$(mktemp -d)
cd "$d"
for spec in Godson:fab8c549e92f9403783ad3467e8211d569b2af1e Rojin:fa8c13e11ddbf80d6c97e3935992906cd03b1b76 Nitesh:9aa71ea1c07f9495c5408578b7da1d11cf52ad32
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
(cd frontend && NODE_OPTIONS=--no-experimental-webstorage npm test -- --maxWorkers=2 --minWorkers=1) || failed=1
cd backend
CLIENT_URL=http://tenantos.local:5173 npm test || failed=1
for suite in assignment-contract auth-repositories frontend-auth-contract team-contracts retention-live provisioning-live auth-live browser-live
do
  node "integration/$suite.js" || failed=1
done
exit "$failed"
```

Run in a dedicated shell. If the ping races startup, wait for readiness before testing. Never reuse an existing server on port 27018. Database integration cases drop fixture databases. The original run used read-only git archive for Nitesh and GitHub archives for Godson and Rojin. The dedicated container was stopped after testing.
