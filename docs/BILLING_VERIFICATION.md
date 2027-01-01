# Phase 6C billing verification · 2027-01-01 UTC

**Keep billing disabled.** The service regression suite passes. Direct M1 user-route checks and two M3 usage checks fail. Database durability and real Stripe behavior have not been established in this run. See the [API and currency contract](BILLING_SERVICE_CONTRACT.md) and [proposed payment design](BILLING_PAYMENT_CONFIRMATION_DESIGN.md).

## Source provenance

The Siddharth worktree started clean. Starting and ending HEAD were e04f935346733b242b7e333ae3109d9034f04a03. No prior edits to preserve. Only M2 source, tests and documentation changed. No Git writes, branch switches, package installations, application deployments or changes to other members' implementations.

| Owner | Exact audited source | Verification |
|---|---|---|
| M1 | [84819e1ac9ec55b272901f15a8728bbbfade222a](https://github.com/Zek-Vampire/TenantOS/tree/84819e1ac9ec55b272901f15a8728bbbfade222a/backend) | GitHub comparison confirms integration ancestor bf6cc3e53f9f188fa605befa9e5a27ffcd90b17b |
| M3 | [b34803edb15e74a1687093767cf76199c7f2b93d](https://github.com/Zek-Vampire/TenantOS/tree/b34803edb15e74a1687093767cf76199c7f2b93d/frontend) | GitHub comparison confirms alignment ancestor 2a74f43f969ecd045d5fc5525cdd375b36ecba6f |
| M4 | [141c27799d04aecf97ace015e12fec4dc063a2d4](https://github.com/Zek-Vampire/TenantOS/tree/141c27799d04aecf97ace015e12fec4dc063a2d4/database) | Local source compared with e944d00c5f9ec7801d7a6dbaeb043a7e4d0da7c5. Only the pending index, performance test and benchmark document changed. |

Local Godson c180d9b98a8493529030f27569f5e044c731c463 and Nitesh 26d501b6f0c7b178cceba0fbf9cc257f64798b1a were stale. GitHub read-only comparisons showed each audited revision matched its branch tip at inspection. The temporary snapshot used exported local trees plus the changed relevant source files retrieved at those exact GitHub revisions. M1 routes, adapter, server and integration test were current. The raw parser was unchanged. All six M1 billing module files matched M2 HEAD before this work. The test assembly used current M2 source and installed dependencies, the actual M3 billing modules, format helper and unchanged imports, and M4 database source. No frontend mock, rewritten sibling route or substitute normalizer was used. This is a targeted combined snapshot, not a full integrated application.

## Changes

| File | Purpose |
|---|---|
| backend/integration/billing-frontend.js | Compare authoritative fields in real normalizers and isolate presentation-only differences |
| backend/integration/billing-http.js | Trace principal and service input, response shape, webhook receipt and unresolved-claim behavior on loopback |
| backend/src/modules/billing/currency.js | Central technical allowlist, Stripe code handling, minor-unit exponents and safe integer predicates |
| backend/src/modules/billing/stripe.js | Reject unsupported or malformed Prices before outbound creation, preserve explicit null |
| backend/src/modules/billing/accounts.js | Fail closed on malformed invoice pages and preserve signed due, paid and pagination |
| backend/tests/fixtures/billing.js | Model explicit null unit_amount and boolean has_more |
| backend/tests/billing-currency.test.js | Monetary boundary, permission and exact-input tests |
| docs/BILLING_SERVICE_CONTRACT.md | Current API, amount policy, integration boundaries and outstanding changes |
| docs/BILLING_PAYMENT_CONFIRMATION_DESIGN.md | Proposed alternatives and approval gates, no payment code |
| docs/BILLING_VERIFICATION.md | Reproducible evidence and handoff |

## Tests

Node 26.13.1 and stripe 23.4.0. Counts overlap across commands. Commands run from backend unless noted.

| Command | Pass | Fail | Skip |
|---|---:|---:|---:|
| `node --test --test-isolation=none tests/billing*.test.js` before edits | 45 | 0 | 0 |
| `node --test` after edits | 387 | 0 | 0 |
| `node --test --test-isolation=none tests/billing*.test.js` | 52 | 0 | 0 |
| `node --test --test-isolation=none tests/billing-currency*.test.js` | 7 | 0 | 0 |
| `node --test --test-isolation=none tests/billing-webhooks*.test.js` | 18 | 0 | 0 |
| `node --test --test-isolation=none tests/billing-sync*.test.js` | 17 | 0 | 0 |
| `node --test --test-isolation=none tests/rbac*.test.js` | 39 | 0 | 0 |
| `node --test --test-isolation=none tests/auth*.test.js` | 59 | 0 | 0 |

Combined checks used CLIENT_URL=http://tenantos.local:5173 for HTTP and NODE_PATH pointing at the temporary backend/node_modules for database package resolution. M1 runtime tests use injected dependencies. The HTTP tests use real Express middleware, signed raw bytes and M2 services with controlled auth, tenant, permission, repository and Stripe API responses. The M2 suite uses local SDK signatures, simulated Stripe and repository doubles. All takeover, process restart and crash cases in M2 are simulations.

| Combined command | Pass | Fail | Skip |
|---|---:|---:|---:|
| `node integration/billing-frontend.js` before edits | 0 | 1 | 0 |
| `node integration/billing-http.js` before edits | 1 | 0 | 0 |
| `node integration/billing-frontend.js` final | 24 | 2 | 0 |
| `node integration/billing-http.js` final | 1 | 8 | 0 |
| `node --test tests/billing-integration.test.js` M1 composition | 24 | 0 | 0 |
| `node integration/billing-persistence.js` disconnected M4 factories, before and after edits, each | 1 | 0 | 0 |
| From database, `node --test --test-isolation=none tests/database/*.test.js` selected billing models | 74 | 0 | 0 |
| From database, `env -u TENANTOS_TEST_MONGODB_BILLING_URI node --test --test-isolation=none tests/integration/*.test.js` selected billing integration suites | 0 | 0 | 5 |

The isolated database snapshot included master-billing-models and tenant-billing-models. The dedicated MongoDB URI was absent and kept unset. The skipped integration files were billing-account, billing-store, master-billing-persistence, usage-persistence and usage-query-performance. No MongoDB queries, separate worker processes, migrations or benchmarks were run against a database. No result from a teammate's earlier run is counted here.

The separate `node integration/billing-stripe.js` check would retrieve a Price, expanded product and applicable meter over the network. It was deliberately not run because there was no approved test account exercise. No Stripe network calls, charges, subscriptions or customer writes were made. Official Stripe documentation was reviewed separately.

## M3 results

The old whole-object comparison failed on extra presentation fields. It is replaced by comparisons of the original service values. The updated checks use the actual M2 services and M3 normalizers, including separate tests for malformed data.

- Subscription passes planName, status, interval, intervalCount, currency, priceCents, metered, cancelAtPeriodEnd, renewsOn, periodStart, periodEnd and paymentMethod. All eight statuses, licensed and metered pricing, scheduled cancellation, null plan and malformed input are covered.
- Usage passes metric, periodStart, periodEnd, usedRequests, UTC daily dates and counts, ordinary endpoint method, path and counts, all five syncStatus values and non-null lastSyncedAt. Zero and empty arrays survived. Duplicate data, unsafe totals, malformed dates and invalid metrics were checked. Two failures are detailed below.
- InvoicePage passes id, status, created, amountDue, amountPaid, currency and hasMore with empty and multi-row pages, zero, differing and signed values. Malformed dates, malformed currency syntax, missing or unsafe amounts, duplicate IDs and malformed envelopes were checked. No generated invoice URLs or periods were needed. M3 still needs to use the approved currency set for display instead of trusting syntax or browser formatting.

| File and method | Reproduction | Current result | Required M3 correction |
|---|---|---|---|
| frontend/src/features/billing/metrics.js cleanUsage, line 99 | Pass a pending zero-usage projection with lastSyncedAt null | undefined | Preserve explicit null. Only absent or invalid timestamps may normalize to undefined. |
| Same file, normalizeEndpoints, line 57 | Pass two GET routes with /api/v1/ followed by resource/ repeated 18 times and then first or second | Both labels collapse to the same 160-character prefix | Preserve the full canonical route in data and keys. Shorten presentation only. |

## M1 results

All eight user-route cases reached the verified acme factory with the expected principal. Tests call backend/src/routes/billing.routes.js through Express. Each method must receive exactly {principal}. Return the awaited result as data in {success:true,data}. Preserve empty-body validation and prohibit client options. Correct both inline and shared schemas in backend/src/validators/billing.validators.js.

| Route relative to /api/v1/billing | Observed | Required M1 change |
|---|---|---|
| POST /subscribe | Empty body 400. Old body passes email, priceId, successUrl, cancelUrl, name into subscribe and gets 403. Handler expects checkout and ID fields. | Accept empty body, remove extra arguments, return Subscription directly with 201 |
| GET /subscription | getSubscription receives correct input. Both null and active responses return 200 with data.subscription. | Return data equal to null or the direct Subscription. Two failed cases. |
| POST /cancel | cancelSubscription succeeds with 200 but reading result.subscription serializes data as an empty object | Return the complete result directly |
| POST /usage | Empty body 400. Old reportUsage call sends metric, quantity, periodStart, periodEnd and idempotencyKey and gets 403 | Restrict to authorized internal flush with no browser quantities. Return the direct status object. |
| GET /usage | getUsage receives correct input and returns 200 with data.usage | Return the direct Usage object |
| GET /invoices | listInvoices receives options even with no query and returns 403. Handler drops hasMore. | Omit options and preserve InvoicePage |
| POST /portal | Empty body 400. Old openPortal call passes returnUrl and gets 403 | Use the configured return destination and return {url} with no-store |
| POST /webhook | Tampered body 400, signed event 200, duplicate 200, busy claim 503. Exactly one master completion. | Keep both awaited steps. In backend/src/app.js replace startsWith and unbounded chunk collection with a bounded exact POST raw parser before JSON. |

The M1 adapter composes the existing registry with billing, initializes master indexes, supplies canonical store, master lease repository, permission evaluator and trusted lookup. Configuration, missing dependencies and initialization failures prevent successful construction. The server starts scheduling after registration and stops it after HTTP drain. A scheduler start exception is logged while readiness still returns true. M1 should surface degraded readiness and verify the server-side completion hook. Exercise this composition with actual persistence before release.

## M4 and release gates

The three root operations are forTenant, tenantForCustomer and dueTenants. The ten scoped operations are account, reserve, commit, received, periodAt, record, usage, claim, complete and reject. Master claim, bindTenant, assertLease, renewLease, complete and markFailed remain separate. M4 checks active assignment and bound database, validates owner, token, database-side expiry and fence, and publishes tenant receipts through revisioned journals. M2 checks the receipt before master completion. The usage_pending_order index adds tenantId, metric, batchId, at and id ordering without changing the API. Disconnected checks do not prove query plans or atomicity across databases.

- M2 implemented the service hardening and integration tests. USD 2, INR 2 and JPY 0 are the technical exponents for licensed and metered representation. Product and provider approval remains open. No new payment flow was implemented.
- M1 and M3 must resolve the route and normalization failures above. M3 should also omit unsupported invoice query settings and keep live operations gated.
- M4 and M2 must verify real concurrent claims, expiry, takeover, journal recovery, duplicate publication, lost acknowledgements, usage query plans and shutdown on an approved disposable MongoDB instance.
- After a payment design decision, implement the selected flow and test mode-specific Stripe behavior, authenticated browser paths, secrets handling and recovery end to end. Require explicit release approval before enabling billing.
