# Combined Week 3 + Week 4 Sprint — Day 7 Integration Report

Date: 2027-01-01  
**Level 2 Integration Verdict: `BLOCKED`**

## 1. Inspected Branch Snapshots (Read-Only)
| Member | Branch | Exact Commit SHA | Latest Scope |
|---|---|---|---|
| M1 — Godson | `origin/Godson` | `c180d9b98a8493529030f27569f5e044c731c463` | Tenant model access via application container |
| M2 — Siddharth | `origin/Siddharth` | `e04f935346733b242b7e333ae3109d9034f04a03` | Resilient Stripe webhooks (master claims, lease renewal, fencing, retries) |
| M3 — Nitesh | `Nitesh` | `2a74f43f969ecd045d5fc5525cdd375b36ecba6f` | Day 6 M2 billing DTO alignment, sync statuses, permission nav/tour refinement |
| M4 — Rojin | `origin/Rojin` | `141c27799d04aecf97ace015e12fec4dc063a2d4` | Compound `usage_pending_order` index & 30k-record synthetic benchmark |

Note: No teammate branches were checked out, merged, or modified inside the working repository.

## 2. Environment Check (Disposable Assembly Attempt)
- **Host Node:** `v24.11.1` (backend previously verified on `v26.13.1`).
- **Docker:** `docker.exe` present at `C:\Program Files\Docker\Docker\resources\bin\docker.exe`, **daemon offline** (`DOCKER_EXIT=1`: `open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`).
- **Local `mongod`:** Not present on `PATH`.
- **Conclusion:** Disposable MongoDB replica-set assembly and live HTTP/auth/RBAC/billing execution could **not** be run in this session. Zero simulated results are misrepresented as integrated runtime passes.

## 3. Confirmed Source-Level Integration Failures & Findings
### 3.1 M1 Webhook Route Fails M2 `billing-http.js` Contract
- `origin/Siddharth:backend/integration/billing-http.js` sends a signed `customer.subscription.updated` event to `POST /api/v1/billing/webhook` and asserts `f.account.subscription.status === 'paused'` and `f.receipts.size === 1` after HTTP `200`, followed by replay idempotency.
- `origin/Godson:backend/src/routes/billing.routes.js` (`c180d9b`) calls `stripeService.constructEvent(req.rawBody, signature, secret)`, validates shape, hits an empty `switch (event.type)` block, and immediately returns `res.status(200).json({ received: true })` **without calling `stripeService.processWebhookEvent(event)`**.
- **Owner:** M1 (Godson) — wire `processWebhookEvent` and await completion before acknowledging `200`.

### 3.2 M1 Missing Billing Read Routes & Validator Mismatch
- `GET /api/v1/billing/subscription` and `GET /api/v1/billing/usage` are **absent** from `origin/Godson:backend/src/routes/billing.routes.js`.
- `/subscribe`, `/cancel`, `/portal`, `/invoices`, and `/usage` still accept legacy bodies/queries and return wrapped payloads inconsistent with M2 `docs/BILLING_SERVICE_CONTRACT.md`.
- `billing.routes.js` imports `validateSubscribe`, `validateReportUsage`, `validatePortal`, `validateInvoiceListQuery` from `billing.validators.js` but uses inline schemas instead (omitting `EMAIL_PATTERN` on `/subscribe`).
- **Owner:** M1 (Godson).

### 3.3 M2 `billing-frontend.js` Assertion vs Day 6 Normalizers (Verified Directly in Node)
M2's `backend/integration/billing-frontend.js` imports `cleanSubscription` and `cleanUsage` directly from `frontend/src/features/billing/metrics.js` and executes:
```js
assert.deepEqual(cleanSubscription(subscription), subscription);
assert.deepEqual(cleanUsage(usage), { ...usage, includedRequests: undefined });
```
Running Day 6 `frontend/src/features/billing/metrics.js` (`2a74f43`) directly against M2's exact published DTO shapes proves **zero required-field loss**:
- `cleanSubscription(sub)` preserves all 11 M2 fields (`planName`, `status`, `interval`, `intervalCount`, `metered`, `cancelAtPeriodEnd`, `priceCents`, `currency` normalized uppercase `'usd'` → `'USD'`, `renewsOn`, `periodStart`, `periodEnd`, `paymentMethod: null`) and explicitly adds presentation fields `seats: null`, `canceledAt: null`.
- `cleanUsage(usage)` preserves all 8 M2 fields (`metric`, `usedRequests`, `periodStart`, `periodEnd`, `lastSyncedAt`, `syncStatus`, `daily`, `endpoints`) and intentionally attaches `dataQuality` metadata (`duplicateDailyDates`, `duplicateEndpoints`, `invalidDailyCount`, `invalidEndpointCount`, `dailyTruncated`, `endpointsTruncated`, `reversedPeriod`, `invalidSyncStatus`, `invalidMetric`, `dailyOverflow`, `dailyTotal`).
- **Resolution:** M2 should compare projected fields / strip `dataQuality` and explicit nullable presentation fields rather than asserting raw `deepEqual` against an internal UI normalizer. (M2's file was **not** edited.)

### 3.4 M4 Persistence & Performance (`141c277`)
- M4 added compound index `usage_pending_order` (`{ tenantId: 1, metric: 1, batchId: 1, at: 1, id: 1 }`) without changing repository signatures.
- M4's synthetic benchmark report (`database/BILLING_QUERY_PERFORMANCE.md`, 30,000 total / 150 pending) records keys/docs examined reduced `150 → 1`, blocking sort eliminated, `721/721` database tests passed on M4's branch.
- **Unverified:** Real MongoDB combined webhook claim/lease/takeover/recovery test with M2 `e04f935` + M1 `c180d9b`.

### 3.5 Cross-Branch RBAC Contract Mismatches
- `PATCH /api/v1/tenant/memberships/:userId`: M1 accepts `role` + string `expectedRevision`; M2/M4 canonical service contracts diverge on `roleKey` vs `role` and membership revision presence.
- `GET /api/v1/tenant/permissions` omits `permissionIds` required by `POST /api/v1/tenant/roles/:roleId/permissions`.
- No HTTP permission-removal route exists.
- No authoritative current-user granular permission endpoint exists (live frontend RBAC remains fail closed).

### 3.6 Currency Minor-Unit Semantics
- Frontend `formatMinorUnits` (`src/utils/format.js`) respects `Intl.NumberFormat` `maximumFractionDigits` (`USD`, `INR`, `JPY`, zero, signed values verified in `tests/day6IntegrationReadiness.test.jsx`).
- Provider-specific Stripe currency minor-unit exceptions vs CLDR/`Intl` and unknown ISO codes still require explicit M2 confirmation; no universal Stripe currency compatibility is claimed.

## 4. Reported Teammate Test Counts (Quoted — Not Re-Executed Here)
- **M1 — Godson:** reported `906` backend tests passed (prior snapshot `c180d9b`).
- **M2 — Siddharth (`e04f935`):** reported `380` backend tests passed (`45` billing, `18` webhooks — focused suites overlap full count; **do not sum**); combined `billing-http.js` and old Day 5 `billing-frontend.js` checks failed; real MongoDB recovery & Stripe test mode unverified.
- **M4 — Rojin (`141c277`):** reported `721/721` database tests passed (`5` perf, `74` billing overlap full count).

## 5. Previously Verified Integrated Auth Note (`a792969`, 2026-12-28)
Historical pre-merge verification on disposable MongoDB 6.0.14 + Node `v26.13.1` passed `check-integrated-auth.mjs` and `check-phase6-multitab.mjs` (3/3 engines) against earlier branch snapshots (`b871f0c`, `7579974`, `8d0c85f`). Because teammate branches have advanced substantially since then, those auth/security checks must be **re-run** once the current 4-branch assembly is ready.
