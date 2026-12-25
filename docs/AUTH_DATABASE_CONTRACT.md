# Hybrid authentication database contract

> Scope — The combined test assembly included Express and database changes that are excluded from the Siddharth branch.

Verified against [Rojin 2f8de9e](https://github.com/Zek-Vampire/TenantOS/tree/2f8de9eb0143c982a593483a06cc28a7c8a17e6c/database/src)
with real Mongoose queries and local MongoDB 8.0. The public exports fit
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
tenant's database. The partial unique index covers string assignments across all statuses.
Both synchronous repository factories are awaited to support either return shape.
The service and storage adapter both reject conflicting tenant IDs.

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
| revokeAllForUser({ tenantId, userId }) | Returns the trusted scope and acknowledged revokedCount. See [bulk guarantees](PERSISTENCE_CONTRACTS.md). |
| revoke({ tenantId, sessionId }) | Conditionally timestamps revocation for a live unexpired session. The digest remains stored but cannot rotate or authenticate. |

The live tests demonstrated single-winner rotation and preserved expiry.
The provider migrates legacy retentionUntil values and initializes model
indexes once per connection. Use the latest of expiresAt + 30 days, revokedAt + 90 days when revoked, and any longer valid retentionUntil. Always check revocation and expiry at request time.

## Tenant registration, origins and assignment

The master registry carries optional normalized frontendOrigin. The canonical container preserves it internally for [browser checks](AUTH_EXPRESS_INTEGRATION.md).
Missing configuration disables cookie mutations. The public tenant projection
contains only slug, name and status. A malformed repository record maps to
INVALID_TENANT_RECORD (500), while a driver failure maps to
TENANT_REPOSITORY_FAILURE (503).

The trimmed assignment and unique partial index produced one winner and
duplicate-key rejection for both a competitor and a padded alias. Audit old
raw writes before migration. Keep deployment-specific database names reserved.

The [internal provisioning Saga](REGISTRATION_PROVISIONING_DECISIONS.md) has
live coverage. Public withRegistration remains disabled. See the
[connection contract](CONNECTION_MANAGER_RECONCILIATION.md) for cleanup.
