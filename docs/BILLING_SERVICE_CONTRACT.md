# Phase 6C billing service contract

See [verification and file inventory](BILLING_VERIFICATION.md) for tested boundaries. The following contracts describe M2 code and proposed changes for the other owners.

## Runtime and Stripe

Use backend/src/start.js with the existing auth, RBAC, master MongoDB and HTTP settings. Keep BILLING_ENABLED=false until the repository, route and plan prerequisites are met. With no billing variables the feature is also off. Enabled startup validates local configuration and requires a permission evaluator and store. Tenant repositories are checked on use. Remote product checks happen on demand. No roles are granted.

| Environment | Value |
|---|---|
| BILLING_ENABLED | true to enable |
| BILLING_MODE | test by default, live requires explicit selection and a matching key |
| STRIPE_SECRET_KEY | Server-only secret key for the selected mode |
| STRIPE_WEBHOOK_SECRET | Signing secret for this endpoint |
| STRIPE_PRICE_ID | One active recurring Stripe Price |
| STRIPE_PORTAL_RETURN_URL | Operator-controlled HTTPS return destination, loopback HTTP allowed in test |
| BILLING_SYNC_INTERVAL_MS | 60000 by default, integer 1000–86400000 |

Use separate stores per Stripe account and mode. Configure the Stripe portal and a subscription event destination. The pinned stripe 23.4.0 client uses API 2026-12-16.endive, 10 s timeout and zero SDK retries. It calls customers.create/retrieve, prices.retrieve with expanded product, subscriptions.create/retrieve/update, billingPortal.sessions.create, invoices.list, billing.meters.retrieve, billing.meterEvents.create and webhooks.constructEvent. Customer and subscription metadata contain only the immutable verified tenantId. A mismatch requires reconciliation. No user profile updates, card data or client secrets enter these projections.

One subscription item per customer is supported. Provision a dedicated customer with a single applicable subscription for this meter. Keep the configured Price fixed while bindings exist. For licensed pricing subscription management works, but metering is unavailable. For metered pricing use an active raw sum meter with by_id customer mapping, distinct value and customer keys and no event time window. Verify that it measures API requests. Legacy usage records, pre-aggregated windows, other formulas and multi-item subscriptions are unsupported. Stripe supplies product name, interval and amounts. [Direct subscription creation](https://docs.stripe.com/api/subscriptions/create) uses default_incomplete. A required payment may leave it incomplete. Arrange payment setup or confirmation through a separate approved Stripe flow before rollout. Cancellation schedules the end of the current period.

The existing API has no confirmation operation. paymentMethod is always null. Subscription creation does not prove invoice settlement or future payment readiness. See the [payment design awaiting approval](BILLING_PAYMENT_CONFIRMATION_DESIGN.md).

## Currency and monetary values

The version-controlled technical allowlist lives in backend/src/modules/billing/currency.js. M2 fixtures use USD. M3's [Day 6 contract](https://github.com/Zek-Vampire/TenantOS/blob/b34803edb15e74a1687093767cf76199c7f2b93d/docs/WEEK4_DAY6_BILLING_CONTRACT.md) explicitly exercises USD, INR and JPY. These three are the proposed product scope and implemented compatibility set. No broader business approval or Stripe account eligibility was found. Approve each actual market, payment method and recurring collection policy before activation.

| Code | Exponent | Meaning of integer | Stripe considerations | Licensed | Metered |
|---|---:|---|---|---|---|
| USD | 2 | 14900 means 149.00 USD | Ordinary two-decimal representation | Yes | Yes |
| INR | 2 | 14950 means 149.50 INR | Ordinary representation. Review [India recurring mandates](https://docs.stripe.com/india-recurring-payments?integration=subscriptions) for applicable payment methods | Yes | Yes |
| JPY | 0 | 500 means 500 JPY | Zero-decimal presentment | Yes | Yes |

Yes denotes service representation with a compatible configured Price. This deployment still has a single Price. No FX conversion, payout support or client currency selection. getBillingCurrencyExponent accepts all-upper or all-lower ASCII codes from the table. The provider boundary requires lowercase and emits uppercase. Unknown, malformed, mixed-case and unapproved codes fail closed. No USD fallback. [Stripe's currency rules](https://docs.stripe.com/currencies) govern provider units. ISK and UGX have special backward-compatible scaling, HUF and TWD have distinct payout constraints and none of those four are enabled. Browser locale data is insufficient to decide provider scale.

- [Stripe Price](https://docs.stripe.com/api/prices/object) unit_amount is copied to the legacy field priceCents. Accept a nonnegative safe integer or explicit null. Reject missing, fractional, unsafe or coerced values before customer or subscription creation with BILLING_CONFIGURATION_ERROR. Never round unit_amount_decimal into an integer. A null amount remains unavailable, including when only tier or decimal pricing is available.
- For [metered pricing](https://docs.stripe.com/billing/subscriptions/usage-based/implementation-guide), an available amount is per unit. Never compute a period charge from usage and priceCents. Use actual invoices for charges. Unsupported configuration also blocks meter sends.
- [Stripe Invoice](https://docs.stripe.com/api/invoices/object) amount_due and amount_paid map independently to amountDue and amountPaid. Preserve signed safe integers including zero without arithmetic or coercion. A missing or invalid amount, unsupported row currency or malformed has_more rejects the page with BILLING_UNAVAILABLE. No partial page, implicit zero or fabricated pagination. List reads at most 50 rows, with no client pagination parameters.

Official Stripe sources accessed 2027-01-01 UTC. Additional currencies require reviewed Stripe units, account and product approval, explicit policy entries and end-to-end tests.

## Godson · M1 HTTP

In backend/src/routes/billing.routes.js keep registry resolution, authentication, verified tenant equality, billing permissions, origin checks and rate limits. At 84819e1 the router builds the correct principal. Extra arguments on four routes still fail closed and three methods wrap their responses incorrectly. The service factory is synchronous and its operations return promises. Build the following exclusively from verified middleware state for every user operation.

```js
const service = container.billingService(req.tenant.id);
const input = { principal: req.auth };
const data = await service.getUsage(input);
res.json({ success: true, data });
```

Use that input and direct data envelope for every user method. M2 requires tenantId, userId and role, permits the verified sessionId and tokenId fields and passes only the first three to the RBAC evaluator. M1 must authenticate the request first. Reject extra fields. Use empty write bodies and no query options. Require billing.read or billing.update independently.

| HTTP | Permission | Method | Data and change from current M1 |
|---|---|---|---|
| POST /api/v1/billing/subscribe | update | subscribe | 201 Subscription. Drop email, name, price and redirects. Remove checkout and provider ID wrapper. Returns existing non-ended subscription on replay. |
| GET /api/v1/billing/subscription | read | getSubscription | 200 Subscription or null directly. Remove subscription wrapper. |
| POST /api/v1/billing/cancel | update | cancelSubscription | 200 Subscription directly. Do not read result.subscription. Allowed for active, trialing or past_due |
| POST /api/v1/billing/usage | update | reportUsage | 200 {status} for one due batch, idle, synced, retrying or failed. Return result directly. Remove metric, quantity, period and key fields. Server-triggered flush only, never a browser recording API. |
| GET /api/v1/billing/usage | read | getUsage | 200 Usage directly. Remove usage wrapper. |
| GET /api/v1/billing/invoices | read | listInvoices | 200 InvoicePage. Remove status, limit and skip until pagination is agreed. Preserve hasMore. |
| POST /api/v1/billing/portal | update | openPortal | 200 {url} for an HTTPS hosted session. Remove returnUrl and prevent caching. |
| POST /api/v1/billing/webhook | Stripe signature | constructEvent then processWebhookEvent | 200 {received:true} only after processing |

Update both the inline schemas in that router and backend/src/validators/billing.validators.js, preferably using one shared set. Update backend/tests/billing.routes.test.js and backend/tests/billing.validators.test.js for both GETs, verified principals, direct projections and rejection of supplied IDs, amounts and redirects. Existing tests use service doubles. Use the verified M1 adapter composition below. If using M2 start instead, explicitly supply the same dependencies. The paths do not automatically share a billing lifecycle.

Errors use {success:false,error:{code,message}} with generic text. M2 codes are BILLING_INVALID_INPUT and BILLING_INVALID_SIGNATURE (400), BILLING_FORBIDDEN (403), BILLING_NOT_FOUND (404 for missing required mappings), BILLING_CONFLICT and BILLING_RECONCILE (409), BILLING_CONFIGURATION_ERROR (500), BILLING_PROVIDER_ERROR (502) and BILLING_UNAVAILABLE (503). Missing authentication stays 401 at M1. Handle absent factories as 503. Never log webhook bodies, signatures, keys, customer data or portal links.

### Webhooks

In backend/src/app.js replace the unbounded prefix stream collector with a size-limited, exact-path raw parser before JSON. Preserve [unmodified Stripe request bytes](https://docs.stripe.com/webhooks/signature). The current backend/src/routes/billing.routes.js awaits both operations below. The later 10 KB JSON parser cannot limit the preceding raw collection. Make the endpoint reachable independently of browser tenant headers. Host is never evidence of customer ownership.

```js
const { stripeService } = container;
const event = await stripeService.constructEvent(req.rawBody, req.headers['stripe-signature']);
await stripeService.processWebhookEvent(event);
res.status(200).json({ received: true });
```

Check both methods exist before invoking either. Forward errors to the HTTP error handler. The M1 loopback check verifies that a busy claim returns 503 and a valid duplicate returns 200. The alternative handleWebhook(rawBody, signature) wraps the same two steps. Invoke one path per request.

Verification uses the startup secret, a Buffer and the official SDK. It checks event identity, type, mode, timestamp and subscription references, rejects Connect and delegated contexts and performs no persistence. For customer.subscription.created, updated, deleted, paused and resumed the frozen result is {id,type,customer,subscription,livemode,providerCreatedAt}. The timestamp is Stripe creation time in Unix seconds or null. Other signed events return {id,type,ignored:true} plus providerCreatedAt if supplied. Only the original object issued by that runtime is accepted, so process it in the same instance without copying or serializing it. Processing resolves to {duplicate:false}, {duplicate:true} or {ignored:true}. Only these outcomes permit acknowledgement.

### Completion hook

M1 should add a trusted completion hook in backend/src/app.js or billable handlers. Only opt approved authenticated business routes in. Supply container.recordApiUsage(req.tenant.id, req.auth, completion) after the final outcome. The completion object has exactly kind 'billable-api', a stable server requestId, completedAt in Unix milliseconds, integer status, method and canonical full route template path. Persist the original completion for redelivery if the call fails. A fire-and-forget finish listener alone can lose usage. Arrange a durable upstream outbox with M4 before enabling billing. No public recording endpoint.

The metric api_requests counts explicitly approved business completions only. Keep it separate from general traffic telemetry. Each eligible GET, POST, PUT, PATCH or DELETE with 2xx status counts one api_requests unit. Exclude health, readiness, static files, internal jobs, authentication, billing and webhooks. Never pass raw URLs or query strings. Ineligible requests return {recorded:false}. Success returns {recorded:true,duplicate:boolean}. Unknown periods and inactive or unmetered bindings fail explicitly. Active and trialing metered periods are eligible. Use a server-generated ID of 1–160 alphanumeric, hyphen or underscore characters.

## Nitesh · M3 dashboard

frontend/src/features/billing/services/billing.service.js already requests the two GETs. frontend/src/services/apiClient.js unwraps the success envelope. After M1 contract verification, set both operations in frontend/src/services/endpoints.js to live, authenticated and sensitive, with mock fallback disabled. Keep frontend/tests/billingGating.test.jsx coverage of authorization failures and add real response contracts.

```ts
type Subscription = {
  planName: string
  status: 'active' | 'trialing' | 'incomplete' | 'incomplete_expired' | 'past_due' | 'unpaid' | 'paused' | 'canceled'
  interval: 'day' | 'week' | 'month' | 'year'
  intervalCount: number
  currency: string
  priceCents: number | null
  metered: boolean
  cancelAtPeriodEnd: boolean
  renewsOn: string | null
  periodStart: string
  periodEnd: string
  paymentMethod: null
}
type Usage = {
  metric: 'api_requests'
  periodStart: string
  periodEnd: string
  usedRequests: number
  daily: Array<{date: string, requests: number}>
  endpoints: Array<{method: string, path: string, requests: number}>
  syncStatus: 'pending' | 'syncing' | 'retrying' | 'failed' | 'synced'
  lastSyncedAt: string | null
}
type Invoice = {
  id: string
  status: 'draft' | 'open' | 'paid' | 'uncollectible' | 'void'
  created: string
  amountDue: number
  amountPaid: number
  currency: string
}
type InvoicePage = { invoices: Invoice[], hasMore: boolean }
```

Timestamps are ISO UTC. Daily dates use YYYY-MM-DD ascending with empty days omitted. Endpoints sort by descending requests. An empty period has zero and empty arrays. Quotas, seats, tiers, cancellation timestamps, document links and invoice periods are absent. Never estimate overage or infer unlimited service. Preserve explicit nulls.

M3 at b34803e preserves the subscription fields, all five sync statuses, signed invoice amounts and hasMore. Use normalizeInvoicePageEnvelope for pagination. Keep priceCents nullable and display per-unit metered prices separately. The service sends no retry count or retry deadline. Presentation metadata may supplement these records.

- In frontend/src/features/billing/metrics.js cleanUsage preserve explicit null lastSyncedAt. Use null for a server null, preserve valid ISO values and reserve undefined for missing or invalid data. Never use the fetch time.
- In normalizeEndpoints retain the complete canonical path. M2 and M4 allow the /api/v1/ prefix plus up to 200 characters. Truncate visual labels only. Current slicing at 160 can collapse distinct routes.
- In frontend/src/features/billing/services/billing.service.js omit invoice status, limit and skip. Keep browser usage recording disabled. Align display validation to the currency table above.

## M1 composition with Rojin's M4 persistence v2.2

The public database/src/index.js factories introduced at e944d00 remain compatible at 141c277. M1 backend/src/integration/tenant-registry.adapter.js at 84819e1 implements this composition. In M1's application composition, wrap the existing registry before constructing the tenant provider and caching indexes. Keep auth and RBAC registered. Use one trusted mode throughout. Initialize master indexes before accepting webhooks. The following shows the order using the existing M1 master connection, provider dependencies and lifecycle.

```js
const modelRegistry = database.createBillingTenantModelRegistry({ existingRegistry });
const provider = database.createTenantDatabaseProvider({ connectionManager, modelRegistry });
const persistence = database.createBillingPersistence({
  masterConnection, livemode: config.billing.live, webhookPolicy, maxClockSkewMs,
});
await persistence.initializeIndexes();
const store = database.createBillingStore({
  masterConnection, master: { ...master, billingPersistence: persistence }, provider,
});
const billingDependencies = {
  store, webhookIdempotencyRepository: persistence.webhookIdempotencyRepository,
};
```

Supply both through the existing billingDependencies argument of backend/src/tenant-integration.js or the equivalent createBilling composition. A test Stripe client remains optional. M2 does not initialize the provider or inspect models. Missing store, permission evaluator or any of the six required lease operations fails enabled startup. M1 owns asynchronous initialization, readiness, index caching and closing shared pools after draining M2. No new role grants are required. Keep initialization outside the synchronous container builder.

Rojin requires explicit maxClockSkewMs (1–30000), leaseDurationMs (1000–3600000), maxAttempts (1–100), baseRetryDelayMs and maxRetryDelayMs (1–86400000, ordered). The four webhook settings form webhookPolicy. The M4 integration test uses 60000, 5, 1000 and 10000 respectively. M1 currently uses these values and 30000 ms maximum clock skew. Confirm them before rollout. M1 propagates configuration, index and construction errors. Its server logs scheduler start errors while still returning ready. Make that degraded state visible before activation.

### Master lease protocol

1. M2 calls claim({event,leaseOwner}) with a process UUID and exactly {eventId,type,customerId,subscriptionId,livemode,providerCreatedAt}. M4 checks its fingerprint before granting ownership. A completed claim returns duplicate immediately. Busy and retry_not_due yield BILLING_UNAVAILABLE (503). Terminal failure or a fingerprint conflict yields BILLING_RECONCILE (409). No unsuccessful claim starts tenant work.
2. For claimed, take {owner,token,expiresAt,fence} from the lease. Each master call uses {eventId,leaseOwner:owner,leaseToken:token,fence}. M2 calls tenantForCustomer({customerId}), verifies registry status, then bindTenant with the lease arguments plus tenantId and customerId. M4 independently checks ownership. Resolve the active tenant again through forTenant and reject a mismatched repository.
3. M2 renews non-overlapping leases every 400 ms during processing to accommodate even the minimum policy. M4 uses database time. assertLease gates tenant publication and master completion. The tenant repository performs its own lease, mode, customer, subscription and fence checks. No local expiry calculation authorizes writes.
4. Check received({tenantId,eventId}) before fetching current Stripe state. On a miss, verify the stored customer and subscription, refresh from Stripe and commit({tenantId,expectedRevision,subscription,eventId,webhookClaim:{owner,token,fence}}). Ordinary customer and subscription creation forward operation and reservationId instead. M4 publishes the tenant receipt through its account journal.
5. Require received({tenantId,eventId}) === true after either path. Stop renewal, reassert ownership, then complete with the master lease arguments. A receipt already published before a crash avoids another Stripe refresh and tenant update on reacquisition. A lost completion response cannot reopen a completed claim.

On a known lost lease, stop without marking failure. Otherwise reassert ownership before markFailed with the same arguments plus retryable and errorCode. Missing mapping or unpublished account bindings use WEBHOOK_MAPPING_PENDING. Missing receipt, revision contention and recognized storage availability failures use WEBHOOK_STORAGE_UNAVAILABLE. Rate limits use WEBHOOK_RATE_LIMIT. Network and temporary provider failures use WEBHOOK_TEMPORARY_FAILURE. These are retryable under M4's bounded exponential policy. Ownership conflicts, malformed records, invalid configuration and unexpected errors use WEBHOOK_RECONCILE for review. A failed attempt returns 503 and dead state returns 409. Invalid signatures and malformed events fail before acquisition. If failure recording or ownership confirmation is unavailable, return 503 and rely on redelivery and lease recovery.

M4 also provides findRecoverable({limit}) and findByEventId({eventId}) for operational inspection. M2 relies on signed redelivery and does not accept reconstructed objects as verified events. Monitor unresolved claims and arrange redelivery or manual review. No distributed transaction spans master and tenant databases. Fences reject stale writes at the documented checks, with a residual cross-database race. Journal reconciliation remains essential.

### Existing service-facing operations

The store exposes forTenant, tenantForCustomer and dueTenants({now,limit}). Bound repositories expose account, reserve, commit, received, periodAt, record, usage, claim, complete and reject. Every tenant call includes tenantId. The store checks current tenant status and database assignment. Account revisions guard concurrent saves. reserve({tenantId,kind,fingerprint,expectedRevision,now}) keeps a durable operation ID and startedAt for each unresolved generation.

periodAt({tenantId,at}) resolves a historical subscription at Unix seconds. A span contains subscriptionId, itemId, meterId, start and end in a half-open period. record stores that span with id, metric, quantity, at, method and path. usage returns events, syncStatus and persisted lastSyncedAt in milliseconds for the requested span and metric. M2 validates scope, uniqueness, safe totals and UTC grouping. M4 discovers work with cyclic bounded tenant scans. The usage_pending_order index covers tenantId, metric, batchId, at and id for oldest-first pending discovery. Restart fairness and large-period aggregation still need load testing.

Usage claim({tenantId,metric,token,now,leaseUntil,limit}) returns null or an immutable batch with a fenced token, attempt, firstAttemptAt and source rows. complete({tenantId,id,token,identifier,syncedAt}) and reject({tenantId,id,token,status,reason,failedAt,nextRetryAt}) require an owned lease. All worker times are milliseconds except Stripe event timestamps and period boundaries. M2 compares the live meter definition with the historical and current bindings before sending.

M4 should rerun combined persistence tests with the explicit master injection and replace the previous expected missing-lease rejection in compatibility coverage with successful receipt publication, takeover and recovery cases. No replacement repository is requested. Invoice reads use Stripe directly. M4 invoice and payment schemas alone do not provide ingestion.

## Worker operation and recovery

The runtime starts an unreferenced interval after container construction. Shutdown stops new operations and waits for worker and tracked tasks before connection closure. For a controlled cycle use createBilling({config,store,resolveTenant,permissionService,webhookIdempotencyRepository,stripe}) from backend/src/modules/billing, await runtime.runOnce() and await runtime.stop(). The client is optional. A cycle coalesces local overlap, visits up to 100 due tenants and processes one batch per tenant. It returns counts for synced, idle, retrying, failed and unavailable. Monitor backlog and tune frequency to load. Default throughput per tenant is at most 500 events per minute.

The worker verifies history, source scope, timestamps, safe totals, current customer metadata, subscription, item, Price and meter before submission. It sends the sum as a string under the meter's configured value key with the Stripe customer key, event name and latest source timestamp. Local daily totals retain original timestamps. A synced receipt means Stripe accepted the event. [Meter processing is asynchronous](https://docs.stripe.com/billing/subscriptions/usage-based/recording-usage-api). Check invoice finalization and late usage separately.

Delivery uses bounded retries with duplicate suppression. A two-minute lease and unique token fence local writes. SHA-256 of the usage namespace, tenant and batch ID supplies both the Stripe identifier and idempotency key. Timeout or missing acknowledgement reuses the exact batch. If completion storage fails, recover after lease expiry. Stripe documents a [rolling identifier window of at least 24 hours and a 35-day timestamp limit](https://docs.stripe.com/api/billing/meter-event/create). [Idempotency keys may be removed after 24 hours](https://docs.stripe.com/api/idempotent_requests). Stop automatic sends after 23 hours from first claim, reject future timestamps and quarantine stale usage. Customer and subscription creation also stop after 23 hours from reservation.

Retry rate_limit, network and temporary failures with exponential delay starting at one second plus up to 100% jitter, at most eight attempts. The scheduler or authorized reportUsage picks up due retries. Configuration errors, rejected data, inconsistent receipts, changed bindings and exhausted retries require operator review. Inspect the immutable batch and Stripe records before resolving a failed or uncertain operation. Never mint a new key to replay an uncertain charge. No exactly-once guarantee is made. Durable delivery depends on successful initial recording, M4 journal and lease recovery and Stripe reconciliation.
