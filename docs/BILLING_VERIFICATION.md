# Week 4 · Siddharth verification

Worktree base f9ca6e6 on Siddharth. Local sibling snapshots used for integration were Godson 2a40498, Rojin 7bfb3b4 and Nitesh e661b1b. The root README was absent. See the [service and handoff contract](BILLING_SERVICE_CONTRACT.md) for configuration, calls, outputs, decisions and required changes by owner.

| Day | Evidence | Open dependency |
|---|---|---|
| 4 | Official SDK, opt-in config, customer reservation, subscription lifecycle, invoices, portal and webhook verification | Stripe test account configuration and payment setup |
| 5 | Completion hook, request identity, period, daily and route aggregation, meter event submission | M1 trusted completion capture and M4 durable storage |
| 6 | Interval, manual cycle, competing workers, retries, lease expiry, terminal review and shutdown | M4 atomic operations and restart tests with real persistence |
| 7 | Runtime and permission integration, signed Express webhook, frontend projections, backend regression | M1 principal and payload alignment plus GET routes, M3 live transport, M4 implementation and end-to-end verification |

## Files and reasons

| File | Purpose |
|---|---|
| backend/.env.example | Disabled configuration template without credentials |
| backend/package.json | Pin official Stripe client |
| backend/package-lock.json | Reproducible install |
| backend/src/config/runtime.js | Validate settings and keep credentials outside enumerable runtime data |
| backend/src/start.js | Forward optional composition dependencies |
| backend/src/tenant-integration.js | Bind registry, permissions and storage, start and drain worker |
| backend/src/modules/billing/index.js | Tenant factory, permission checks, signed event dispatch and lifetime |
| backend/src/modules/billing/stripe.js | Client, configuration, product inspection and safe errors |
| backend/src/modules/billing/accounts.js | Customer, subscription, invoices, portal and lifecycle receipts |
| backend/src/modules/billing/usage.js | Eligible completions and validated period aggregates |
| backend/src/modules/billing/sync.js | Claims, reporting, retry policy and interval |
| backend/tests/fixtures/billing.js | Controlled API and repository doubles |
| backend/tests/billing.test.js | Configuration, accounts, access, signatures and runtime tests |
| backend/tests/billing-sync.test.js | Measurement, isolation, failure and restart tests |
| backend/integration/billing-http.js | M1 loopback webhook and duplicate delivery test |
| backend/integration/billing-frontend.js | M3 normalizer compatibility test |
| backend/integration/billing-stripe.js | Read-only test-mode price inspection |
| docs/BILLING_SERVICE_CONTRACT.md | Team contracts and operational recovery |
| docs/BILLING_VERIFICATION.md | Status, file inventory, evidence and gaps |

## Test results

Node 26.13.1 from backend. Focused results overlap the full suite. Counts are independent per command.

| Command | Pass | Fail | Skip |
|---|---:|---:|---:|
| `node --test` | 361 | 0 | 0 |
| `node --test --test-isolation=none tests/billing*.test.js` | 26 | 0 | 0 |
| `node --test --test-isolation=none tests/auth*.test.js` | 59 | 0 | 0 |
| `node --test --test-isolation=none tests/rbac*.test.js` | 39 | 0 | 0 |
| `node integration/rbac-auth.js` | 1 | 0 | 0 |
| `node integration/billing-stripe.js` | 0 | 0 | 1 |

Combined checks ran outside the worktree with local snapshots of M1 backend, M4 database, M3 frontend package and billing metrics, overlaid with M2 backend source, tests, integration, scripts, manifests and installed dependencies. Express checks used CLIENT_URL=http://tenantos.local:5173.

| Combined command | Pass | Fail | Skip |
|---|---:|---:|---:|
| `node integration/rbac-middleware.js` | 2 | 0 | 0 |
| `node --test tests/billing.routes.test.js tests/billing.validators.test.js` | 66 | 0 | 0 |
| `node integration/billing-http.js` | 1 | 0 | 0 |
| `node integration/billing-frontend.js` | 1 | 0 | 0 |

Billing tests use controlled storage and Stripe responses with real local SDK signature generation and verification. The HTTP test uses the actual Express route, a test tenant hostname and a local listener. Tampering returned 400. The original and duplicate returned 200 with one receipt. M1 route tests use service doubles and do not establish authorized user operation compatibility. The frontend check loads real normalizers only.

The Stripe price check skipped without test credentials. No external payment, customer, webhook delivery or meter submission was attempted. No MongoDB billing test ran because the M4 snapshot has no billing store. Browser, actual persistence, multi-process durability and full authenticated billing HTTP flows remain unverified. Keep billing disabled until these dependencies are integrated and tested.
