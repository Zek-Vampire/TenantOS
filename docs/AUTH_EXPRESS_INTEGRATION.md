# Browser integration reference

> Scope — The combined test assembly included Express and database changes that are excluded from the Siddharth branch.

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
| POST refresh | `{}`, cookie, exact tenant frontendOrigin | `{"accessToken":"<replacement>","tokenType":"Bearer","expiresIn":900}` |
| GET me | Authorization Bearer access token | `{"id":"<id>","email":"user@example.org","role":"member"}` |
| POST logout | Bearer, exact tenant frontendOrigin, empty body | `{"loggedOut":true}` |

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

## Tenant origin and cookies

Store each tenant's serialized frontendOrigin in its trusted registry record.
The repository normalizes HTTP(S) origins. The Host header selects a tenant.
Neither X-Forwarded-Host nor a request body can override it. Both registry
adapters and the middleware retain the origin on the frozen server identity.
The public profile and tenant metadata do not expose it.

Login, refresh and logout independently require the exact scheme, hostname
and port. For production configure HTTPS. HTTP works for explicitly registered
development origins. No wildcard, sibling, localhost exception or CLIENT_URL
fallback applies. Missing configuration, missing Origin, null or a noncanonical
Origin fails closed. A missing Bearer on logout can yield 401 before the
origin check. Credentialed auth preflights and actual responses use the same
tenant match. Non-auth CORS remains separate. CORS does not authorize a write.
No separate CSRF token was added. Reassess before relaxing Origin requirements.

Login and rotation set tenantos_refresh, HttpOnly, SameSite=Lax, Secure in
production, Path=/api/v1/auth, no Domain. Max-Age is computed from the
remaining session deadline. Both the service's non-enumerable refreshExpiresAt
in milliseconds and the Express adapter's Date expiresAt are recognized.
Clearing matches scope and expires at the epoch. Never retry a consumed token
or clear a concurrent winner's replacement.

## Delivery failures

The routes directly call the session services. Injected writer failure produced
HTTP 500 after successful rotation. Replay failed. Forced cookie clearing failure
also returned 500 after successful revocation. Discard local state and sign in
again. The separate createSessionHandoff callback helper uses
AUTH_DELIVERY_FAILED and cookieCleared false internally. These are not public
HTTP response fields.

## Live frontend

Nitesh's live service validates login and flat me projections. With live auth
enabled and mocks off, it restores via refresh and me, coordinates renewal,
and signs out on the server. The [browser test](AUTH_DAY_1_TEST_PLAN.md)
uses Vite's same-origin proxy on acme.localhost and globex.localhost, port
5187, with a single backend. The proxy supplies the canonical tenant Host.
Both browser origins differ from CLIENT_URL. Production TLS and third-party
cookie behavior were not exercised. Use an HTTPS same-origin deployment and
configure each exact tenant origin. Verify proxy routing before release.
