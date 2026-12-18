# Hybrid authentication integration handoff

## Godson — Member 1

Compatibility matrix before implementation (Siddharth 9e1a317, Godson 0046b16, Rojin d3d9a9f).

| Boundary | Current support | Member 2 can implement | Required handoff |
|---|---|---|---|
| Access | Bearer middleware, frozen tenant and single role | Exact principal, current state checks | Godson confirms jti mapping and HTTP errors |
| Credentials | Tenant-local reads only | Global credential verification via injection | Rojin supplies master identity |
| Registration | Email/password validator, name required by local schema | Policy-gated creation | Godson decides name, eligibility and duplicates. Rojin provides transaction |
| Membership | No trusted role source | Active membership check | Rojin supplies scoped projection. Confirm member default |
| Sessions | No session model | Rotation and revocation orchestration | Rojin supplies atomic writes. Godson confirms logout and cookie rules |
| Runtime | Separate manifests, provider resolves trusted records | Optional service in existing hooks | Agree combined package and ID resolution |

Keep the injected buildContainer in start.js. The default registry adapter alone
does not compose auth. No middleware or runtime changes are required.

```js
const { authService } = appRuntime.getTenantContainer();
const principal = await authService.authenticateAccessToken({
  accessToken, tenantId: req.tenant.id,
});
// Exactly { userId, sessionId, tenantId, role, tokenId }
```

All five fields are nonblank strings. Use a single current membership role and
exact requireRole checks. The signed jti becomes tokenId. The service checks sid,
sub, tenant and deadline against storage. There is no separate per-jti allowlist.
Confirm whether individual JWT revocation is needed. Today rotation replaces the
refresh digest and logout invalidates all access tokens for that session.

Retain Siddharth's src/utils/service-error.js once in the assembled backend.
The middleware checks both instanceof and Symbol.for('tenantos.ServiceError').
Keep private diagnostics out of JSON. Collapse credential failures to generic
401 UNAUTHORIZED and propagate branded operational errors (500/503). Agree
whether duplicate registration may expose 409. Keep registration closed until
policy approval. Align name sourcing and dotted email validation. Preserve password
whitespace and the 8–128 limit. Handle refresh cookie and CSRF at the HTTP layer.
Return only accessToken, tokenType, expiresIn and login user in JSON. Confirm
access-authenticated logout, handling after expiry and whether repeated logout
should return success. Currently a revoked session fails.

## Rojin — Member 4

All paths below are relative to database/src. Existing models/user.model.js and
repositories/user.repository.js bind User to one tenant connection. They cannot
serve as global credentials or memberships. Do not register that model for auth.
The following are requested interfaces, absent from the inspected package.
All IDs are nonblank strings. Return null on misses or lost conditional writes,
throw on outages and translate unique registration conflicts to code DUPLICATE.

1. Add models/identity.model.js and repositories/identity.repository.js. Extend
   database/master-database-provider.js with identityRepository. Master only.
   findByEmail({ email }) returns { id, email, status, passwordHash }, findById({ userId })
   returns the same without hash. create({ email, name, passwordHash }) returns
   { id, email, status }. Enforce atomic insert and unique trimmed lowercase email.
   Hide passwordHash by default. New approved identities must be active.
2. Add models/membership.model.js and repositories/membership.repository.js.
   Bind to the selected tenant connection and reject every different tenantId.
   findByUserId({ tenantId, userId }) and create({ tenantId, userId, role }) return
   { tenantId, userId, status, role }. Require one active role string. Enforce
   unique userId per tenant database and atomic insert. No role array fallback.
3. Provide withRegistration({ tenantId }, write) that calls
   write({ identityRepository, membershipRepository }) with transaction-bound
   creates and returns the callback result only after both commit. Roll back on
   either failure. Independent connections may not share a MongoClient. Establish
   a shared transaction-capable client or agree a recoverable provisioning protocol
   before enabling registration. Never attach an existing identity by email alone.
4. Add models/session.model.js and repositories/session.repository.js. Bind by
   verified tenant, reject mismatched scope on all operations. Return
   { tenantId, sessionId, userId, expiresAt, revokedAt } with UTC Dates and null
   revokedAt while active. Keep owner immutable and never reuse session IDs.
   - create({ tenantId, userId, refreshTokenHash, expiresAt }) inserts atomically.
   - findById({ tenantId, sessionId }) and findByRefreshTokenHash({ tenantId,
     refreshTokenHash }) are indexed reads.
   - rotate({ tenantId, sessionId, oldTokenHash, newTokenHash, expiresAt }) must
     atomically match ID, scope, old digest, unrevoked state and unchanged future
     deadline, replace digest and return updated projection. No upsert.
   - revoke({ tenantId, sessionId }) atomically marks revoked and unsets digest.
     Require unique session ID, partial unique digest index for live credentials
     and expiry cleanup index. Enforce deadlines independently of cleanup.
5. Extend repositories/tenant.repository.js with findById({ tenantId }) returning
   the same trusted active record as findBySlug, including private database
   assignment. Use the indexed master ID. Validate assignment and active status
   before provider.getTenantModels(record). Never infer a database name from ID.
   Export repository factories and tenant modelDefinitions for Membership and
   Session via index.js. The registry expects { name, schema, collection? } per
   connection. No private schema imports. Export a public storage factory or
   coordinate binding these exports with Member 2.

## Siddharth — Member 2

Implemented eight service methods, scoped repository checks, real crypto utilities,
runtime validation and optional composition. Existing Week 1 callers omit auth.
Direct composition uses createServices(repositories, { storage, config: config.auth }).
The production handoff is start({ modelDefinitions, createAuthStorage }). The
synchronous factory receives { masterConnection, provider } and returns
identityRepository, membershipRepositoryProvider({ tenantId }) and
sessionRepositoryProvider({ tenantId }) plus optional withRegistration and
registrationPolicy({ tenantId, email, name }) returning { allowed, name }.
Registration requires both hooks. No policy, real storage factory or fake store
is enabled by default. Wire the public database exports once available.

- Confirm Day 1 proposals before deployment. Tested Node 26.13.1 with argon2
  0.45.3 (Argon2id, 65536 KiB, three iterations, parallelism one) and jsonwebtoken
  9.0.3 (HS256). Benchmark and approve the exact hash profile before persisting
  credentials. Verification currently accepts only this profile. Agree a migration
  path before changing parameters. Add both packages and regenerate one lockfile
  after reconciling the separate backend manifests with Godson.
- Any of the six auth settings activates validation. Supply AUTH_JWT_SECRET and
  AUTH_REFRESH_TOKEN_PEPPER as independent random 32-byte values encoded in
  unpadded base64url. Defaults are AUTH_JWT_ISSUER tenantos, AUTH_JWT_AUDIENCE
  tenantos-api, AUTH_ACCESS_TOKEN_TTL 15m (whole minutes) and
  AUTH_REFRESH_TOKEN_TTL_DAYS 7 (absolute). Configured auth without storage
  fails container construction. No secrets belong in source.
- Run node --test --test-isolation=none tests/auth.test.js from backend with
  both dependencies installed. The crypto suite skips when absent. Middleware
  coverage requires Godson's files in the same backend. Repository doubles only
  simulate atomic writes. Before rollout run live duplicate/rollback, tenant
  isolation, concurrent refresh, logout races and expiry checks, plus HTTP cookie,
  middleware and lifecycle tests against the combined packages.
