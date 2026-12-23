# Phase 3 lifecycle and tenant integration

## Inspection before implementation

The clean Siddharth checkout (842822c) injects createDatabaseHooks through
backend/src/start.js. It mounts public config on the existing tenant router.
The wrapper retains frontendOrigin but the service's public allowlist omits
it. No update service, handler or PATCH registration exists. Both close hooks
discard their rejected promises. The signal handler only observes rejection.

Godson 5bd7f35 supplies the tenant router, registry resolution, authenticate
(which verifies the principal tenant), and exact-string requireRole. There is
no PATCH frontend-origin route. His backend/src/server.js caches shutdown,
drains HTTP, logs cleanup failures and returns ok true. Its CLI exits zero on
any resolved status. His registry middleware drops frontendOrigin and his auth
router checks CLIENT_URL. These remain owner-side integration gaps.

Rojin 2f8de9e supplies the tenant repository through the master provider.
database/src/models/tenant.model.js exports normalizeFrontendOrigin directly.
The package index does not re-export it. updateFrontendOrigin matches only
_id and returns the ID projection without slug or name. The manager resets
closeAllPromise after rejection. The master module clears closePromise and
drops its handle before close completion. The provider delegates cleanup.

## Implemented Option C — process-level recovery

This supersedes previous retry guidance for application shutdown. One set of
hooks belongs to one server process. A failed master open remains rejected.
Readiness stays false and recovery requires restart. Ordinary tenant opens
during healthy operation are still managed by the database package.

| Event | Integrated behavior |
|---|---|
| First initialization | Cache the master connection attempt. Publish the container only after success. |
| Shutdown begins | Godson marks shutdown and signals the provider. The wrapper blocks new model resolution and container creation. HTTP stops and drains. |
| Tenant close | Share one promise, including its rejection. Pending opens settle through the provider. |
| Master close | Wait for any started tenant cleanup and master open to settle. Attempt master close once even on tenant failure. |
| Cleanup failure | Record only drain, tenant or master. Reject with generic text. Preserve the failed outcome until restart. |
| Final result | The start.js compatibility adapter observes the real lifecycle result and recorded stages. Concurrent and later shutdown calls share the same promise. A failed hook forces ok false. The signal handler sets exit status 1 on failure or rejection. |

No adapter initiates a retry. Godson still owns ordering and HTTP shutdown.
The compatibility adapter cannot observe an HTTP-only error swallowed inside
server.js. It only protects the injected startup path. Godson should report
unsuccessful shutdown for every failed stage and use a nonzero CLI exit code.

## Direct manager shutdown

The [compatibility patch](AUTH_INTEGRATION_GAPS.md#assembling-the-shutdown-fix)
retains the original shutdown promise after rejection. Once shutdown starts,
individual close requests join the global outcome and per-connection close
results remain cached. Failed closures stay visible for diagnostics. An
ordinary connection attempt that fails before shutdown can still be retried.

The original backend test checks promise identity after rejection. The
database regression test now checks that a second global call and an
individual close cannot retry a failed close or clear its diagnostics.
The patch targets the isolated assembly. The published database branch
still resets its promise. Master cleanup remains protected by the application
hooks.

## Phase 3 verification

Run from backend in a temporary combined tree with the pinned Express
infrastructure, Siddharth modules and official Rojin database.

```sh
node --test --test-isolation=none --test-name-pattern='Option C|startup signal handler|shutdown during master startup|real lifecycle reports' integration/team-contracts.js
```

Five passed, zero failed, zero skipped. The actual lifecycle was used with
controlled driver handles. A separate Node process exercised the startup
SIGTERM listener and exited 1 after a simulated master close failure.
See the [complete results](AUTH_DAY_1_TEST_PLAN.md#phase-3-verification).
