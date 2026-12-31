# M2 billing integration verification

**Release decision — keep billing disabled.** M2 unit and backend regression tests pass. Current M1 webhook acknowledgement and M3 subscription normalization fail combined checks. MongoDB-backed recovery and Stripe test mode remain unverified.

## Scope and reference snapshots

The worktree started clean on Siddharth at cc4a30f9b28af51d2af73fc4f6f54a497b0a875f with no staged edits. The initial local Rojin snapshot was 7bfb3b4 and Nitesh was ac3b839. Rojin's v2.2 source was read directly at e944d00 via GitHub. By final testing the local sibling references included the requested revisions. Only read-only Git commands were used. Combined tests used temporary snapshots outside the branch.

| Member | Final reference |
|---|---|
| Godson | c180d9b98a8493529030f27569f5e044c731c463 |
| Rojin | e944d00c5f9ec7801d7a6dbaeb043a7e4d0da7c5 |
| Nitesh | 26d501b6f0c7b178cceba0fbf9cc257f64798b1a |

See the [service contract](BILLING_SERVICE_CONTRACT.md) for the complete HTTP matrix, M4 operations, failure mapping, retry policy and DTOs.

## Files changed

| Path | Reason |
|---|---|
| backend/src/modules/billing/webhooks.js | New verification boundary, runtime-local identity check, master claims, lease renewal, fencing, retry classification and completion |
| backend/src/modules/billing/index.js | Require explicit repository injection, verify active tenant before binding, track webhook work and narrow the authenticated M1 principal for RBAC |
| backend/src/modules/billing/accounts.js | Forward reservation IDs, pass webhook claims into tenant publication and recover existing receipts |
| backend/src/modules/billing/sync.js | Compare the live meter payload configuration with historical and current subscription snapshots before sending |
| backend/src/tenant-integration.js | Forward the canonical store and separate master webhook repository through billingDependencies |
| backend/tests/billing-webhooks.test.js | New tests covering authentication of event objects, races, errors, retries, lost acknowledgements, shutdown and principal handling |
| backend/tests/billing.test.js | Supply the required master dependency in the production hook fixture |
| backend/tests/billing-sync.test.js | Cover changed meter mappings with the original batch policy |
| backend/tests/fixtures/billing.js | Simulate account reservation and lease validation in tenant commits |
| backend/tests/fixtures/webhook-claims.js | New controlled master repository double with an independent test clock and fences |
| backend/integration/billing-persistence.js | New disconnected M4 factory, registry and M2 wiring check |
| docs/BILLING_SERVICE_CONTRACT.md | Replace the persistence proposal with verified interfaces and M1/M3 handoffs |
| docs/BILLING_VERIFICATION.md | Record current results, scope, limitations and release criteria |

## Test evidence

Node 26.13.1. Commands from backend unless indicated. Counts overlap across focused runs and the full suite.

| Command | Passed | Failed | Skipped |
|---|---:|---:|---:|
| `node --test --test-isolation=none tests/billing*.test.js` before edits | 26 | 0 | 0 |
| `node --test` after edits | 380 | 0 | 0 |
| `node --test --test-isolation=none tests/billing*.test.js` | 45 | 0 | 0 |
| `node --test --test-isolation=none tests/billing-webhooks.test.js` | 18 | 0 | 0 |
| `node --test --test-isolation=none tests/billing-sync.test.js` | 17 | 0 | 0 |
| `node --test --test-isolation=none tests/auth*.test.js` | 59 | 0 | 0 |
| `node --test --test-isolation=none tests/rbac*.test.js` | 39 | 0 | 0 |
| `node --test --test-isolation=none tests/tenant-integration*.test.js` | 23 | 0 | 0 |

The SDK checks actual local signatures. Stripe API responses and both persistence scopes are simulated in the focused tests. A stale worker cannot publish or complete in the tested takeover scenarios. A redelivery after tenant publication completes with a new fence and no second subscription retrieval or commit. The model checks cannot establish instantaneous cross-database fencing or exactly-once execution.

Usage retains the api_requests metric, 120-second lease, 500-row limit, eight attempts and 23-hour replay horizon. Tests cover safe totals, tenant isolation, duplicate source IDs, changed bindings, expiry, stable identifiers after uncertain Stripe acceptance, scheduler operation and shutdown. Accepted meter events still require invoice reconciliation.

### Combined snapshot checks

The temporary backend combined M1 src with M2 src, tests, integration, package metadata and existing dependencies. M3 frontend/src and package.json supplied the normalizers. M4 database/src and package.json supplied actual public factories. NODE_PATH pointed at the existing backend/node_modules for disconnected database checks. No packages were installed. Only the two billing model suites and four named billing persistence suites were included under database/tests.

| Command | Passed | Failed | Skipped |
|---|---:|---:|---:|
| `node integration/billing-persistence.js` | 1 | 0 | 0 |
| From database, `node --test --test-isolation=none tests/database/*.test.js` in the selected snapshot | 74 | 0 | 0 |
| From database, `env -u TENANTOS_TEST_MONGODB_BILLING_URI node --test --test-isolation=none tests/integration/*.test.js` in the selected snapshot | 0 | 0 | 4 |
| `CLIENT_URL=http://tenantos.local:5173 node integration/billing-http.js` | 0 | 1 | 0 |
| `node integration/billing-frontend.js` | 0 | 1 | 0 |

**M4 scope.** The model suites were master-billing-models and tenant-billing-models. The factory check built disconnected Mongoose models and the actual createBillingPersistence and createBillingStore results. No MongoDB query or write was made. The dedicated local MongoDB URI was unconfigured and deliberately kept unset. Billing account, billing store, master billing persistence and usage persistence integration tests skipped. Rojin's previous published counts concern the old M2 baseline and are excluded here.

**M1 failure.** The real Express route rejected a changed body with 400 and returned 200 for the correctly signed event. The simulated subscription remained active instead of paused. The route awaits constructEvent only. It never calls processWebhookEvent. The test failed at the first state assertion, before duplicate HTTP delivery. Keep this test as a release gate.

**M3 failure.** The actual normalizer removed periodStart, intervalCount, metered and cancelAtPeriodEnd and added seats and canceledAt. Deep equality failed before usage assertions. Source inspection also found the missing retrying and failed statuses and incompatible invoice fields. These additional findings were not reached by that failing test.

**Stripe scope.** No live or test-mode network requests were made. The external billing check was intentionally excluded. The HTTP test used loopback and simulated Stripe responses. No real Stripe credentials or payment data were used.

## Release gates

- **Godson** must initialize and inject the composed registry, master persistence, canonical store and master webhook repository. Await processing before acknowledgement, bound the raw parser, add the subscription and usage GETs, pass authenticated principals and capture approved server completions.
- **Nitesh** must preserve the subscription, usage and invoice fields and status distinctions in the service contract. Keep live transport gated until authenticated routes pass.
- **Rojin and Siddharth** should run combined tests on isolated MongoDB with actual claims, journals, takeover, duplicate receipts, usage recovery and master completion. The current public repository API is sufficient for M2.
- **Team lead** should approve configuration and rollout after both combined checks pass, recovery is verified and an authorized Stripe sandbox exercise succeeds. No production readiness claim is made.
