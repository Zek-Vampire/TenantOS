# Week 4 billing service contract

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

## Godson · M1 HTTP

In backend/src/routes/billing.routes.js keep registry resolution, authentication, verified tenant equality, billing permissions, origin checks and rate limits. Current handlers pass tenantId plus various request fields without a principal. Those calls fail closed. Build the following exclusively from verified middleware state for every user operation.

```js
const service = container.billingService(req.tenant.id);
const { userId, tenantId, role } = req.auth;
const input = { principal: { userId, tenantId, role } };
const data = await service.getUsage(input);
res.json({ success: true, data });
```

Use exactly that input and direct data envelope for every method. Paths below are relative to /api/v1/billing. Reject extra fields. Use empty write bodies and no query options. Require billing.read or billing.update independently.

| HTTP | Permission | Method | Data and change from current M1 |
|---|---|---|---|
| POST /subscribe | update | subscribe | 201 Subscription. Drop email, name, price and redirects. Remove checkout and provider ID wrapper. Returns existing non-ended subscription on replay. |
| GET /subscription | read | getSubscription | Add missing route. 200 Subscription or null |
| POST /cancel | update | cancelSubscription | 200 Subscription directly. Allowed for active, trialing or past_due |
| POST /usage | update | reportUsage | 200 {status} for one due batch, idle, synced, retrying or failed. Remove metric, quantity, period and key fields. |
| GET /usage | read | getUsage | Add missing route. 200 Usage |
| GET /invoices | read | listInvoices | 200 InvoicePage. Remove status, limit and skip until pagination is agreed. Preserve hasMore. |
| POST /portal | update | openPortal | 200 {url} for an HTTPS hosted session. Remove returnUrl and prevent caching. |

Update both the inline schemas in that router and backend/src/validators/billing.validators.js, preferably using one shared set. Update backend/tests/billing.routes.test.js and backend/tests/billing.validators.test.js for both GETs, verified principals, direct projections and rejection of supplied IDs, amounts and redirects. Existing tests use service doubles. In backend/src/server.js retain the lifecycle hooks from M2 start. The standalone backend/src/integration/tenant-registry.adapter.js path also needs equivalent composition if used.

Errors use {success:false,error:{code,message}} with generic text. M2 codes are BILLING_INVALID_INPUT and BILLING_INVALID_SIGNATURE (400), BILLING_FORBIDDEN (403), BILLING_NOT_FOUND (404 for missing required mappings), BILLING_CONFLICT and BILLING_RECONCILE (409), BILLING_CONFIGURATION_ERROR (500), BILLING_PROVIDER_ERROR (502) and BILLING_UNAVAILABLE (503). Missing authentication stays 401 at M1. Handle absent factories as 503. Never log webhook bodies, signatures, keys, customer data or portal links.

### Webhooks

POST /api/v1/billing/webhook already awaits stripeService.constructEvent(rawBuffer, signature, secret). M2 ignores the supplied secret, verifies with startup configuration, processes before returning and yields {id,type,duplicate} or {id,type,ignored:true}. The alternative handleWebhook(rawBuffer, signature) returns just {duplicate} or {ignored:true}. Call one only. Acknowledge with {received:true} after resolution. Preserve failures for redelivery. In backend/src/app.js replace the unbounded prefix stream collector with size-limited exact-path raw parsing before JSON. Preserve [unmodified Stripe request bytes](https://docs.stripe.com/webhooks/signature). Use a reachable endpoint accepted by the current tenant middleware or mount the signed endpoint separately. The mapping comes from the signed customer and verified registry, never the Host alone.

Handle customer.subscription.created, updated, deleted, paused and resumed by re-reading current Stripe state and committing a unique receipt atomically. This avoids applying stale snapshots. Unknown customers, events arriving before local subscription commit and superseded subscription IDs require redelivery or review. Other signed events, including invoice and checkout notifications, are acknowledged without changes. Invoice history is retrieved directly. Connect events are unsupported.

### Completion hook

M1 should add a trusted completion hook in backend/src/app.js or billable handlers. Only opt approved authenticated business routes in. Supply container.recordApiUsage(req.tenant.id, req.auth, completion) after the final outcome. The completion object has exactly kind 'billable-api', a stable server requestId, completedAt in Unix milliseconds, integer status, method and canonical full route template path. Persist the original completion for redelivery if the call fails. A fire-and-forget finish listener alone can lose usage. Arrange a durable upstream outbox with M4 before enabling billing. No public recording endpoint.

Each eligible GET, POST, PUT, PATCH or DELETE with 2xx status counts one api_requests unit. Exclude health, readiness, static files, internal jobs, authentication, billing and webhooks. Never pass raw URLs or query strings. Ineligible requests return {recorded:false}. Success returns {recorded:true,duplicate:boolean}. Unknown periods and inactive or unmetered bindings fail explicitly. Active and trialing metered periods are eligible. Use a server-generated ID of 1–160 alphanumeric, hyphen or underscore characters.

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
type InvoicePage = {
  invoices: Array<{id: string, status: 'draft' | 'open' | 'paid' | 'uncollectible' | 'void',
    created: string, amountDue: number, amountPaid: number, currency: string}>
  hasMore: boolean
}
```

Timestamps are ISO UTC. Daily dates are YYYY-MM-DD, ascending, omitting empty days. Endpoints sort by descending requests. Empty usage has zero and empty arrays. Invoice history returns up to 50. Currency is uppercase and amounts are integer minor units. In frontend/src/features/billing/pages/BillingPage.jsx distinguish metered unit price from recurring total, handle nullable amounts and intervalCount, and hide unavailable tier, payment and seat details. No quotas or included seats are assumed. In frontend/src/features/billing/components/UsageMetrics.jsx show pending, retrying and failed explicitly alongside syncing and synced. Retain the quota-unavailable state. Avoid interpreting missing periods as zero usage.

## Rojin · M4 persistence proposal

database/src/index.js exposes RBAC factories but no billing store. Add a synchronous createBillingStore({masterConnection,master,provider}) export backed by a proposed database/src/repositories/billing-store.js and database/src/models/billing.model.js. Register definitions with the existing tenant model registry. Use the master registry for unique customer ownership and due-tenant discovery. Resolve the active record through master.tenantRepository.findById({tenantId}) before provider.getTenantModels(record). Reject a stale assignment. Scope all operations and indexes by tenant, with separate Stripe account and mode namespaces. No HTTP access to repositories.

All methods may resolve asynchronously. Return plain objects. Missing data differs from storage failure, which must throw. Store times are Unix milliseconds except start, end and at in seconds. Periods are half-open [start,end). The root methods are as follows.

- forTenant({tenantId}) returns a repository with matching tenantId and every method below.
- tenantForCustomer({customerId}) returns one tenant ID or null. Enforce a unique partial customer index across the deployment. Never infer ownership from webhook metadata.
- dueTenants({now,limit}) returns a fair, bounded list of tenant IDs with unsent usage, due retries or expired claims. Index due time and tenant. Ensure a crash cannot orphan work if the master directory and tenant databases use different connections. Use durable outbox recovery or a periodic rescan.

### Accounts and receipts

- account({tenantId}) returns {tenantId,revision,customerId,subscription}. Start with revision 0 and null bindings. Unique tenant and unique non-null subscription ID. Internal subscription fields are id, itemId, priceId, planName, interval, intervalCount, currency, priceCents, status, cancelAtPeriodEnd, start, end and meter. Meter is null or {id,eventName,customerKey,valueKey}.
- reserve({tenantId,kind,fingerprint,expectedRevision,now}) atomically checks the revision and returns {tenantId,id,startedAt,fingerprint}. Only one open reservation per tenant and kind (customer or subscribe). Return the original immutable reservation on concurrent calls, even across unrelated subscription refreshes. Never silently rotate an unresolved reservation. Reject mismatched parameters. Give each new completed generation a fresh ID. Reservation alone leaves revision unchanged.
- commit({tenantId,expectedRevision,customerId?,subscription?,operation?,eventId?}) checks revision, applies supplied fields, increments revision, updates period history and closes the matching reservation for operation when supplied. Keep customer mapping immutable. Return {tenantId,applied:boolean}. With eventId, check unique receipt before revision and atomically save it with state. Return {tenantId,duplicate:true} for a replay. Ensure master and tenant writes are recoverable together before exposing a new binding.
- received({tenantId,eventId}) returns boolean. This fast path supplements the atomic commit. Preserve receipts across provider redeliveries.
- periodAt({tenantId,at}) returns {tenantId,subscription} for the effective historical binding or null. Retain effective status changes, meter and item across renewals. Index tenant, start and end. Reject ambiguous overlaps.

### Usage, batches and attempts

Define span as {subscriptionId,itemId,meterId,start,end}. Spread span fields directly into calls and records.

- record({tenantId,...span,id,metric,quantity,at,method,path}) writes an immutable durable event and returns {tenantId,id,duplicate}. Unique (tenantId,id). Identical replays return duplicate true. Reject conflicting reuse and avoid re-enqueuing an existing event. Index (tenantId,metric,start,end,at) and unassigned events by binding.
- usage({tenantId,metric,...span}) returns {tenantId,events,syncStatus,lastSyncedAt}. Supply one consistent period snapshot of all source events including reported rows, no double counting. lastSyncedAt is nullable. Prefer failed, retrying, syncing, pending then synced when combining states. M2 currently aggregates the full period in memory. Validate volume before rollout and introduce a paged or pre-aggregated contract for high traffic.
- claim({tenantId,metric,token,now,leaseUntil,limit}) returns null when idle. Otherwise atomically fence an eligible batch, increment attempt and return {tenantId,metric,id,customerId,...span,events,token,leaseUntil,firstAttemptAt,attempt}. First attempt is 1. Freeze customer, span, source IDs, event snapshots, batch ID and firstAttemptAt on first claim. Use one binding per batch. Assign each source once with unique (tenantId,eventId) membership and unique (tenantId,batchId). Atomically reserve at most 500 unassigned events or reclaim the exact expired leased or due retrying batch. Never add late events to a retry. Index tenant, status, nextRetryAt and leaseUntil. Keep source links after success.
- complete({tenantId,id,token,identifier,syncedAt}) commits synced state and source links together. Unique partial identifier index. reject({tenantId,id,token,status,reason,failedAt,nextRetryAt}) persists retrying or failed with category and nullable retry time. Both require matching unexpired leased state and token, return true only for an applied write, and retain attempt history. Never delete a batch on lease expiry. Use synchronized clocks and authoritative lease comparisons.

Add database/tests/billing-store.test.js covering unique concurrent reservations, stale revisions, scoped reads, transactional rollback, duplicate receipts, concurrent record and claim, abandoned leases, stale completion tokens, due fairness and process restarts against an actual replica set.

## Worker operation and recovery

The runtime starts an unreferenced interval after container construction. Shutdown stops new operations and waits for worker and tracked tasks before connection closure. For a controlled cycle use createBilling({config,store,resolveTenant,permissionService,stripe}) from backend/src/modules/billing, await runtime.runOnce() and await runtime.stop(). The client is optional. A cycle coalesces local overlap, visits up to 100 due tenants and processes one batch per tenant. It returns counts for synced, idle, retrying, failed and unavailable. Monitor backlog and tune frequency to load. Default throughput per tenant is at most 500 events per minute.

The worker verifies history, source scope, timestamps, safe totals, current customer metadata, subscription, item, Price and meter before submission. It sends the sum as a string under the meter's configured value key with the Stripe customer key, event name and latest source timestamp. Local daily totals retain original timestamps. A synced receipt means Stripe accepted the event. [Meter processing is asynchronous](https://docs.stripe.com/billing/subscriptions/usage-based/recording-usage-api). Check invoice finalization and late usage separately.

Delivery uses bounded retries with duplicate suppression. A two-minute lease and unique token fence local writes. SHA-256 of the usage namespace, tenant and batch ID supplies both the Stripe identifier and idempotency key. Timeout or missing acknowledgement reuses the exact batch. If completion storage fails, recover after lease expiry. Stripe documents a [rolling identifier window of at least 24 hours and a 35-day timestamp limit](https://docs.stripe.com/api/billing/meter-event/create). [Idempotency keys may be removed after 24 hours](https://docs.stripe.com/api/idempotent_requests). Stop automatic sends after 23 hours from first claim, reject future timestamps and quarantine stale usage. Customer and subscription creation also stop after 23 hours from reservation.

Retry rate_limit, network and temporary failures with exponential delay starting at one second plus up to 100% jitter, at most eight attempts. The scheduler or authorized reportUsage picks up due retries. Configuration errors, rejected data, inconsistent receipts, changed bindings and exhausted retries require operator review. Inspect the immutable batch and Stripe records before resolving a failed or uncertain operation. Never mint a new key to replay an uncertain charge. No exactly-once guarantee is made. Durable delivery depends on successful initial recording, M4 atomicity and Stripe reconciliation.
