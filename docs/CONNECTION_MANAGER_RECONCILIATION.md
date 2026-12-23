# Connection manager reconciliation

> Scope — The combined test assembly included Express and database changes that are excluded from the Siddharth branch.

Godson's shutdown regression expected a rejected global promise to remain
cached. Rojin retained failed handles for retry, yet an individual failure
could leave a ready-looking socket accessible. The master path discarded its
handle before the driver confirmed success. The integrated code now shares
an attempt, retains failure ownership and only caches successful completion.

## State transitions

| State | Acquisition | Close |
|---|---|---|
| Opening | Share a pending open for the verified assignment | Quarantine a late handle and wait for cleanup |
| Available | Reuse only the same database and eligible tenant | Block acquisition synchronously |
| Closing | Reject | Return the same in-flight promise |
| Failed | Reject even if readyState is 1 | Start a fresh explicit attempt against the original handle |
| Closed | Never return the old handle | Resolve without another driver close |

Individual closure releases a cache slot after success. A later eligible request
may open a **new** connection while the manager still accepts work. Global
shutdown permanently blocks that manager. Early stop prevents new opens before
HTTP drain. The injected service container blocks new model resolution then.
The master module permits a fresh connection after successful cleanup outside
the stopped application. There is no automatic retry loop.

## Implementation

- database/src/database/tenant-connection-manager.js tracks per-tenant attempts,
  driver handles, failed closures and a single global attempt. A global attempt
  includes pending and individually closing entries. Successful entries are
  removed. Failed entries stay quarantined. Independent tenants remain usable
  during individual closure.
- database/src/database/tenant-database-provider.js forwards close promises.
  master-connection.js guards reads and opens during cleanup and keeps its
  handle on failure. The recorded failure details are internal diagnostics.
- backend/src/tenant-integration.js and src/integration/tenant-registry.adapter.js
  preserve provider access for retry. backend/src/server.js marks readiness
  false, signals drain, closes HTTP, waits for tenant cleanup, then attempts
  master cleanup even after a tenant failure. It remembers successful stages.
  Concurrent shutdown calls share a promise. Later calls retry failed stages.
- A single failed cleanup rejects with the original error object. Multiple
  failures produce AggregateError with the original causes. Driver messages
  are private. The lifecycle logs a generic stage failure. Startup cleanup
  preserves the original initialization result. Explicit shutdown rejects
  on cleanup failure and the CLI reports nonzero exit status.

## Evidence and limits

See [commands](AUTH_DAY_1_TEST_PLAN.md). Tenant lifecycle and master tests
inject repeated failures, late opens, overlapping closes and independent
handles. Backend tenant-connection-manager, server.lifecycle, auth-runtime,
tenant-integration and team-contracts exercise the callers. Real MongoDB
covers ordinary shutdown. Forced close errors are simulated. A driver that
never settles can still hold shutdown open. No process restart can recover
an in-memory handle.
