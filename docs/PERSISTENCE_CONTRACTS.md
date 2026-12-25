# Persistence contracts and Rojin handoff

The five established cases are the five files under `database/tests/integration/` at Rojin 677f857. The repository does not define another numbered backlog of five. Status below describes each case and its current acceptance requirements. The new missing capabilities are tracked separately. All 399 database unit tests passed. All five published live cases passed on disposable MongoDB 8.0. [Independent checks](INTEGRATION_TEST_LEDGER.md) expose additional gaps.

Paths below are relative to `database/src/`. A model and repository pair means `models/<name>.model.js` and `repositories/<name>.repository.js`.

| Published live case | Status | Implementation, unit coverage and live evidence |
|---|---|---|
| mongodb.integration.test.js | IMPLEMENTED for tested isolation and lifecycle | Tenant and tenant-branding pairs, database/master-connection.js, master-database-provider.js, tenant-connection-manager.js and tenant-database-provider.js. findBySlug, findById, findByTenantId, getTenantModels, closeAll and closeMasterDatabase. Unique slug, partial unique provisioningOperationId and _internal.database, unique branding tenantId. Unit manager reuse and failure tests plus live master reads and isolated tenant connections. Failure injection used doubles. |
| hybrid-auth.integration.test.js | IMPLEMENTED for single-session auth | Identity, membership and session pairs. Identity findByEmail/findById, membership findByUserId, session create/findById/findByRefreshTokenHash/rotate/revoke. Unique email and partial unique registrationOperationId, per-tenant unique membership userId, unique sessionId and refreshTokenHash. Unit repository tests and live conditional rotation, expiry, revocation and foreign scope checks. session-security.integration.test.js covers bulk revocation. Global reset is still missing. |
| provisioning-operation-lease.integration.test.js | PARTIALLY IMPLEMENTED | Provisioning-operation pair. createOrGet, acquireLease, renewLease, releaseLease, findRecoverable, saveResourceIds and markCompleted. Unit and live lease contention, stale worker fencing, expiry and recovery pass. Clean initialization passes. Legacy index upgrade fails below. |
| registration-saga.integration.test.js | PARTIALLY IMPLEMENTED | database/registration.js, provisioning-operation, tenant, identity and membership pairs. registerNewTenant, registerExistingTenant, recoverPendingRegistrations, createForRegistration, assignDatabaseForProvisioning, createForProvisioning, activateForProvisioning. Saga unit and live idempotency, partial failure and reconciliation pass. Worker restart passed. Terminal synchronization and operation cleanup pass on a fresh store. Legacy upgrade remains blocked. |
| session-retention.integration.test.js | PARTIALLY IMPLEMENTED | Session pair and database/tenant-database-provider.js migrateSessionRetention. Ordinary expiresAt index and session_retention_ttl on retentionUntil ascending with expireAfterSeconds 0. Unit calculations, live missing-value migration and index tests pass. Additional real TTL test passed. Short deadlines are repaired. Existing live TTL rollout remains an operational risk. |

## Required deadlines

Use valid UTC BSON dates and elapsed 24-hour days. Reject missing, invalid, overflowing or incompatible timestamps. Each applicable collection needs a single-field ascending retentionUntil TTL index with expireAfterSeconds 0. Validate index keys and options on the server. TTL deletion is asynchronous. Always enforce credential state on reads and in the conditional write.

| Record | Clock and protection | Status |
|---|---|---|
| Session | Use the latest of expiresAt + 30 days, revokedAt + 90 days when revoked, and any longer valid retentionUntil. Rotation changes only the digest. Preserve the first revocation. | PARTIALLY IMPLEMENTED as above |
| Recovery | consumedAt or invalidatedAt + 90 days, otherwise expiresAt + 90 days. A pending credential remains available through expiry. | PENDING in MongoDB |
| Security/audit | createdAt + 90 days. Store minimal event metadata only, never passwords, tokens or credential payloads. | PENDING |
| Provisioning | completedAt or explicitly terminal failedAt + 90 days. No deadline for pending, leased or recoverable failures. A step completion is insufficient. | IMPLEMENTED with controlled TTL activation |

The backend retention helpers validate expected deadlines. They create no indexes. Rojin must add the absent models, methods and migrations. For every migration inventory current indexes and incorrect early dates before enabling cleanup, protect active rows during repair, backfill from authoritative timestamps without resetting them, quarantine ambiguous rows, and repeat the migration to prove idempotence. Test every state, competing transitions, preservation of active rows and eventual removal of due rows on a disposable instance. Never recalculate from migration time.

## Provisioning and upgrade evidence

Clean ProvisioningOperation.init() now succeeds with named unique operationId and idempotencyKey indexes, plus status/updatedAt and status/leaseExpiresAt. Reproducing legacy operationId_1 and idempotencyKey_1 unique indexes before createIndexes() still yields MongoDB code 85. Rojin must migrate existing names under maintenance without opening a uniqueness gap. Test both fresh and upgraded stores before rollout.

The provisioning-idempotency model and repository keep permanent reservations. The master provider wires these into the operation repository. markCompleted and markTerminalFailed synchronize terminal reservations. A recoverable failed step remains protected. migrateLegacyOperations and reconcileTerminalReservations preserve original intent. Only after validation and offline confirmation may activateRetentionTTL enable provisioning_terminal_retention_ttl. New stores have zero provisioning TTL indexes by default. The disposable live suite verified eventual cleanup, protected nonterminal rows and permanent reservations. No production activation performed.

## Sessions

The scoped adapter accepts only { userId } and binds the trusted tenant. Session.updateMany uses one cutoff, userId, null revokedAt and expiresAt greater than cutoff. Its two pipeline stages set revokedAt then compute the maximum deadline. The repository requires acknowledged true and a nonnegative safe modifiedCount. It returns exactly { tenantId, userId, revokedCount }. Repeated calls return zero. The service separately rechecks its own session. The userId/revokedAt/expiresAt lookup index supports selection. Tests covered both rotation orderings and concurrent refresh. Each document transition is conditional. No transaction or serial cutoff with concurrent creation was demonstrated.

The tenant manager disables autoIndex. tenant-database-provider.js calls migrateSessionRetention before createIndexes on first acquisition, including provisioning. Two independent opens produced identical documents, preserved credentials and extended old short dates. This sequencing cannot pause a TTL monitor on an already indexed collection. Protect existing deployments before running repairs. The database accepts legacy missing revokedAt as unrevoked. The deadline helper accepts omitted or null revokedAt. Explicit undefined and malformed timestamps are rejected. Authentication projections still require explicit state.

## Outstanding persistence

- Global recovery and verification persistence are PENDING. See [recovery](AUTH_RECOVERY_INTEGRATION.md). Require real one-winner consumption and cross-tenant invalidation evidence.
- Tenant updateFrontendOrigin currently filters only by ID. Include active status and verified binding in the write predicate. Test suspension between lookup and write. PENDING.

## Concurrent login and audit boundary

The cutoff determines expiry eligibility. There is no createdAt cutoff predicate. Existing matching active sessions are targeted. A login racing the scan may be included or may survive. integration/auth-live.js delays the driver's acknowledgement after a real updateMany and commits a login before returning the result. The new session remains usable. Logins after completion are allowed. If strict ordering is required, agree on a per-tenant, per-user generation persisted by Rojin. Fence login creation with that generation, advance it on logout-all and check it on authentication and rotation. This is a proposed stronger policy and requires coordinated rollout.

The service exposes a non-enumerable revokedCount on confirmed logout-all receipts. It counts modified rows only. The handoff validates it and projects loggedOut only. The optional recordSecurityEvent dependency accepts tenantId, actorId, type (session.logout or session.logout-all), revokedCount, createdAt and retentionUntil exactly 90 elapsed days after creation. Only true acknowledges recording. Failure sets private auditRecorded false without undoing revocation. No sink is installed in production. Rojin must provide durable acknowledged event persistence and TTL evidence. For guaranteed recording across crashes agree on a transactional outbox. Never use these metadata records for credential validation.
