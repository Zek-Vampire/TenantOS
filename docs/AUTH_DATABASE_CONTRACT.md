# Hybrid authentication database contract

Verified against [Rojin d97cb7d](https://github.com/Zek-Vampire/TenantOS/tree/d97cb7da7d277bec23f973a840ad1d77b15fd300/database/src)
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
| revoke({ tenantId, sessionId }) | Conditionally timestamps revocation for a live unexpired session. The digest remains stored but cannot rotate or authenticate. |

The MongoDB tests demonstrated a single winner and preserved expiry. The expiry
index is ordinary, without TTL cleanup. Rojin should define retention and cleanup.
If removing digests on revoke, first change the required field and unique index
to accommodate missing values. The repository now rejects malformed session projections,
including missing revocation state. Audit legacy rows before rollout.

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

## Assignment and migration gate

On fresh MongoDB, two competing inserts for the same database yielded one winner,
one code 11000 failure and one active row. See [commands](AUTH_DAY_1_TEST_PLAN.md).
The current schema trims strings before the partial unique index. A padded
alias also failed with 11000. The manager checks cached assignment mismatches.
Inventory legacy raw writes and whitespace collisions before migration. Block
direct writes, reserved names and remaps without explicit draining, ownership
review and session invalidation. Verify update and reactivation paths separately.

## Proposed registration workflow, pending approval

Scope signup to an already provisioned active tenant. Never create a database
on an unauthenticated request. Require an invitation or equivalent approved
policy, derive the name and tenant server-side, normalize email, validate
password and rate-limit before hashing. Use unique normalized email and unique
membership user ID as the final concurrency checks. No automatic account linking.
Only the server assigns member. No initial session. On success return 201
with data.user, then require login. Review the proposed 409 AUTH_USER_EXISTS
for account enumeration before public exposure.

Prefer a shared client transaction with session-bound creates and a rechecked
assignment. Current independent clients cannot support that transaction.
If separate clients must remain, approve a durable workflow before changing
withRegistration or the synchronous HTTP contract.

1. Reserve a unique tenant and idempotency key with a request fingerprint,
   tenant assignment version and intended identity ID. Reject conflicting
   reuse. Never store plaintext passwords. Pending records cannot authenticate.
2. Atomically claim pending → identity-created → membership-created with
   conditional state updates. Create inactive records tagged with operation
   ID. Reconcile ambiguous acknowledgements by operation ID before retrying.
3. Recheck invite, active tenant and assignment. Activate membership first
   and the new identity last. Confirm both before marking complete. Replay
   completed results only to the authorized initiator. No credentials on retry.
4. On failure mark compensating, block access, remove only owned pending writes
   in reverse order and record compensated. Quarantine ambiguous ownership,
   changed assignments or uncertain activation for audited reconciliation.
   A worker resumes stale operations with leases and bounded backoff.

Rojin supplies constraints, session-bound repositories or durable state,
ownership checks and reconciliation fixtures. Siddharth binds the approved
policy and provisioning result. Godson owns validation, abuse limits and
response semantics. Nitesh keeps signup disabled until acceptance.
Test concurrent duplicates, lost responses, every interrupted transition,
assignment changes, unauthorized roles, no orphan sign-in and repeat recovery.
See [activation commands](MEMBER_2_HANDOFF.md).
