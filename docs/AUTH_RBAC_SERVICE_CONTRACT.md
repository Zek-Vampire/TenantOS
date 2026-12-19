# Authentication and authorization service contract

The Node service implements hybrid identity. Credentials and account status belong
to the master database. Each tenant owns its memberships, current roles and sessions.
A global account alone grants no access. Existing-account persistence was verified with the
[database exports](AUTH_DATABASE_CONTRACT.md). See [HTTP mapping](AUTH_EXPRESS_INTEGRATION.md)
and [test coverage](AUTH_DAY_1_TEST_PLAN.md).

## Service operations

Accept a plain object with own data fields. Reject arrays, custom prototypes,
accessors and unknown keys. Derive tenantId exclusively from verified req.tenant.id.
Public User is exactly `{ id, email, role }`. Construct it afresh, never spread records.
Tokens below means `{ accessToken, tokenType: 'Bearer', expiresIn: 900, refreshToken }`
with expiresIn in seconds derived from actual access TTL. Only the controller receives
the raw refresh token. Neither User nor principal contains credentials, session secrets,
private claims, models or database metadata.

- `registerUser({ tenantId, name, email, password })` → `{ user: User }`, no auto-login.
  Name is optional on input. When present it must be nonblank without control
  characters. Pass its trimmed value to registrationPolicy. Only the policy may
  approve registration and supply the final required name. Never link an existing
  account on an email match. Require transactional creation of both records. Hash before create.
  Assign member server-side, never accept role. Map duplicate email to AUTH_USER_EXISTS.
  Public signup, invitation and administrator provisioning are **undecided**. Keep
  registration closed pending that decision and approval of duplicate disclosure.
- `login({ tenantId, email, password })` → Tokens plus `user: User`. Look up normalized
  email in master. Perform a dummy Argon2id hash on a miss. Reject unknown email and wrong password identically. Only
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
- `getPrincipal({ tokenContext, tenantId })` accepts only a frozen context returned by this instance. Compare tenantId before
  any scoped lookup. Load sid in that tenant, require active, unexpired state and
  owner equal to sub. Reload active user and any required active membership. Reject
  missing or inconsistent records or role. Map sub, sid and jti to userId, sessionId
  and tokenId. Use the current stored role. Never default a missing role to member.
- `getCurrentUser({ tenantId, userId })` → User from a fresh active identity lookup
  using authenticated IDs only. Reject missing or out-of-scope identity.

The principal contains exactly five fields. Current membership supplies one role.

## Security settings

Normalize email by trimming and lowercasing for registration and login. Require
at most 254 UTF-16 units, one @, a nonempty local part, no whitespace and
at least two nonempty domain labels. Use normalizeEmail from validation.js in
both validators. Persist only canonical email. Passwords require 8–128 UTF-16
units, well-formed Unicode and at least one non-whitespace character. Never trim, normalize, truncate, log, persist plaintext or encrypt reversibly.
Use maintained Node `argon2` with explicit Argon2id, fresh library-generated salt,
encoded parameters and library verify. Current configuration is memoryCost
65536 KiB, timeCost 3 and parallelism 1. Benchmark concurrent load on the target
host before approval. Only this hash profile is accepted. Plan a migration before changing it.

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

## Deployment and environment example

Node 26.x (.nvmrc 26.13.1), CommonJS. Run npm ci in backend with native install
scripts enabled. Confirm the target supports the Argon2 prebuild or has a native
build toolchain. See [local measurements](AUTH_CRYPTO_BENCHMARK.md).

The combined backend/.env.example includes these fields. Leave the
two secret placeholders empty in version control. For local tenant-only development
omit all six keys. Providing even one enables validation. Production always requires
auth and the hybrid database exports.

```env
AUTH_JWT_SECRET=
AUTH_JWT_ISSUER=tenantos
AUTH_JWT_AUDIENCE=tenantos-api
AUTH_ACCESS_TOKEN_TTL=15m
AUTH_REFRESH_TOKEN_TTL_DAYS=7
AUTH_REFRESH_TOKEN_PEPPER=
```

Generate each value separately on a trusted machine, running this command twice.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Use two independent 43-character unpadded values. The service uses the encoded
strings as keys. Put them in the ignored backend/.env locally in the combined
checkout. In production inject them from the deployment secret manager before
startup, set NODE_ENV=production externally and avoid logging configuration.
Coordinate rotation because changing keys invalidates existing credentials.
The isolated service checkout reads process.env. The assembled startup and
check:config load Godson’s config/env.js first, then validate and freeze the
backend settings. Access TTL accepts 1–9999 whole minutes with m suffix and
refresh TTL accepts 1–999 whole days. Use canonical decimal values without padding.

## Service failures

Use the existing branded ServiceError with statusCode, code and explicit publicMessage.
Constructor message becomes private internalMessage. Keep diagnostics and cause
private and credential-free. Error.message is safe. toJSON() produces
`{ success: false, error: { code, message } }` without status or cause.
These are service values before [HTTP mapping](AUTH_EXPRESS_INTEGRATION.md).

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
