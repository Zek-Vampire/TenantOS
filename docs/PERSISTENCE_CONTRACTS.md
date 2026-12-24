# Persistence contracts and Rojin handoff

The five established cases are the five files under `database/tests/integration/` at Rojin 677f857. The repository does not define another numbered backlog of five. Status below describes each case and its current acceptance requirements. The new missing capabilities are tracked separately. All 399 database unit tests passed. All five published live cases passed on disposable MongoDB 8.0. [Independent checks](INTEGRATION_TEST_LEDGER.md) expose additional gaps.

Paths below are relative to `database/src/`. A model and repository pair means `models/<name>.model.js` and `repositories/<name>.repository.js`.

| Published live case | Status | Implementation, unit coverage and live evidence |
|---|---|---|
| mongodb.integration.test.js | IMPLEMENTED for tested isolation and lifecycle | Tenant and tenant-branding pairs, database/master-connection.js, master-database-provider.js, tenant-connection-manager.js and tenant-database-provider.js. findBySlug, findById, findByTenantId, getTenantModels, closeAll and closeMasterDatabase. Unique slug, partial unique provisioningOperationId and _internal.database, unique branding tenantId. Unit manager reuse and failure tests plus live master reads and isolated tenant connections. Failure injection used doubles. |
| hybrid-auth.integration.test.js | IMPLEMENTED for single-session auth | Identity, membership and session pairs. Identity findByEmail/findById, membership findByUserId, session create/findById/findByRefreshTokenHash/rotate/revoke. Unique email and partial unique registrationOperationId, per-tenant unique membership userId, unique sessionId and refreshTokenHash. Unit repository tests and live conditional rotation, expiry, revocation and foreign scope checks. Bulk and global reset are separate gaps. |
| provisioning-operation-lease.integration.test.js | PARTIALLY IMPLEMENTED | Provisioning-operation pair. createOrGet, acquireLease, renewLease, releaseLease, findRecoverable, saveResourceIds and markCompleted. Unit and live lease contention, stale worker fencing, expiry and recovery pass. Explicit model initialization fails as detailed below. |
| registration-saga.integration.test.js | PARTIALLY IMPLEMENTED | database/registration.js, provisioning-operation, tenant, identity and membership pairs. registerNewTenant, registerExistingTenant, recoverPendingRegistrations, createForRegistration, assignDatabaseForProvisioning, createForProvisioning, activateForProvisioning. Saga unit and live idempotency, partial failure and reconciliation pass. Worker restart passed. Shares the conflicting operation indexes and lacks terminal retention. |
| session-retention.integration.test.js | PARTIALLY IMPLEMENTED | Session pair and database/tenant-database-provider.js migrateSessionRetention. Ordinary expiresAt index and session_retention_ttl on retentionUntil ascending with expireAfterSeconds 0. Unit calculations, live missing-value migration and index tests pass. Additional real TTL test passed. Migration leaves existing incorrect deadlines untouched. |

## Required deadlines

Use valid UTC BSON dates and elapsed 24-hour days. Reject missing, invalid, overflowing or incompatible timestamps. Each applicable collection needs a single-field ascending retentionUntil TTL index with expireAfterSeconds 0. Validate index keys and options on the server. TTL deletion is asynchronous. Always enforce credential state on reads and in the conditional write.

| Record | Clock and protection | Status |
|---|---|---|
| Session | revokedAt + 30 days whenever revoked, otherwise expiresAt + 30 days. Rotation changes only the digest. Preserve the first revocation. | PARTIALLY IMPLEMENTED as above |
| Recovery | consumedAt or invalidatedAt + 90 days, otherwise expiresAt + 90 days. A pending credential remains available through expiry. | PENDING in MongoDB |
| Security/audit | createdAt + 90 days. Store minimal event metadata only, never passwords, tokens or credential payloads. | PENDING |
| Provisioning | completedAt or explicitly terminal failedAt + 90 days. No deadline for pending, leased or recoverable failures. A step completion is insufficient. | PENDING |

The backend retention helpers validate expected deadlines. They create no indexes. Rojin must add the absent models, methods and migrations. For every migration inventory current indexes and incorrect early dates before enabling cleanup, protect active rows during repair, backfill from authoritative timestamps without resetting them, quarantine ambiguous rows, and repeat the migration to prove idempotence. Test every state, competing transitions, preservation of active rows and eventual removal of due rows on a disposable instance. Never recalculate from migration time.

## Live index blocker

Explicit ProvisioningOperation.init() returned MongoDB code 85 IndexOptionsConflict for operationId_1. The schema defines both field-level unique flags and separately named unique indexes for operationId and idempotencyKey. Observed indexes were _id_, operationId_1, idempotencyKey_1, provisioning_status_updated_at and provisioning_lease_recovery. The latter two cover status with updatedAt or leaseExpiresAt. Zero provisioning TTL indexes. Reconcile duplicate declarations and existing names without losing uniqueness. Prove clean initialization and upgrades with listIndexes, duplicate concurrent requests and stale lease writes.

## Missing operations

- Session repository revokeAllForUser({ tenantId, userId }) must reject foreign scope, use a trusted tenant model and serialize the cutoff with concurrent creation and rotation. Select this user's unrevoked sessions with expiresAt greater than one database cutoff. Set the same revokedAt and 30-day deadline atomically. Preserve expired and already revoked rows. Return exactly { tenantId, userId, revokedCount } after acknowledged commit. A count alone cannot establish atomicity. Prove both race orderings, concurrent calls, rollback on partial failure, a fresh login after cutoff and sibling isolation. PENDING.
- Global recovery and verification persistence are PENDING. See [recovery](AUTH_RECOVERY_INTEGRATION.md). Require real one-winner consumption and cross-tenant invalidation evidence.
- Tenant updateFrontendOrigin currently filters only by ID. Include active status and verified binding in the write predicate. Test suspension between lookup and write. PENDING.
