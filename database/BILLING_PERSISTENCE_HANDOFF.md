# TenantOS - Member 4 Billing Persistence Handoff

Date: 2026-12-30
Owner: Rojin
Branch: Rojin
Contract: Approved Billing Persistence Contract v2.2

## Implementation

Master-scoped persistence:
- BillingCustomer
- WebhookIdempotency
- Trusted customer-to-tenant mapping
- Atomic webhook claiming and lease recovery
- Retry limits and stale-worker fencing

Tenant-scoped persistence:
- BillingAccountState
- Subscription
- SubscriptionPeriod
- UsageRecord
- UsageBatch
- WebhookEvent
- Invoice
- Payment

The billing model registry composes with existing
authentication and RBAC model registries.

Existing authentication and RBAC models remain intact.

## Service-facing persistence contract

Master store operations:
- forTenant
- dueTenants
- tenantForCustomer

Tenant store operations:
- account
- reserve
- commit
- received
- periodAt
- record
- usage
- claim
- complete
- reject

Total: thirteen service-facing operations.

## Public database integration exports

- createBillingStore
- createBillingPersistence
- createBillingTenantModelRegistry
- createTenantBillingModelRegistry
- createCompositeTenantModelRegistry
- billingModelDefinitions

## Verified database capabilities

- Unique customer ownership
- Duplicate webhook prevention
- Concurrent webhook claiming
- Expired lease recovery
- Stale-worker rejection
- Account revision protection
- Durable account reservations
- Account journal recovery
- Historical subscription binding
- Duplicate usage prevention
- Tenant-isolated usage aggregation
- Immutable usage synchronization batches
- Batch recovery and retry limits
- Meter configuration consistency
- Tenant database-binding validation
- Persistence across store recreation

## Test evidence

Complete canonical database regression:
- 716 tests passed
- 0 failed
- 0 skipped

Actual Siddharth billing service compatibility:
- 12 tests passed
- 0 failed
- 0 skipped

Total: 728 passing test executions across two runs.

Siddharth source baseline:
cc4a30f9b28af51d2af73fc4f6f54a497b0a875f

Compatibility testing used actual published M2 service
code, real MongoDB persistence, Stripe SDK 23.4.0,
and a simulated Stripe client.

No real Stripe payments or live Stripe transactions
were performed.

## Member 1 integration requirements

- Compose the billing registry before tenant model
  initialization and index caching.
- Construct and initialize master billing persistence.
- Supply the configured billing persistence provider
  through the master application container.
- Inject the canonical billing store.
- Capture verified API completion events.
- Coordinate webhook acknowledgement and recovery.
- Preserve verified tenant and principal boundaries.

## Member 2 integration requirements

- Preserve the thirteen existing store operations.
- Separate webhook construction from processing.
- Acquire trusted master webhook claims.
- Supply trusted owner, token and fence context
  when committing webhook-driven tenant account changes.
- Verify published tenant receipts before completing
  master webhook claims.
- Verify frozen meter configuration before Stripe sends.
- Preserve synchronization identifiers during retries.

The published M2 webhook implementation intentionally
fails closed without the required trusted lease context.
This expected rejection passed its compatibility test.

## Remaining limitations

- Combined Express, service and frontend verification
  remains pending.
- Real Stripe test-mode verification remains pending.
- Invoice and Payment schemas exist, but local invoice
  and payment ingestion and history repositories are
  not implemented.
- Detailed query-performance benchmarking remains pending.
- Usage discovery fairness across repeated process
  restarts is not durably guaranteed.
- Permanent journal conflicts may require operator
  reconciliation.
- Billing records have no automatic TTL deletion.
- Cross-database reconciliation is not an atomic
  distributed transaction.
- Strict instantaneous cross-database fencing and
  exactly-once external execution are not guaranteed.
- Billing should remain disabled in production until
  combined integration and configuration are verified.

## Integration status

Member 4 database implementation is ready for
combined integration review.

Final application integration approval remains
the responsibility of the team lead.
