# Browser integration reference

[Verified revisions](WEEK_2_IMPLEMENTATION_FREEZE.md) · [Evidence](AUTH_DAY_1_TEST_PLAN.md)

## What runs today

Godson's router applies the auth limiter and Host-based tenant resolution to all
five routes. It calls the actual services directly. It does **not** call
createSessionHandoff. Keep refresh credentials out of bodies, browser storage,
diagnostics and application logs. Examples use placeholders for every credential.

Use the verified workspace host, for example https://acme.tenantos.example/api/v1/auth,
and fetch credentials include. Browser Origin comes from the browser. Use JSON for
POST requests. All successful responses below use HTTP 200 and wrap the shown
data in `{"success":true,"data":...}`.

| Operation | Request | Example data |
|---|---|---|
| POST login | `{"email":"user@example.org","password":"<password>"}` | `{"accessToken":"<access>","tokenType":"Bearer","expiresIn":900,"user":{"id":"<id>","email":"user@example.org","role":"member"}}` |
| POST refresh | `{}`, cookie, exact configured CLIENT_URL Origin | `{"accessToken":"<replacement>","tokenType":"Bearer","expiresIn":900}` |
| GET me | Authorization Bearer access token | `{"id":"<id>","email":"user@example.org","role":"member"}` |
| POST logout | Bearer, exact configured Origin, empty body | `{"loggedOut":true}` |

POST register accepts email and password but provisioning is disabled. The live
fixture received 500 AUTH_CONFIGURATION_ERROR with no writes. Keep signup hidden.
Do not send tenant IDs, roles or permissions. The host selects the trusted tenant.

Failures have shape `{"success":false,"error":{"code":"UNAUTHORIZED","message":"Authentication required"}}`.
Wrong credentials yield 401 AUTH_INVALID_CREDENTIALS. Invalid Bearer or missing
refresh cookie gives 401 UNAUTHORIZED. Malformed cookie gives 401 SESSION_INVALID,
lost rotation or expiry normally 401 AUTH_SESSION_INVALID and revoked sessions
can return AUTH_SESSION_REVOKED. Handle the status across those code variants.
Missing or disallowed Origin returns 403 FORBIDDEN on refresh and authenticated
logout. A suspended account may return 403 AUTH_USER_INACTIVE. Respect 429
and Retry-After. Repository failures return 503 AUTH_REPOSITORY_FAILURE.
Avoid automatic retries after indeterminate mutation outcomes.

## Current cookies and proposed controls

Login and successful refresh set tenantos_refresh, HttpOnly, SameSite=Lax,
Secure in production, Path=/api/v1/auth, no Domain. Clearing matches scope
and expires at the epoch. Missing cookie triggers clearing. Malformed or replayed
credentials can return 401 without clearing. Never clear a concurrent winner's
cookie on a lost race. Access expiry is in seconds, capped by session expiry.
The router sets a full AUTH_REFRESH_TOKEN_TTL_DAYS Max-Age each time (default 7
days). MongoDB retains the original deadline. A later cookie can thus outlive
the session. The live expiry test confirms the server still rejects it.

Nitesh defaults to a tenant API on port 5000 with UI on another port. With
matching scheme and tenant host these are cross-origin and same-site. Production
topology is unconfirmed. Prefer a per-tenant HTTPS reverse proxy on the same
origin. Retain host-only scope, HttpOnly, Secure and Lax pending approval.
Use absolute Expires from the grant and omit Max-Age or floor the remaining
seconds. Never reset the session TTL. Cookies are shared across ports on one
host. Avoid serving untrusted applications there. A cross-site API would need
a new review of SameSite=None, Secure and browser third-party cookie restrictions.

Express currently enables credentialed CORS for CLIENT_URL and root-domain
suffixes. Refresh/logout separately check CLIENT_URL only. A workspace origin
may pass CORS but fail that check. Login has no corresponding Origin guard.
A URL match alone cannot establish tenant membership. SameSite does not isolate
siblings. Require an exact scheme, tenant hostname and port derived from trusted
deployment configuration for both CORS and cookie mutations including login.
Deny absent, null, malformed and sibling origins for browser writes. Do not
exempt non-browser clients from the current check. Approve a separate
non-cookie flow if needed. Exact Origin can be a primary control for a closed
browser deployment with no exceptions. Recommend a session-bound CSRF header
as defense in depth for refresh/logout, especially before multiple origins
are supported. Agree token bootstrap and rotation with the UI first. See
[OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
and [cookie attributes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie).

## Delivery failures

With injected Express writer failure, HTTP refresh returned 500 and the old
credential failed on replay. A forced clear error returned 500 after successful
revocation. Neither should trigger replay. Godson can reuse the existing helper
inside the validated request, supplying callbacks bound to that response.

```js
const session = createSessionHandoff(authService, writeRefresh, clearRefresh);
// Use exactly one call in each corresponding route.
await session.login({ tenantId: req.tenant.id, email, password });
await session.refresh(req.tenant.id, refreshCookie);
await session.logout(req.tenant.id, req.auth);
```

writeRefresh receives the raw credential and absolute Date. Send only the
returned public fields. Remove any partially staged cookie on delivery failure.
The helper emits 503 AUTH_DELIVERY_FAILED and requires reauthentication.
A committed session can persist until expiry. Never restore an old digest.
Clearing failure returns loggedOut true and cookieCleared false internally.
Preserve the public logout projection and retry clearing independently.

## Nitesh's integration sequence

All four registry entries are disabled. The auth service lacks a live refresh
method. After approval, enable the routes together and test without mock fallback.
Keep access tokens in tenant-scoped memory. On reload, refresh once then fetch me.
apiClient unwraps data. Wrap the flat profile as { user: profile } for AuthContext.
Share one refresh per tenant and session generation. Retry an eligible protected
401 once. Never recurse on login/refresh or refresh on 403. Coordinate concurrent
tabs. Ignore stale results after logout or tenant change. Snapshot Bearer before
local logout clears it. With expired access the route requires restoration first.
On failed delivery or terminal refresh rejection require fresh sign-in.
Keep permission-dependent live UI denied pending [policy](AUTH_RBAC_SERVICE_CONTRACT.md).
