# Authentication database contract

Reviewed [Rojin d3d9a9f](https://github.com/Zek-Vampire/TenantOS/tree/d3d9a9fd210366bbed678ef75444193412463029/database/src).
This is a source comparison, not a live MongoDB test. Member 4 owns persistence.

## Existing capabilities

- createTenantDatabaseProvider.getTenantModels (on the provider instance) obtains
  a connection for a trusted tenant record and calls modelRegistry.getModels(connection).
  The registry caches by connection in a WeakMap using definitions with name, schema
  and optional collection. It does not discover models automatically.
- The package exports createUserModel(tenantConnection) and
  createUserRepository({ User, tenantId }). userSchema is exported from the model
  file but absent from the package root. Agree a public definition export or use
  the model factory on the trusted connection. Current hooks default to no definitions.
- User has unique trimmed lowercase email per database, required trimmed name,
  hidden passwordHash, timestamps and active/suspended status. No role field.
  Tenant scope comes from the selected database and repository closure. The returned
  tenantId comes from that closure, so pairing the wrong model with an ID is unsafe.
- Existing reads below validate tenant equality and nonblank lookup inputs (TypeError
  on failure), return lean projections or null and propagate database errors.
  No user create method, membership repository, global identity repository or
  session persistence was found.

## Proposed async adapter

Every call must use repositories bound to the verified tenant connection and reject
a mismatched tenantId before I/O. Never route on a token or request database name.
Validate returned IDs and scope. For all rows reject invalid arguments, propagate
storage failures privately and map outages to AUTH_REPOSITORY_FAILURE in services.
A miss is distinct from an outage. Reads need no multi-step transaction.

U = `{ id, tenantId, email, name, status }` with string IDs. Require a trusted
role extension or separate membership projection before issuing credentials.
S = `{ sessionId, tenantId, userId, expiresAt, revokedAt }` with UTC Dates and
nullable revokedAt. Ownership is immutable. No raw token or digest in S.

| Repository call | Result and failure | Atomicity and availability |
|---|---|---|
| userRepository.findByEmail({ tenantId, email }) | U plus passwordHash or null. Trim and lowercase, explicitly select hidden hash. | Existing single read for login |
| userRepository.findById({ tenantId, userId }) | U or null, no hash. Reject malformed IDs before querying. | Existing single read for current identity |
| userRepository.create({ tenantId, name, email, passwordHash, role }) | U plus role, no hash. Translate unique email collision to AUTH_USER_EXISTS. | Missing. Atomic insert under unique index, never check then insert as a uniqueness guarantee |
| sessionRepository.create({ tenantId, userId, refreshTokenHash, expiresAt }) | New active S. Reject duplicate digest or invalid deadline. | Missing. Atomic insert with unique digest index in tenant DB |
| sessionRepository.findByRefreshTokenHash({ tenantId, refreshTokenHash }) | S or null for unknown or replaced digest | Missing. Indexed single read |
| sessionRepository.findById({ tenantId, sessionId }) | S or null. Needed for bearer checks and logout without a refresh token. | Missing. Single read |
| sessionRepository.rotate({ tenantId, sessionId, oldTokenHash, newTokenHash, expiresAt }) | Updated S or null on failed condition. Reject digest collision. | Missing. One conditional update, no upsert |
| sessionRepository.revoke({ tenantId, sessionId }) | Revoked S or null if absent or already revoked | Missing. Atomic state change and digest removal |

Rotation must match scope, session ID, current digest, unrevoked state and stored
expiry after database now. Require a different digest and unchanged absolute expiry.
Replace the digest in the same operation. Only one contender can match. Null means
AUTH_SESSION_INVALID, never retry with the winner's digest. Use a partial unique
digest index excluding revoked records with no digest. Enforce deadlines independently
of any TTL index. Logout checks owner via findById before revoke. Never reuse IDs.
If ownership can change, require expected userId in the atomic revoke filter too.

## Identity decision

The above user writes target the proposed local design. For the approved hybrid
design in [Godson's contract](https://github.com/Zek-Vampire/TenantOS/blob/0046b1602b6263ff793fef261b31c8f23441a50a/docs/AUTH_CONTRACT.md),
Member 4 must supply master credential reads by normalized email and ID, unique
global create and a tenant membership lookup by global user ID returning
`{ tenantId, userId, status, role }` or null. Require active account and membership.
Agree atomic or recoverable membership provisioning and existing-account linking
before registration. Never reset global credentials to join another tenant.
Keep master access behind the scoped adapter. Do not use tenant User as a global
lookup fallback. Confirm ID format, role source, indexes and model wiring first.
