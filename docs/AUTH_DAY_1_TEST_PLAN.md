# Week 2 authentication verification

Use the [freeze revision table](WEEK_2_IMPLEMENTATION_FREEZE.md). The working
changes were included on top of Siddharth's recorded HEAD. Node 26.13.1 and
npm 11.20.0. Rerun each package in its own directory. Combined means Godson's
latest backend infrastructure plus Siddharth's service, startup, tests, integration
and package files alongside Rojin's official database. The comparison assembly
instead uses Godson's own database snapshot. Nitesh was tested separately.

## Commands and results

All executed rows had zero skips. Counts overlap. Do not sum files, subtests or
alternative assemblies. Commands below use test mode, CLIENT_URL=http://tenantos.local:5173
and ROOT_DOMAIN=tenantos.local in the assembly unless otherwise specified.
The live harness sets production mode with ephemeral keys and loopback listeners.
Clean installs used npm ci from the offline cache with native scripts enabled.

| Directory | Command | Pass | Fail | Evidence |
|---|---|---:|---:|---|
| Siddharth backend before changes | node --test --test-isolation=none | 231 | 0 | Local baseline |
| Siddharth backend | npm test | 9 files | 0 | Unit, crypto, controlled repositories |
| Siddharth backend | node --test --test-isolation=none | 235 | 0 | Individual cases including runtime and storage |
| Godson original backend and own database | NODE_ENV=development npm test | 365 | 0 | Includes mock auth routes |
| Combined backend | npm test | 594 | 7 | Real HTTP tests, mostly doubles, no live database required |
| Combined backend | NODE_ENV=development npm test | 595 | 6 | Same provider incompatibilities |
| Comparison backend | NODE_ENV=development npm test | 601 | 0 | Different connection manager and provider |
| Combined backend | node --test --test-isolation=none tests/auth.routes.test.js | 25 | 0 | Real listener, installed mock service |
| Combined backend | node --test --test-isolation=none integration/auth-repositories.js | 2 | 0 | Real factories and Mongoose queries, simulated driver |
| Combined backend | node --test --test-isolation=none integration/team-contracts.js | 5 | 0 | Real Express listener and startup with simulated MongoDB |
| Combined database | npm test | 149 | 0 | Includes two live MongoDB tests |
| Combined backend | node --test --test-isolation=none integration/auth-live.js | 7 | 0 | Parent and six subtests, real HTTP, services, repositories and live MongoDB |
| Combined backend | node --test --test-isolation=none integration/assignment-contract.js | 0 | 1 | Real MongoDB accepted duplicate assignments |
| Nitesh frontend | npm test | 108 | 96 | Node 26 localStorage conflicts with jsdom |
| Nitesh frontend | NODE_OPTIONS=--no-experimental-webstorage npm test | 204 | 0 | jsdom, no live backend |
| Nitesh frontend | npm run build | 1 build | 0 | Production bundle |

npm run check:config passed in both service and combined backends. Local
node --check passed for source, integration, test and benchmark JavaScript.
An initial combined run had an eighth failure because the missing-port fixture
also lacked required auth keys. The test now supplies ephemeral keys to isolate
the port and separately verifies missing auth fails. Production checks remain intact.
See [unresolved failures](AUTH_INTEGRATION_GAPS.md).

## Live setup and exclusions

Use a fresh disposable MongoDB server bound to 127.0.0.1:27018. Never point
this at an existing installation. Database package integration tests drop fixed
test databases. The service suites create and remove random isolated databases.
Set TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018 before live commands.
The server was removed after testing.

The live listener exercised Host-based resolution, failed registration without
writes, invalid login, valid login, Bearer me, another tenant, a changed role and
401 after service revocation. Concurrent rotation, replay and logout ran through
the service against MongoDB. No HTTP refresh, HTTP logout, real provisioning,
cookie/CSRF flow or browser-to-backend end-to-end test passed or was claimed.
The future registration gates were not executed.
