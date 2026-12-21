# Week 2 execution ledger

[Revision keys and full SHAs](WEEK_2_IMPLEMENTATION_FREEZE.md). Node 26.13.1.
A is a temporary assembly of G backend with S src, tests, integration,
package files and installed dependencies overlaid, alongside R database.
N is separate. Totals overlap. No skips in any reported test run.

| Directory | Command | Total | Pass | Fail | Infrastructure |
|---|---|---:|---:|---:|---|
| S backend | npm test | 9 files | 9 | 0 | Unit and service doubles |
| S backend | node --test --test-isolation=none | 245 | 245 | 0 | Real crypto, controlled storage |
| A backend | node integration/auth-repositories.js | 2 | 2 | 0 | R repositories, simulated driver |
| A backend | node integration/team-contracts.js | 9 | 9 | 0 | Express HTTP and real factories, simulated connections |
| A backend | node --test --test-isolation=none tests/auth.routes.test.js | 67 | 67 | 0 | HTTP route suite including mocked services, no live DB |
| A backend | NODE_ENV=development npm test | 781 | 780 | 1 | Mixed service and HTTP tests, no live DB |
| A backend | NODE_ENV=test npm test | 781 | 776 | 5 | Mixed service and HTTP tests, no live DB |
| R database | npm test | 168 | 168 | 0 | Includes two real MongoDB cases, no HTTP |
| A backend | node integration/assignment-contract.js | 1 | 1 | 0 | Live MongoDB Tenant model |
| A backend | node integration/auth-live.js | 10 | 10 | 0 | Live MongoDB, real repositories, production Express |
| N frontend | NODE_OPTIONS=--no-experimental-webstorage npm test | 204 | 204 | 0 | 18 files, jsdom, no live backend |

Install each package with npm ci --prefer-offline --no-audit. S backend
npm run check:config and node --check for all tracked src, integration and
tests JavaScript passed. N frontend npm run build passed. No browser E2E.
For assembled npm and auth route tests use CLIENT_URL=http://tenantos.local:5173,
ROOT_DOMAIN=tenantos.local and NODE_ENV=test unless overridden. Team and live
harnesses set their own environment. For live rows use a dedicated disposable
mongo:8.0 server published only on 127.0.0.1:27018 and set
TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018. Containers stopped after testing.

Live auth counts the parent plus nine subtests. The harness uses generated
secrets, an ephemeral listener, a test-only auth quota of 50 to cover the full
sequence and synthetic pre-existing accounts. One subtest injects Express
cookie writer and clearer failures. HTTP clients forward cookies manually.
Secure transport, browser CORS enforcement and cross-tab behavior remain untested.
No transaction or recovery activation test ran.

## Failures and stack frames

The following test-mode traces omit the temporary absolute prefix and private
fixture values. The last failure also occurs in development. All are assertion
failures. See [actions](AUTH_INTEGRATION_GAPS.md).

### error propagation: unexpected repository error keeps stack in development mode

Declaration tests/error-propagation.test.js:454:1. Development stack expected, absent in test mode.

```text
at TestContext.<anonymous> (tests/error-propagation.test.js:466:10)
at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
at async Test.run (node:internal/test_runner/test:1409:7)
at async Test.processPendingSubtests (node:internal/test_runner/test:974:7)
```

### error propagation: response does not leak auth internal message in development mode

Declaration tests/error-propagation.test.js:552:1. Development stack expected, absent in test mode.

```text
at TestContext.<anonymous> (tests/error-propagation.test.js:569:10)
at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
at async Test.run (node:internal/test_runner/test:1409:7)
at async Test.processPendingSubtests (node:internal/test_runner/test:974:7)
```

### error propagation: response does not leak tenant internal message in development mode

Declaration tests/error-propagation.test.js:572:1. Development stack expected, absent in test mode.

```text
at TestContext.<anonymous> (tests/error-propagation.test.js:592:10)
at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
at async Test.run (node:internal/test_runner/test:1409:7)
at async Test.processPendingSubtests (node:internal/test_runner/test:974:7)
```

### error middleware: unknown errors keep the documented safe behavior

Declaration tests/service-error.test.js:268:1. Raw synthetic driver message returned instead of generic 500.

```text
at TestContext.<anonymous> (tests/service-error.test.js:301:12)
at Test.runInAsyncScope (node:async_hooks:226:14)
at Test.run (node:internal/test_runner/test:1402:25)
at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
at Test.postRun (node:internal/test_runner/test:1542:19)
at Test.run (node:internal/test_runner/test:1467:12)
at async Test.processPendingSubtests (node:internal/test_runner/test:974:7)
```

### closeAll reports connection close failures and does not close twice

Declaration tests/tenant-connection-manager.test.js:364:1. Expected the same rejected promise. Received a pending retry and subsequent unhandled rejection.

```text
at TestContext.<anonymous> (tests/tenant-connection-manager.test.js:396:10)
at async Test.run (node:internal/test_runner/test:1409:7)
at async Test.processPendingSubtests (node:internal/test_runner/test:974:7)
```
