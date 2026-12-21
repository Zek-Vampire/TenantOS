# Express and browser boundary

Tested Godson 51b88d1 and Rojin 1d70915 with the current service. See
[the run report](AUTH_DAY_1_TEST_PLAN.md). Source takes precedence over older
route checklists. Use verified req.tenant.id only. No role, grant list, database
name or tenant selector belongs in a form or unverified header.

## Current HTTP contract

Paths below follow /api/v1/auth. Success envelopes are { success: true, data }.
Errors use { success: false, error: { code, message } }. The user projection is
exactly { id, email, role }. No name, tenant, password hash or permissions.

| Request | Current response | Required consumer behavior |
|---|---|---|
| POST login with { email, password } | 200 data { accessToken, tokenType: 'Bearer', expiresIn, user }. No refresh cookie. | Require a nonempty token and user. Keep access in tenant-scoped memory only. |
| GET me with Bearer | 200 data { id, email, role } | apiClient unwraps data. Normalize to { user: profile } in the frontend service before AuthContext reads data.user. |
| POST register with { email, password } | Route exists. Disabled provisioning gives 500 AUTH_CONFIGURATION_ERROR. Only mock tests demonstrate 201 data { user }. | Keep sign-up disabled. Never send name, tenantId or role under this HTTP schema. |
| POST refresh and POST logout | No routes at this revision | Keep registry entries off. Proposed service mapping below. |

Godson should match normalizeEmail for both validators. Registration currently
accepts undotted domains and login checks length only. Do not trim passwords.
A trusted registrationPolicy({ tenantId, email, name }) must approve eligibility
and return { allowed: true, name } before writes. Name is optional only at the
service boundary. Decide whether an invite supplies it or the HTTP schema changes.

The middleware calls authenticateAccessToken({ accessToken, tenantId: req.tenant.id }).
Its frozen req.auth contains only userId, sessionId, tenantId, current role and
tokenId from jti. requireRole uses exact strings. Wrong login and unknown account
share 401 AUTH_INVALID_CREDENTIALS. Bearer rejection becomes 401 UNAUTHORIZED.
A suspended identity may give 403 AUTH_USER_INACTIVE at login. Keep 403 distinct
from expired authentication. Suspended tenant resolution gives 403 TENANT_INACTIVE.
See the [service codes](AUTH_RBAC_SERVICE_CONTRACT.md#service-failures).

## Proposed HTTP handoff after transport approval

In Godson’s controllers create a request-local helper. The two callbacks implement
the approved HTTP policy. They are required and must complete before sending JSON.
Use only the return value as data. Do not log the grant or callbacks.

```js
const { createSessionHandoff } = require('../modules/auth/session-handoff');
const { authService } = appRuntime.getTenantContainer();
const session = createSessionHandoff(authService, writeRefresh, clearRefresh);
const tenantId = req.tenant.id;
// Separate handlers, each after its own validation and CSRF checks
const loginData = await session.login({ tenantId, email, password });
const refreshData = await session.refresh(tenantId, refreshCookie);
const logoutData = await session.logout(tenantId, req.auth);
```

login and refresh call writeRefresh(rawToken, absoluteExpiryDate). Refresh invokes
refreshSession({ tenantId, refreshToken }) and returns only accessToken, tokenType
and expiresIn. Preserve the absolute deadline. Reject replay or expiry with a
generic 401. Never retry the old credential. A lost race must not overwrite a
winner’s cookie. Logout calls logoutSession({ tenantId, userId, sessionId }) with
verified owner, then clearRefresh() and returns { loggedOut: true }. Decide
expired-access logout and repeated logout before launch. No cookie-only logout
is supported. Losing a successful rotation response requires reauthentication.

Recommend Secure, HttpOnly, host-only cookies without Domain, Path=/api/v1/auth,
SameSite=Strict when deployment permits, and expiry no later than the session
deadline. Clear with matching scope and Max-Age=0. A __Host- prefix instead
requires Path=/ and no Domain. Require a separate API hostname per tenant.
Sibling subdomains can be same-site. Check exact tenant-bound Origin and a
session-bound CSRF header for cookie mutations, including logout. Protect login
against login CSRF. For credentialed CORS allow only the approved frontend
origin with credentials, never a wildcard. Require approval before SameSite=None.
Nitesh’s apiClient already uses credentials include. Never expose the refresh
credential to JavaScript.

## Delivery failures

Validate the grant before writing. A writer exception after login or rotation
produces AUTH_DELIVERY_FAILED (503) without the exception or credential. Require a
fresh sign-in. Discard any staged Set-Cookie header before sending the error.
A committed session can remain valid until expiry. Never decode an unverified
token or restore a consumed digest. If cleanup becomes mandatory, agree a private
grant-bound revocation callback with the service owner and test it against
concurrent rotation before changing the API.

Repeated logout of a revoked session rejects before clearing. If revocation
succeeds and clearing fails, the helper returns loggedOut true and cookieCleared
false. Retry cookie cleanup independently. A stale cookie cannot refresh.

## Frontend coordination (previous review, no new browser run)

All four auth registry entries remain disabled. After approval, preserve slug and
session-generation checks, cancel stale requests and coalesce concurrent refreshes.
On eligible 401 try one refresh and one retry. Terminal failure clears only the
matching generation. A 403 denies the action without a refresh loop. Snapshot
the bearer for the logout request before clearing state immediately. Current
AuthContext clears the token first, so a later server call may lack authorization.
Ignore late completions after logout or a tenant change. Deny unapproved live
permissions. Test these transitions against real cookies before enabling live mode.
