# Hybrid authentication persistence

Reviewed Rojin d3d9a9f. The current master provider exposes tenant and branding
repositories. Tenant lookup supports slug only. The tenant-local User schema
and createUserRepository support two user reads on one tenant connection.
They cannot supply global credentials or memberships. None of the hybrid
exports below was present. The Node adapter is implemented in
[storage-adapter.js](../backend/src/modules/auth/storage-adapter.js).

## Public package exports required

Paths are relative to database/src. Export through index.js. Use plain projections
with own data properties, nonblank string IDs, null on misses and exceptions on
outages. Reject foreign IDs before I/O. Validate all writes. Expose no model,
connection, raw refresh token or password outside the repository boundary.

- Extend database/master-database-provider.js to include identityRepository on
  its existing master connection. Add repositories/tenant.repository.js
  findById({ tenantId }) using the indexed master ID. Return the trusted tenant
  record including id, status and _internal.database. Only active exact matches
  may reach provider.getTenantModels(record). Never use a tenant slug or ID as
  a database name. Preserve the provider's private connection assignment checks.
- Add models/identity.model.js and repositories/identity.repository.js in master.
  findById({ userId }) returns { id, email, status }. findByEmail({ email })
  adds passwordHash for login only. create({ email, name, passwordHash }) returns
  the first shape. Require a unique index on the normalized global email,
  nonblank approved name, hidden hash and active status on approved creation.
  Use an atomic insert and translate unique collisions to code DUPLICATE.
- Export authModelDefinitions as an array of { name, schema, collection? } for
  Membership and Session from models/membership.model.js and models/session.model.js.
  The existing registry caches models per connection. No private schema imports.
- Export createMembershipRepository({ Membership, tenantId }) from
  repositories/membership.repository.js. findByUserId({ tenantId, userId }) and
  create({ tenantId, userId, role }) return { tenantId, userId, role, status }.
  Enforce a unique userId per tenant DB, atomic insert and one current role string.
  Use active/suspended status. Never derive grants from the request.
- Export createSessionRepository({ Session, tenantId }) from
  repositories/session.repository.js. Bind both tenant factories to the selected
  connection and immutable ID. Reject scope mismatch on every call.

## Sessions

Return { tenantId, userId, sessionId, expiresAt, revokedAt }. Use valid UTC Date
objects and explicit null revokedAt for active sessions. Preserve immutable owner
and unique non-reused session ID. Use a partial unique index for existing digests,
a TTL cleanup index on expiresAt and an indexed session ID. Check deadlines at
read and write time even before cleanup. Store only the HMAC-SHA-256 hex digest.

| Operation | Required behavior |
|---|---|
| create({ tenantId, userId, refreshTokenHash, expiresAt }) | Atomic insert, return active row |
| findById({ tenantId, sessionId }) | Scoped read for access and owner checks |
| findByRefreshTokenHash({ tenantId, refreshTokenHash }) | Scoped indexed read, null after replacement |
| rotate({ tenantId, sessionId, oldTokenHash, newTokenHash, expiresAt }) | One conditional update returning updated row or null |
| revoke({ tenantId, sessionId }) | Atomically set revokedAt and unset digest, return revoked row or null |

Rotation must match scope, ID, old digest, explicit unrevoked state, exact original
deadline and expiry after database now. Replace with a distinct digest in the same
write without upsert. No retry on a lost race. Never extend expiry. The service
checks the returned projection before releasing credentials. Null means no winner
for that request. Revocation must prevent any later rotation.

## Registration transaction

Export withRegistration({ tenantId, identityRepository, Membership }, write).
Call write({ identityRepository, membershipRepository }) with transaction-bound
creates. Return its ID result only after commit. Roll back both inserts on error.
Never attach an existing global identity based on email alone.

The current master and tenant managers open separate Mongoose connections via
createConnection. There is no shared MongoClient/session guarantee. A session
created by one client cannot cover writes made through another. Use a shared
client with database-specific handles on a transaction-capable deployment and
pass the same session to both writes. Otherwise keep registration disabled until
a recoverable provisioning workflow with retries, compensation, reconciliation
and access denial for partial accounts is approved. A callback alone proves no
atomicity. Verify rollback by forcing membership failure after master insert.
