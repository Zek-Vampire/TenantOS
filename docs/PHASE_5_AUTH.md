# Phase 5 authentication integration

Siddharth baseline ec2fcb4. Remote interfaces inspected at Godson 7cc7324,
Rojin 677f857 and Nitesh 4131b65. This is a split checkout. The older browser
patch assumes a different composition, lacks registration protection and
does not reconcile the current PATCH route. Rojin already retains failed
shutdown promises. Do not apply either historical patch to these heads.

## 5.1 · Godson handoff

Keep a single `PATCH /api/v1/tenant/frontend-origin` on Godson's tenant router.
Siddharth's startup mounts GET /config only. Use registryTenantResolution,
authenticate, tenant match, and exact owner/admin authorization. Reject body
keys other than frontendOrigin. No additional grants. Keep public registration
disabled and the protected worker separate.

Siddharth's tenant-integration module exports createDatabaseHooks and
createTenantIntegration. The latter accepts { tenantService } and exposes
updateFrontendOrigin({ tenantId, slug, frontendOrigin }). Both identifiers
must come from req.tenant. The current Godson route passes only the ID and
will fail closed until it supplies the slug. The ID-only database update
projection lacks name and slug. The service checks active status and ID by
slug and uses the verified public fields with the confirmed updated origin.
Rojin must include active status in the atomic write predicate to close
the suspension race. No origin clearing is supported. Agree the public
envelope before release. Godson currently wraps data.tenant while the older
Siddharth live test expects data directly. Preserve the test until resolved.

Use the injected lifecycle container or expose the same tenant service
capabilities in Godson's runtime wrapper. Preserve getActiveTenant, public
context, updateFrontendOrigin and allowsBrowserOrigin(slug, origin, tenantId).
Inject the canonical database normalizeFrontendOrigin and explicit isDevelopment.
Preserve optional frontendOrigin in the frozen verified identity. Godson's
current middleware strips it. Never copy private assignments to a request.

Run tenantCors after raw Host parsing for tenant paths, including OPTIONS.
Replace the global credentialed grant on those paths. Preflight must not
perform writes. For register, login, refresh, logout and future logout-all,
require validateOrigin after active registry resolution and before mutation.
It looks up the latest active tenant and checks ID and exact serialized Origin.
Deny on missing or invalid input, registry failure or mismatch. No CLIENT_URL
fallback, X-Client-Type exemption or alternate refresh transport. HTTPS only
except explicit development localhost, 127.0.0.1 and matching slug.localhost.
Keep separate CSRF protection. Godson and Nitesh must agree and test the
proof/header mechanism, deployment topology and proxy allowlist.

The private grant supplies refreshToken, refreshExpiresAt in milliseconds
and a non-enumerable expiresAt Date for Godson's existing cookie writer.
Use tenantos_refresh, HttpOnly, Secure in production, SameSite Lax, host-only,
Path /api/v1/auth, Max-Age from remaining absolute lifetime. Clear at matching
scope. Never serialize private grants or clear a winning rotation on a losing
response. Sign before conditional rotation, release only after the returned
session passes checks. Retain existing password bounds, Argon2id parameters,
four-work-item capacity and generic credential errors. JWT header accepts
only alg HS256 and typ JWT. Principal resolution rechecks the session after
identity and membership reads. Subsequent revocation cannot cancel work
already authorized.

## 5.2 · Rojin and Godson handoff

The current session repository has create, findById, findByRefreshTokenHash,
rotate and revoke. Optional revokeAllForUser({ tenantId, userId }) must use
the trusted tenant-specific Session model, reject a mismatched scope, and
return exactly { tenantId, userId, revokedCount } with a nonnegative safe
integer count. Update every unrevoked session for this user with expiresAt
later than the agreed UTC cutoff, including the caller. Preserve expired
and previously revoked records. Report failures and partial or unacknowledged
writes as errors. Read after write must observe the revocation.

POST /api/v1/auth/logout-all is pending. Require the protections above, empty
body, no targeting query, and authenticated principal. Pass only verified
tenantId, userId and sessionId to logoutAllSessions or use the handoff's
logoutAll(tenantId, principal). No single-session fallback. A missing capability
raises AUTH_CONFIGURATION_ERROR. The service checks current ownership,
validates the bulk receipt and re-reads the caller's session. A competing
logout may produce zero changes. Never confirm an active caller. A subsequent
request with a revoked Bearer can fail authentication before the operation.
Clear the refresh cookie after success. Proposed HTTP 200 data is
{ loggedOut: true }. A cookieCleared false signal is internal only and must
never trigger another revocation or a false claim of cookie removal.

Retention is separate. Rojin's session.model.js, session.repository.js and
tenant-database-provider.js use one 30-day constant and backfill only missing
deadlines. Use expiry + 30 days for unrevoked rows, and the later of expiry
+ 30 days and revocation + 90 days for revoked rows. Use UTC, protect active
rows, reconcile already-populated early deadlines before TTL deletion, and
test idempotent migration. The adapter never calculates or returns retention.

Require MongoDB tests for both rotation/logout orderings, simultaneous refresh,
single and bulk logout, multiple competing rotations and bulk calls, login
during bulk selection, and authentication during revocation. Check persisted
final state and next access and refresh attempts across Acme and Globex.
A conditional multi-document update alone does not guarantee a global cutoff.
Agree a serialized creation boundary or equivalent before promising that
all pre-cutoff sessions are unusable. No lifecycle changes requested.

## 5.3 · Provisional recovery contracts

The factory in src/modules/auth/recovery.service.js is deliberately unwired.
Do not mount it until the following dependencies and policies are approved.
Identity and password belong to the master account. Membership is local to
a tenant. Neither verification nor reset creates membership or grants roles.

- config requires a dedicated secret 32-byte Buffer pepper, resetLifetimeMs
  and verificationLifetimeMs. No production defaults. Use independent key
  material and approve rotation, expiry and resend policy.
- request({ tenantId, purpose, email }) takes a verified tenant ID and a
  server-selected password-reset or email-verification purpose. Enqueue
  normalized scope before account lookup. Return { accepted: true } for
  known, unknown and throttled requests. Queue failures are operational.
- limiter.allow({ action, tenantId, purpose, email? }) returns a boolean.
  Use distributed source limits at HTTP entry and scoped request/completion
  limits here. queue.enqueue(scope) acknowledges with true. Restrict worker
  access, queue retention and retries. Do not log emails or credentials.
- dispatch(scope) runs only in a trusted worker. repository.resolveEligible(scope)
  returns null or { tenantId, identityId, email, verified, version }. Verify
  active tenant, membership and account eligibility. Bind version to the
  intended email and credential state. Already verified addresses receive
  no verification mail.
- repository.issueIfCurrent({ tenantId, purpose, email, identityId, version,
  digest, expiresAt }) atomically checks eligibility, supersedes prior
  credentials and stores the digest only. Return true on commit or false
  for stale work. Use unique digest and identity/purpose lookup indexes.
- delivery.send({ tenantId, purpose, email, expiresAt, token }) returns true
  on acceptance. Read the non-enumerable token directly, build links only
  from approved origins, never persist plaintext, and disable credential
  logging/tracking. On delivery failure reconcile with a new approved
  issuance. No provider or public route selected.
- resetPassword({ tenantId, token, password }) and verifyEmail({ tenantId,
  token }) call repository.findPending({ tenantId, purpose, digest }) for
  { tenantId, purpose, identityId, version, expiresAt, consumedAt, invalidatedAt }
  or null. Dates are absolute, unused state requires both markers null.
- consumeAndResetGlobally({ tenantId, purpose, digest, identityId, version,
  passwordHash }) or consumeAndVerifyEmail(same fields except passwordHash)
  must recheck matching digest, purpose, tenant, version, current eligibility,
  unused state and expiration at commit. Return null on lost race or invalid
  credential. Return { tenantId, identityId, purpose, consumed: true } plus
  globalSessionsInvalidated: true or emailVerified: true only on committed
  success. Operational errors must throw. Do not infer success from a count.
- Password hashing precedes the conditional commit. Persist the hash,
  consume once and invalidate all earlier global credential sessions together.
  A proposed identity generation would also require enforcement at login,
  principal resolution and refresh across all tenants. Tenant logout-all is
  insufficient. No generation implementation or global guarantee exists yet.
  Verification must bind the exact current email and invalidate stale links.
  Public failures use AUTH_RECOVERY_INVALID. Keep raw credentials out of URLs
  recorded by servers, analytics and logs. Final HTTP mapping awaits approval.

## 5.4 · Nitesh compatibility

Keep live authentication opt-in, Host-derived tenant identity, in-memory access
tokens and browser-managed refresh cookies. Login sends only email/password,
refresh sends {}, and logout sends no body. Include credentials on those POSTs.
Use Bearer on me and logout. Preserve success/data, public user id/email/role,
tokenType Bearer and positive numeric expiresIn. Profile data is the user
directly. Registration stays closed. Agree email validation boundaries for
legacy addresses before tightening backend rules.

- apiClient.js and tokenStore.js should coordinate rotations per tenant across
  tabs as well as within one runtime. Use a same-origin lock or equivalent
  and generation checks. Do not broadcast raw credentials. Preserve one
  eligible profile retry, no blind mutation retries and no 403 refresh loop.
- AuthContext.jsx should invalidate other tabs on logout, retain stale-response
  cancellation and distinguish local sign-out from confirmed revocation.
- endpoints.js, auth.service.js and authContract.js need approved logout-all
  integration, credentialed POST, Bearer, CSRF proof and loggedOut confirmation.
  Add recovery routes and generic resend/expiry states only after HTTP approval.
- Test current user, 401 bursts, multiple tabs, expiry, logout during refresh,
  tenant switching, reauthentication and absence of persistent secrets in
  liveAuth.test.js, authSession.test.jsx and check-integrated-auth.mjs.

## 5.5 · Offline verification

Run from backend on Node 26 with existing dependencies.

```sh
node --test --test-isolation=none tests/*.test.js
npm test
node integration/frontend-auth-contract.js --pinned
```

The last command loads only two pure frontend decoders from local commit
4131b6559ca21264649995878a2ff006341de71f using read-only git show.
Omit --pinned in a matching combined checkout. It tests the wire projection,
not HTTP middleware or a browser. Unit doubles do not establish real atomicity.
Require approved isolated MongoDB, Express, Chromium and delivery tests before
release. Historical patched runs are not evidence for the current assembly.
