# Week 2 verification ledger

Revision keys refer to [full SHA values](WEEK_2_IMPLEMENTATION_FREEZE.md).
S includes working changes. A means G backend with S src, tests, integration,
package files and dependencies overlaid, alongside R database, outside the repo.
Node 26.13.1. Counts overlap. Each row gives total, passed, failed and skipped.
Mixed means a subset exercises the indicated component. HTTP means a listener.
The repository column refers to R factories.

| Directory / revision | Command | Total | Pass | Fail | Skip | Live Mongo | HTTP | Repositories |
|---|---|---:|---:|---:|---:|---|---|---|
| backend S | npm test | 9 files | 9 | 0 | 0 | no | no | doubles |
| backend S | node --test --test-isolation=none | 243 | 243 | 0 | 0 | no | no | doubles |
| backend A | node integration/auth-repositories.js | 2 | 2 | 0 | 0 | no | no | real, simulated driver |
| backend A | node integration/team-contracts.js | 8 | 8 | 0 | 0 | no | mixed | real, simulated driver |
| backend A, test | node --test --test-isolation=none tests/auth.routes.test.js | 26 | 26 | 0 | 0 | no | yes, mock auth | doubles |
| database R | npm test | 166 | 166 | 0 | 0 | 2 cases | no | mixed |
| backend A | node integration/assignment-contract.js | 1 | 1 | 0 | 0 | yes | no | real Tenant model |
| backend A | node integration/auth-live.js | 7 | 7 | 0 | 0 | yes | yes | real |
| backend A | NODE_ENV=development npm test | 737 | 736 | 1 | 0 | no | mixed | mixed |
| backend A | NODE_ENV=test npm test | 737 | 732 | 5 | 0 | no | mixed | mixed |

Set CLIENT_URL=http://tenantos.local:5173 and ROOT_DOMAIN=tenantos.local for
the assembled package suites and route tests. Keep normal process isolation for
the combined tests. Single-process diagnostics shared app state between suites.
Early sandbox runs lacked listener permission and configuration. The table
uses final configured runs. See [failures](AUTH_INTEGRATION_GAPS.md).

Use TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018 only for the three live
rows, with a newly created disposable mongo:8.0 container bound to loopback.
Stop it after testing. Never reuse an application database. The live auth count
includes the parent and six subtests. The harness starts production Express
on a temporary port with generated keys and checks readiness and shutdown.
Real HTTP covers login, me and refused registration. Rotation and logout are
service calls. No frontend or browser run in this audit.

Backend S passed npm ci --prefer-offline, npm run check:config,
npm run bench:auth -- 20 2 and node --check for all 36 JS files under src,
integration and tests. The file list came from Serena because shell find was
blocked. Database R used npm ci --prefer-offline --no-audit. These are command
checks with no test counts. See [measurements](AUTH_CRYPTO_BENCHMARK.md).

Future provisioning commands are gated in the [handoff](MEMBER_2_HANDOFF.md).
