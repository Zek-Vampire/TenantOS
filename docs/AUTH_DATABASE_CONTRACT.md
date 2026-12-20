# Hybrid authentication database contract

Verified against [Rojin 7b34a8c](https://github.com/Zek-Vampire/TenantOS/tree/7b34a8c33356aa264229e7d46926fc87dcf02c87/database/src)
with real Mongoose queries and local MongoDB 8.0.40. The public exports fit
[storage-adapter.js](../backend/src/modules/auth/storage-adapter.js) for existing
accounts. No fallback to the tenant-local User model is used.

## Master identity and tenant lookup

createMasterDatabaseProvider({ masterConnection }) returns Tenant, TenantBranding,
Identity and their repositories. tenantRepository.findById({ tenantId }) selects
the hidden assignment and returns { id, status, _internal: { database } } or null.
The adapter checks exact ID, active status and a valid nonreserved database name
distinct from master, then passes the private record to provider.getTenantModels.
The public tenant and principal never contain the assignment.

identityRepository.findById({ userId }) and create({ email, name, passwordHash })
return { id, email, name, status }. findByEmail({ email }) additionally selects
passwordHash for verification. Unique global email is trimmed and lowercased.
The service strips name, passwordHash and all other unneeded fields from public
projections. Duplicate inserts map to DUPLICATE.

## Tenant models

The package exports createTenantAuthModelRegistry() and authModelDefinitions.
The runtime combines the latter with optional application models using one
createTenantModelRegistry. Each model is registered on its own tenant connection.
The factories enforce equality with a trusted tenant ID. They stamp tenantId on
projections. The database selection itself therefore enforces isolation. Provision
a unique private database per tenant and prohibit reassignment to an existing
tenant's database. Verify uniqueness at provisioning since the inspected Tenant
schema indexes slug and does not guarantee unique database assignments.

- createMembershipRepository({ Membership, tenantId }) exposes
  findByUserId({ tenantId, userId }) and create({ tenantId, userId, role }).
  Records contain { tenantId, userId, role, status }. Each tenant has a unique
  userId index. Require active status and one current role. Use nonblank role
  identifiers of at most 64 characters without whitespace or control characters.
  Rojin trims roles and allows interior spaces. Align his validator before using
  multiword role labels. Exact authorization checks must remain case-sensitive.
- createSessionRepository({ Session, tenantId }) returns records with tenantId,
  userId, sessionId, expiresAt and revokedAt. Refresh digests remain private.
  Null means no matching record or a lost conditional update. Driver exceptions
  are operational failures. Session IDs and digests have unique indexes.

| Method | Verified behavior |
|---|---|
| create({ tenantId, userId, refreshTokenHash, expiresAt }) | Inserts an active session with UUID and null revokedAt |
| findById({ tenantId, sessionId }) | Scoped session read |
| findByRefreshTokenHash({ tenantId, refreshTokenHash }) | Scoped digest lookup |
| rotate({ tenantId, sessionId, expiresAt, oldTokenHash, newTokenHash }) | One findOneAndUpdate by ID, old digest, null revocation, exact deadline and deadline greater than application now. Sets only the new digest and returns the updated record. |
| revoke({ tenantId, sessionId }) | Conditionally timestamps revocation for a live unexpired session. The digest remains stored but cannot rotate or authenticate. |

The MongoDB tests demonstrated a single winner and preserved expiry. The expiry
index is ordinary, without TTL cleanup. Rojin should define retention and cleanup.
If removing digests on revoke, first change the required field and unique index
to accommodate missing values. For strict legacy-data handling, explicitly match
BSON null for revokedAt and reject missing fields in the repository projection.
Currently MongoDB matches missing fields with null and toSessionRecord coalesces
missing revocation to null. The service cannot detect that distinction afterward.
Reject missing owners before String conversion. The service also rejects literal
null and undefined owner strings.

## Registration is deliberately disabled

database.withRegistration currently throws AUTH_CONFIGURATION_ERROR before
calling the callback. Its future signature has not been demonstrated. The adapter
proposes withRegistration({ tenantId, identityRepository, Membership }, write).
Call write({ identityRepository, membershipRepository }) using session-bound
creates and return the callback ID only after commit. Map duplicate identity or
membership to DUPLICATE. Roll back both inserts on any error.

The master and tenant managers each create a Mongoose connection. They currently
use separate clients even on the same server. A session from one client cannot
cover the other's writes. For atomic provisioning, use one shared MongoClient,
database-specific handles and one session on a transaction-capable deployment.
Across independent deployments obtain approval for recoverable provisioning
with durable progress, idempotent retries, compensation, reconciliation and
denial of partially provisioned accounts. A local standalone test does not
demonstrate transaction support. See [acceptance commands](MEMBER_2_HANDOFF.md).

## Assignment defect and acceptance gate

Confirmed on live disposable MongoDB. Two different active tenants were saved
with the same private database. The slug index prevents duplicate slugs only.
Because scope is selected by database and repository projections stamp tenantId,
an assignment collision undermines isolation even with valid bearer checks.
This test established duplicate assignment, not disclosure of real tenant data.

Reproduce from assembled backend with the dedicated test URI in
[the report](AUTH_DAY_1_TEST_PLAN.md). Run
`node --test --test-isolation=none integration/assignment-contract.js`.
It creates a random master database, waits for indexes, races two active inserts
with distinct slugs and a shared assignment, then removes only that database.
Observed two successes. Require one success and one duplicate-key rejection.

Rojin owns database/src/models/tenant.model.js, provisioning and connection
management. Audit existing duplicates before adding a partial unique index for
assigned canonical strings. Require an assignment for every active tenant, reject
master/system names and case variants, and preserve unassigned provisioning rows.
Test both inserts and updates. Current caching checks changed assignments for a
cached or pending ID only. Require an explicit migration, drain old pools and
revoke or version sessions before permitting reassignment, including after restart.
Test cache eviction, reconnect and attempts to use old credentials on the new DB.

Godson’s snapshot and Rojin’s differ in tenant-connection-manager.js and
tenant-database-provider.js. Rojin uses LRU eviction and no stopAcceptingNewConnections.
Godson requires draining and rejection at capacity. Agree semantics and run both
owners’ lifecycle suites before choosing shared files. Rojin’s current interfaces
work with injected hooks for normal operation.
