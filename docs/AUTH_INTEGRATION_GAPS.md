# Dependencies and next actions

[Verified revisions](WEEK_2_IMPLEMENTATION_FREEZE.md) · [Failures](AUTH_DAY_1_TEST_PLAN.md)

| Owner | Receives from Siddharth | Required action and acceptance |
|---|---|---|
| Godson | Injected lifecycle, validated grants, helper and five-field principal | Choose one startup script. Wire the helper or match its failure behavior in auth.routes.js, cap cookies at the original deadline, align CORS and mutation Origin checks. Pass browser login, refresh, logout, replay and delivery loss. |
| Godson | Branded safe service errors | In error.middleware.js mask unknown 500 text outside development. In error-propagation.test.js explicitly select development when asserting stacks. Pass both modes, keeping production diagnostics private. |
| Godson and Rojin | Explicit partial-close retry and integration regression | Reconcile tenant-connection-manager.test.js with R's retryable failed handles. Test shared in-flight promise, successful handle removal, awaited retry and no unhandled rejection. Decide whether server.js runs a bounded retry before closing master. |
| Rojin | Trusted scope adapter, assignment and provisioning acceptance tests | Keep canonical assignment checks, audit legacy aliases, decide master handle retention after close errors. Supply approved atomic or recoverable registration primitives and failure fixture. |
| Nitesh | [HTTP examples](AUTH_EXPRESS_INTEGRATION.md) and callback recovery contract | Add live refresh, normalize me, preserve logout Bearer, gate activation on origin agreement and exercise real browser restoration, logout, stale responses and tenant switch. |
| Team | [Role proposal](AUTH_RBAC_SERVICE_CONTRACT.md) and [provisioning proposal](AUTH_DATABASE_CONTRACT.md) | Approve eligibility, account linking, duplicate disclosure, role changes and sensitive operations before enabling. Approve cookie topology and CSRF controls. |

Siddharth retains service tests and should rerun the complete ledger after each
owner change. Do not patch teammate packages in the assembly to obtain a pass.
