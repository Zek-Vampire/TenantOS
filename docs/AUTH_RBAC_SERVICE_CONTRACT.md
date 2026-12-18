# Authentication and authorization service contract

Week 2 Day 1 proposal for Member 2. No authentication code is wired on Siddharth.
See [Express integration](AUTH_EXPRESS_INTEGRATION.md), [database requirements](AUTH_DATABASE_CONTRACT.md)
and [acceptance tests](AUTH_DAY_1_TEST_PLAN.md).

**Decision required before persistence work.** The requested tenant-local default matches
Rojin's current model. Godson's contract marks hybrid identity as approved. Keep that
approval in force unless the team explicitly changes it. Under hybrid identity, resolve
credentials and account status globally, then require an active membership and current
role in the verified tenant. Under local identity, perform both checks against the
tenant user. In both cases sessions are tenant-local and a global account alone grants
nothing. The operations below describe the same service boundary for either design.

## Async operations

Inject scoped repositories, password and token helpers, validated config and a clock.
Use plain data. Only verified Express context supplies tenantId. Reject missing or
malformed inputs before database access. Reject unexpected privilege fields.
Public User is exactly `{ id, email, role }`. Construct it afresh, never spread records.
Tokens below means `{ accessToken, tokenType: 'Bearer', expiresIn: 900, refreshToken }`
with expiresIn in seconds derived from actual access TTL. Only the controller receives
the raw refresh token. Neither User nor principal contains credentials, session secrets,
private claims, models or database metadata.

- `registerUser({ tenantId, name, email, password })` → `{ user: User }`, no auto-login.
  Require a trimmed nonblank name, validated email and password. Hash before create.
  Assign member server-side, never accept role. Map duplicate email to AUTH_USER_EXISTS.
  Public signup, invitation and administrator provisioning are **undecided**. Keep
  registration closed pending that decision and approval of duplicate disclosure.
- `login({ tenantId, email, password })` → Tokens plus `user: User`. Look up normalized
  email in the selected identity store. Run equivalent Argon2 verification against a
  dummy hash on a miss. Reject unknown email and wrong password identically. Only
  after verification check active account, tenant access and role. Generate refresh
  material, persist its digest with owner and expiry, then sign for that session.
  On signing failure revoke the new session and return no credentials.
- `refreshSession({ tenantId, refreshToken })` → Tokens. Compute the digest, find
  the scoped session, check active state, expiry, ownership and current user access.
  Prepare new tokens with the same sid and fresh jti. Release them only after atomic
  rotation succeeds. Keep the original seven-day deadline. Reject a lost race or replay
  without issuing credentials. Old access tokens still require a live session.
- `logoutSession({ tenantId, userId, sessionId })` → `{ loggedOut: true }`. Match
  the authenticated owner and tenant before revocation. Atomically revoke and remove
  refresh eligibility. Subsequent access and refresh checks fail even before JWT expiry.
- `verifyAccessToken({ token })` → validated claim subset below or AUTH_TOKEN_INVALID.
  Internal cryptographic step only. It cannot establish current session validity.
- `authenticateAccessToken({ accessToken, tenantId })` → exactly
  `{ userId, sessionId, tenantId, role, tokenId }`. Verify first, then call
  `getPrincipal({ tokenContext, tenantId })` with that verified output only.
- `getPrincipal({ tokenContext, tenantId })` is private. Compare tenantId before
  any scoped lookup. Load sid in that tenant, require active, unexpired state and
  owner equal to sub. Reload active user and any required active membership. Reject
  missing or inconsistent records or role. Map sub, sid and jti to userId, sessionId
  and tokenId. Use the current stored role. Never default a missing role to member.
- `getCurrentUser({ tenantId, userId })` → User from a fresh active identity lookup
  using authenticated IDs only. Reject missing or out-of-scope identity.

This replaces the earlier authenticate and public getPrincipal proposal. Its expanded
principal with roles and permissions would fail middleware validation.

## Proposed security settings

Normalize email by trimming and lowercasing for registration and login. Require
3–254 characters, one @, no whitespace and a dotted domain on registration.
Validate password as a string of 8–128 characters using the agreed validator length
semantics. Never trim, normalize, truncate, log, persist plaintext or encrypt reversibly.
Use maintained Node `argon2` with explicit Argon2id, fresh library-generated salt,
encoded parameters and library verify. Proposed starting configuration is memoryCost
65536 KiB, timeCost 3 and parallelism 1. Benchmark concurrent load on the target
host before approval. Keep parameters in validated server config.

Generate each opaque refresh token with `crypto.randomBytes(32)` encoded as base64url.
Require canonical encoding and length. Use HMAC-SHA-256 with a separate secret pepper
over the token string, storing only the hex digest. Never log tokens or hashes.
Enforce expiry during reads and writes even if physical cleanup lags.

Sign and verify access JWTs with `jsonwebtoken` and a dedicated random secret of
at least 32 bytes. Pin algorithms to `['HS256']`. Reject malformed tokens, invalid
signatures and missing, mistyped or empty claims. No passwords, hashes, refresh
tokens, role or permission grants in the payload.

| Claim | Required value and check |
|---|---|
| sub | Canonical user ID string matching active user and session owner |
| tenantId | Canonical tenant ID string equal to verified request tenant |
| sid | Session ID string resolving in that tenant |
| jti | Fresh random unique ID string per issuance, returned as tokenId |
| iss | Exact configured issuer, default tenantos |
| aud | Exact configured audience string, default tenantos-api |
| iat | Integer Unix seconds, no later than now |
| exp | Integer Unix seconds after iat and now, bounded by access TTL and session expiry |

## Runtime proposal

CommonJS backend targets Node 26.x (.nvmrc 26.13.1). No dependencies declared.
Neither library is installed by this change. Before locking versions check engine and
CommonJS support, Argon2 native binaries or build toolchain on deployment OS, CPU
and libc, then smoke-test hashing and signing there. Use built-in node:crypto.

```env
AUTH_JWT_SECRET=
AUTH_JWT_ISSUER=tenantos
AUTH_JWT_AUDIENCE=tenantos-api
AUTH_ACCESS_TOKEN_TTL=15m
AUTH_REFRESH_TOKEN_TTL_DAYS=7
AUTH_REFRESH_TOKEN_PEPPER=
```

These are future inputs. Follow runtime.js source injection (default process.env)
and frozen results. Preserve NODE_ENV, PORT, CLIENT_URL and backend MONGO_URI /
MONGO_DB_NAME checks. Keep secrets non-enumerable and out of diagnostics.
When auth is enabled fail startup on missing, weak or shared secrets, blank issuer
or audience, invalid durations or nonpositive TTLs. Provision independent random
secrets through deployment configuration. No secret defaults.

## Service failures

Use the existing branded ServiceError with statusCode, code and explicit publicMessage.
Constructor message becomes private internalMessage. Keep diagnostics and cause
private and credential-free. Error.message is safe. toJSON() produces
`{ success: false, error: { code, message } }` without status or cause.
These are proposed service values before [HTTP mapping](AUTH_EXPRESS_INTEGRATION.md).

| Code | HTTP | Public message | Condition |
|---|---:|---|---|
| AUTH_INVALID_CREDENTIALS | 401 | Authentication required | Unknown email or wrong password |
| AUTH_TOKEN_INVALID | 401 | Authentication required | JWT verification failed |
| AUTH_SESSION_REVOKED | 401 | Authentication required | Revoked session |
| AUTH_TENANT_MISMATCH | 401 | Authentication required | Scope mismatch (supersedes prior 403) |
| AUTH_USER_INACTIVE | 403 | Access denied | Verified inactive account |
| AUTH_USER_EXISTS | 409 | Registration unavailable | Duplicate registration |
| AUTH_SESSION_INVALID | 401 | Authentication required | Missing, expired, replayed or wrong owner |
| AUTH_REPOSITORY_FAILURE | 503 | Authentication unavailable | Storage outage |
| AUTH_CONFIGURATION_ERROR | 500 | Authentication unavailable | Invalid auth settings |

Use existing tenant errors before authentication. Fail closed on dependency errors.
Agree a validation error mapping with Express before exposing registration.

## Deferred RBAC design

The following Week 1 proposal remains separate from the five-field principal.
It requires its own trusted grants projection before use. Current middleware uses role only.

```js
const authorizationService = createAuthorizationService({ roleRepository, permissionRepository });
const grants = await authorizationService.getEffectivePermissions({ tenantId, userId });
const allowed = authorizationService.hasPermission({ principal, permission });
authorizationService.assertPermission({ principal, permission });
```

- `getEffectivePermissions` accepts IDs derived from the trusted active tenant and authenticated user. Call `await roleRepository.findActiveRolesForUser({ tenantId, userId })` for active assignments only. Proposed projection is an array of records with tenantId, roleId and role name. Deduplicate validated role IDs. Return an empty array if none apply.
- Call `await permissionRepository.findPermissionsForRoles({ tenantId, roleIds })` only for those role IDs. Proposed projection is an array of tenantId, roleId and permission name records. Reject inconsistent scopes, unrequested role IDs and malformed grants. Compute the sorted unique union of recognized dotted permission names server-side. Unknown names grant nothing. The server owns the permission catalog, including `users.read`, `users.invite` and `roles.read`.
- The caller checks principal.tenantId against the verified request tenant before permission checks. The required permission comes from server policy. `hasPermission` returns a boolean using exact membership. Missing, inactive, malformed or untrusted principals and unknown permissions yield false. No wildcard or role-name bypass.
- `assertPermission` returns normally on success and throws `AUTHORIZATION_FORBIDDEN` on denial. Never authorize from a role or permission sent in a header, query, body or frontend state.
