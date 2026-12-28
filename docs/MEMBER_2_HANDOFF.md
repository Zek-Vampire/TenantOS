# Integrated backend handoff

> Scope — The combined test assembly included Express and database changes that are excluded from the Siddharth branch.

Use Node 26.13.1 and install backend and database dependencies independently.
Run backend/src/start.js through npm start or npm run dev. It injects one
set of hooks into the Express lifecycle. Do not launch server.js in parallel.
The official sibling database now supplies the registry and tenant models.
Check [revisions](WEEK_2_IMPLEMENTATION_FREEZE.md) before replaying the
[verification commands](AUTH_DAY_1_TEST_PLAN.md).

- Godson and Siddharth share the [HTTP contract](AUTH_EXPRESS_INTEGRATION.md).
  Provision a canonical HTTPS frontendOrigin on each production tenant. Preserve
  the incoming trusted Host and browser Origin. Do not infer either from arbitrary
  forwarded headers. CLIENT_URL still serves non-auth CORS.
- Rojin's [database contract](AUTH_DATABASE_CONTRACT.md) covers scoped storage.
  Apply [shutdown semantics](CONNECTION_MANAGER_RECONCILIATION.md). Await
  shutdown errors and retry failed handles explicitly.
- Nitesh's live adapter uses the flat me projection and credentialed refresh.
  The browser harness runs with live auth enabled and mocks disabled.
- Public registration stays disabled despite a working internal Saga. Review
  the [remaining decisions](AUTH_INTEGRATION_GAPS.md) before activation.
