# Member 2 integration handoff

[Current revisions](WEEK_2_IMPLEMENTATION_FREEZE.md) · [Results](AUTH_DAY_1_TEST_PLAN.md) · [External gates](AUTH_INTEGRATION_GAPS.md)

## Godson

The tested path uses Node 26.13.1 and backend/src/start.js. It loads Express
dotenv before validation, injects createDatabaseHooks into createServerLifecycle
and publishes tenantService, brandingService, tenantConfigService,
resolveTenantDatabase and authService. Keep the shared ServiceError brand.
Select one deployment entry point. Never run both startup paths together.

Mark shutdown, stop new tenant acquisition, drain HTTP, await closeTenantConnections
and then call closeDatabase even on tenant failure. Only the last hook closes
master. Concurrent tenant closes share an attempt. A failed tenant attempt can
be retried explicitly against remaining handles. Master failure is terminal.
See [controller projections and failure recovery](AUTH_EXPRESS_INTEGRATION.md).
Retain the five-field principal and exact role checks.

## Rojin

Keep the public factories, trusted ID lookups, Membership and Session definitions,
conditional digest rotation and provider drain hook. Confirm failed-close semantics
and [canonical assignment migration](AUTH_DATABASE_CONTRACT.md). Keep registration
disabled until the team approves a strategy. From the combined backend only,
with dedicated test infrastructure and the selected implementation available

- Use `node integration/auth-live.js --registration-contract` for shared-client
  transactions on a capable deployment. Force rollback, verify both collections
  remain empty, then verify creation, duplicate rejection and login.
- Use `node integration/auth-live.js --recovery-contract` for approved durable
  recovery with database/tests/fixtures/registration-recovery. Interrupt after
  identity creation, deny login, reconcile twice and verify a clean retry.

Neither future gate ran. Normal disabled registration left both collections empty.

## Nitesh

Consume login data.user and the flat me data projection. Use current role only.
Keep signup disabled. Refresh and logout now work over HTTP, pending browser approval. Follow
the [browser checks](AUTH_EXPRESS_INTEGRATION.md) before enabling real sessions.
