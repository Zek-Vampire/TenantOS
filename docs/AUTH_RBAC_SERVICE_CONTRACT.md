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
IDs and credentials are strings. IDs are nonempty, whitespace-free and at most
256 units. Only getPrincipal accepts tokenContext, a verified object from this instance.
Tokens below means `{ accessToken, tokenType: 'Bearer', expiresIn, refreshToken, refreshExpiresAt }`
where refreshToken and refreshExpiresAt (absolute Unix milliseconds) are
non-enumerable server-only fields. Use direct property access before serialization.
expiresIn is the remaining whole-second access TTL, capped by session expiry. Only the controller receives
the raw refresh token. Neither User nor principal contains credentials, session secrets,
private claims, models or database metadata.

- `registerUser({ tenantId, name, email, password })` → `{ user: User }`, no auto-login.
  Name is optional on input. When present it must be nonblank without control
  characters. Pass its trimmed value to registrationPolicy. Only the policy may
  approve registration and supply the final required name. Never link an existing
  account on an email match. Require approved all-or-recoverable provisioning. Hash before create.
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
  rotation succeeds. Keep the original configured deadline. Reject a lost race or replay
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
at least 32 bytes. Require typ JWT, reject unsupported critical headers and inputs over 8192 characters. Pin algorithms to `['HS256']`. Reject malformed tokens, invalid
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
| AUTH_CAPACITY_EXCEEDED | 503 | Authentication unavailable | Four Argon2 jobs already active |
| AUTH_REPOSITORY_FAILURE | 503 | Authentication unavailable | Storage outage |
| AUTH_CONFIGURATION_ERROR | 500 | Authentication unavailable | Invalid auth settings |

Use existing tenant errors before authentication. Fail closed on dependency errors.
Agree a validation error mapping with Express before exposing registration.

The transport helper also reports AUTH_DELIVERY_FAILED (503) after an unsuccessful
cookie write. See [recovery behavior](AUTH_EXPRESS_INTEGRATION.md#delivery-failures).

## Authorization decision

Godson 2a4d2eb defines provisional OWNER, ADMIN and MEMBER constants with lowercase
values owner, admin and member. These are not an approved grant catalogue.
Roles are validated structurally. A well-formed custom role grants nothing
unless a server route explicitly allows it. JWT role claims are rejected.
Decide whether Week 2 stays role-only before enabling permission-dependent UI.

Current behavior is role-only. Authenticated calls reload the active tenant
membership. The five-field principal contains one role. Godson’s requireRole
checks exact membership in its server-defined allowed list. There is no implicit
hierarchy or administrator bypass. Enforce every protected action server-side.
The current login and me profiles expose no permissions. Nitesh’s demo permission
names and UI visibility do not establish policy.

**Proposal only.** The team must decide whether fine-grained grants are needed,
approve a versioned catalogue, decide who owns assignments, and define revocation
and cache invalidation. If approved, introduce one injected server policy function
`permissionsFor({ tenantId, userId, role })` returning recognized strings only.
Resolve from the trusted current membership on each protected request. Unknown
roles, missing mappings and lookup failures grant nothing. Never accept a client
grant list. Keep the principal unchanged. Extend the public profile in both login
and me with a permissions array only after the HTTP and UI contract is approved.
Invalidate cached grants on role changes and re-fetch the profile on restoration.
Tests must prove that revoked grants immediately deny API actions and that a
modified browser state cannot authorize them.

## Proposed policy for approval only

Use the current tenant membership as the server authority. These permission
names come from Nitesh's demo UI. The matrix grants nothing in running code.

| Active role | Own profile/session | users.read | roles.read | branding.update | billing.read |
|---|---|---|---|---|---|
| member | own | deny | deny | deny | deny |
| admin | own | allow | allow | deny | deny |
| owner | own | allow | allow | allow | allow |

Require resource tenant equality and owner equality for personal operations.
No general admin bypass. Deny unknown grants, unmapped roles and all unlisted
administrative actions. Keep role edits, ownership transfer, billing writes
and suspension controls disabled until the team approves who can perform them,
last-owner protection, audit and reauthentication. Never allow self-promotion.
Suspension blocks new authenticated checks immediately. Current reactivation
can restore still-valid sessions. Decide whether suspension must permanently
revoke them. Require fresh login after reinstatement if so.

## Consistency and failure boundaries

Each valid login may create a separate session. Password hash(password) returns
an Argon2id string and verify(password, hash) returns a boolean. Both share the
four-job limit, perform no repository writes and reject overload with 503.
JWT sign(session) and verify(token) operate locally. Signing failure triggers
best-effort revocation. No JWT alone proves continuing membership.
Identity and tenant reads are separate snapshots. Scope conflicts fail before
dispatch. Outages fail closed with AUTH_REPOSITORY_FAILURE. Refresh commits
one conditional update. Logout requires an active matching owner and is not
idempotent on an already revoked session. A concurrent logout invalidates the
winner's subsequent requests. User and principal reads can observe a later role
than login. Recheck authorization at sensitive writes. Registration consistency
and repository method shapes are in the [storage contract](AUTH_DATABASE_CONTRACT.md).
