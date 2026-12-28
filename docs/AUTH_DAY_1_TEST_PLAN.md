# Integration execution ledger

## Protected worker and browser verification

The [assembly instructions](AUTH_INTEGRATION_GAPS.md) describe the tested
patches. These results supersede the unpatched browser and registry failures below.

| Check | Passed | Failed |
|---|---:|---:|
| Local backend individual tests | 254 | 0 |
| Patched team contracts | 11 | 0 |
| Production HTTP including credentialed preflight | 12 | 0 |
| Protected CLI against MongoDB, both roles and retries | 1 | 0 |
| Chromium with Acme and Globex sharing one API | 1 | 0 |
| Patched combined development suite | 805 | 0 |
| Database with shutdown patch and live MongoDB | 400 | 0 |

The original direct manager test passed unchanged after applying the
shutdown patch. The development run used NODE_ENV=development,
CLIENT_URL=http://tenantos.local:5173 and ROOT_DOMAIN=tenantos.local.
The database run used disposable MongoDB on port 27018. Chromium
verified rotation, expiry, concurrent wake events, isolation and logout.
No deployment or production domain verification was performed.

## Phase 3 verification

Node 26.13.1. [Exact source revisions](WEEK_2_IMPLEMENTATION_FREEZE.md).
The combined test tree was built outside the repository using Godson's
backend plus Siddharth src, tests, integration and package files alongside
Rojin's database. No teammate fixes were applied. Rows overlap.

| Directory and command | Pass | Fail | Skip | Evidence |
|---|---:|---:|---:|---|
| Local backend before edits · node --test --test-isolation=none tests/tenant*.js | 95 | 0 | 0 | Tenant doubles |
| Local backend after edits · same command | 98 | 0 | 0 | Tenant doubles |
| Local backend · npm test | 9 files | 0 | 0 | Local suite |
| Local backend · node --test --test-isolation=none | 252 | 0 | 0 | Individual tests |
| Combined backend · node integration/provisioning-live.js | 1 | 0 | 0 | Disposable MongoDB, both registration paths and replay |
| Combined backend · NODE_ENV=test npm test | 794 | 5 | 0 | Services, Express and controlled storage |
| Combined backend · NODE_ENV=development npm test | 798 | 1 | 0 | Same suites |
| Combined backend · node integration/team-contracts.js | 10 | 1 | 0 | Real lifecycle and factories with simulated driver |
| Combined backend · [focused lifecycle command](CONNECTION_MANAGER_RECONCILIATION.md#phase-3-verification) | 5 | 0 | 0 | Includes child exit status |
| Combined backend · node integration/auth-repositories.js | 2 | 0 | 0 | Real factories, simulated driver |
| Combined backend · node integration/auth-live.js --frontend-origin | 4 | 0 | 0 | Production HTTP, actual middleware, MongoDB |
| Combined backend · node integration/auth-live.js | 6 | 5 | 0 | Same infrastructure, includes failing parent |
| Combined backend · node integration/assignment-contract.js | 1 | 0 | 0 | Live unique assignment |
| Database · npm test | 400 | 0 | 0 | Includes five live MongoDB cases |
| Frontend · NODE_OPTIONS=--no-experimental-webstorage npm test | 286 | 0 | 0 | jsdom |

Combined npm runs used CLIENT_URL=http://tenantos.local:5173 and ROOT_DOMAIN=tenantos.local.
Live commands used TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018
on a fresh disposable mongo:8.0 container, stopped after testing. The targeted
run obtains a token via the real login service, then calls the PATCH endpoint
over HTTP. It covers member denial, admin and owner acceptance using current
membership, invalid bodies and origins, foreign tokens, unknown and suspended
tenants, config readback and unchanged sibling storage. The full run also
checks browser-facing login. It returned 403 against tenant origins because
the published router uses CLIENT_URL. This prevented four cookie-dependent
subtests and failed their parent. Godson's registry adapter omits frontendOrigin
in the team-contract test. The aggregate backend suite directly exercises a
failed-close promise expectation incompatible with Rojin. Four additional
error-propagation checks expect development diagnostics in test mode.

Local npm run check:config, node --check on tracked src, tests and integration
JavaScript, frontend npm run build and git diff --check passed. No lint script
is defined. No new Playwright run. Earlier browser and combined results below
are historical and depended on changes outside this branch.

## Historical combined integration

Node 26.13.1. [Pinned heads](WEEK_2_IMPLEMENTATION_FREEZE.md). Counts overlap.
The baseline combined Godson's backend with Siddharth source, tests and package
files and Rojin's official database in an isolated directory. Final backend
and database results below refer to the combined assembly before cleanup. Nitesh's frontend
was run unmodified outside it.

## Baseline before edits

| Directory and command | Pass | Fail | Skip | Infrastructure |
|---|---:|---:|---:|---|
| backend · NODE_ENV=test npm test | 791 | 5 | 0 | Isolated suites, HTTP listeners, storage doubles |
| backend · node integration/team-contracts.js | 7 | 2 | 0 | Express, real repositories, simulated driver |
| database · npm test | 395 | 0 | 5 | No MongoDB URI |

The baseline backend used CLIENT_URL=http://tenantos.local:5173 and
ROOT_DOMAIN=tenantos.local. Four development error assertions inherited
test mode and one manager assertion expected permanent rejection. Unknown
500 masking outside development was already fixed upstream. The team suite
found invalid record mapping and simulated-driver gaps for retention/index
initialization. Historical results for earlier revisions do not apply.

## Final runs

| Directory and command | Pass | Fail | Skip | Infrastructure |
|---|---:|---:|---:|---|
| backend · NODE_ENV=test npm test | 799 | 0 | 0 | Unit, service, HTTP, tenant, adapter and lifecycle tests, no live MongoDB |
| backend · NODE_ENV=development npm test | 799 | 0 | 0 | Same suites in development |
| backend · node integration/auth-repositories.js | 2 | 0 | 0 | Real factories and Mongoose, simulated driver operations |
| backend · node integration/team-contracts.js | 9 | 0 | 0 | Real Express, adapters and provider, simulated connections |
| database · npm test | 403 | 0 | 0 | 398 non-live plus five live MongoDB cases |
| backend · node integration/assignment-contract.js | 1 | 0 | 0 | Live unique index and whitespace alias |
| backend · node integration/auth-live.js | 10 | 0 | 0 | Production-mode HTTP and MongoDB, parent plus nine subtests |
| frontend · NODE_OPTIONS=--no-experimental-webstorage npm test | 286 | 0 | 0 | 20 jsdom files |
| backend · node integration/browser-live.js | 1 | 0 | 0 | One Playwright harness with Acme and Globex, live API and MongoDB |

Frontend npm run build passed. One auth-live subtest deliberately injects cookie
writer and clearer errors. Driver cleanup failures use doubles. The five live
database cases cover hybrid authentication, registry/lifecycle, leases, Saga
recovery and legacy session retention. No external production system was used.

## Reproduction

Install dependencies with npm ci in backend, database and the pinned frontend.
Use the installed Playwright Chromium build or run npx playwright install chromium
in frontend. Run from an isolated backend without .env. Run the two backend
modes and simulated suites without a live database first. For the live commands
below use a fresh, dedicated container only. Never reuse an application server.

```bash
set -e
id=$(docker run -d --rm -p 127.0.0.1:27018:27017 mongo:8.0)
trap 'docker stop "$id"' EXIT
until docker exec "$id" mongosh --quiet --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1; do sleep 1; done
export TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018
export TENANTOS_FRONTEND=/absolute/path/to/Nitesh/frontend
(cd database && npm test)
cd backend
node integration/assignment-contract.js
node integration/auth-live.js
node integration/browser-live.js
```

The browser fixture generates credentials and a random database prefix.
One backend binds a loopback port. Acme and Globex run sequentially on
different hostnames at Vite port 5187. Both use the same CLIENT_URL, key
material, master registry and API process. The host-derived tenant selects its
own stored origin. The tests check HttpOnly scope, profile, reload, rotation,
proactive renewal, server expiry after a sleeping tab, one refresh for concurrent
wake events, workspace switching, logout, database revocation and suspended
workspace denial. A separate production-mode HTTP test checks Secure and
denies missing, wrong-scheme, wrong-port, global and sibling origins.
Production TLS termination and cross-site deployment were not exercised.
