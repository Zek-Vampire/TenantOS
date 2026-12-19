# Express authentication integration

Verified Godson 0046b16 against the composed service in an isolated assembly.
The real registry and Bearer middleware accepted a live MongoDB-backed principal.
Registration, login, refresh, logout and me HTTP endpoints remain controller work.

## Runtime

Use backend/src/start.js for both production and development. The environment
module loads dotenv before loadBackendConfig validates the secrets. Production
requires both auth secrets. The lifecycle connects master, creates the provider
and one frozen container, then marks readiness. The container exposes tenantService,
brandingService, tenantConfigService, resolveTenantDatabase and authService.
Use the [compatibility patch](../backend/integration/patches/godson.patch)
to guard the older server CLI, fix null-package handling and align error tests.

Run hostname resolution, requireTenant and registryTenantResolution before
authentication. Only frozen req.tenant.id establishes scope. Ignore browser role,
query, body and header claims about tenant authority. Keep the existing call

```js
const { authService } = appRuntime.getTenantContainer();
const principal = await authService.authenticateAccessToken({
  accessToken, tenantId: req.tenant.id,
});
// Exactly { userId, sessionId, tenantId, role, tokenId }
```

All five fields are nonblank strings. Middleware rejects extra keys or a foreign
tenant and freezes req.auth. The current active membership supplies a single
role for requireRole. The signed jti supplies tokenId. Verify JWT signature,
session ownership and expiry, global account and membership on each request.

## Controller mapping

Use tenantId from req.tenant.id throughout. Authentication validators currently
allow only email and password on register and login. Reject unknown fields.
Use normalizeEmail from src/modules/auth/validation.js for both paths. Trim,
lowercase, cap at 254, require one @ and a dotted domain without empty labels.
Password is 8–128 UTF-16 units, well-formed and not all whitespace. Preserve it
exactly. The service accepts optional name, but the HTTP body does not. An
approved policy must provide the final name or the team must approve extending
the validator. Never derive membership eligibility from email alone.

| Method and path under /api/v1/auth | Service input | HTTP result |
|---|---|---|
| POST register | registerUser({ tenantId, email, password }) | Keep closed. On future approval return user only. |
| POST login | login({ tenantId, email, password }) | Set refresh cookie. Return accessToken, tokenType, expiresIn and user. |
| POST refresh | refreshSession({ tenantId, refreshToken }) from cookie, empty body | Replace cookie only on successful rotation. Return accessToken, tokenType and expiresIn. |
| POST logout | logoutSession({ tenantId, userId, sessionId }) using req.auth | Clear cookie after revocation. Return loggedOut. |
| GET me | getCurrentUser({ tenantId, userId }) using req.auth | Return id, email, role and only approved public tenant fields. |

Never serialize a token bundle wholesale. Godson owns cookie scope, Secure,
HttpOnly, SameSite, expiry, CSRF and clearing. Confirm how logout after access
expiry and repeated logout should behave. The current service rejects revocation
of an already revoked session.

## Error boundary

Use Siddharth's src/utils/service-error.js once. Both instanceof and the global
brand matter. Use internalMessage for private diagnostics. Error.message and
toJSON() stay safe. Keep { success: false, error: { code, message } }.

- Return generic 401 UNAUTHORIZED with “Authentication required” for incorrect
  credentials, absent membership, inactive login, bad JWT, revoked/missing session
  or tenant mismatch. Bearer middleware already collapses these failures.
- Preserve TENANT_INACTIVE 403 during tenant resolution and FORBIDDEN 403 for
  role denial. Keep AUTH_USER_EXISTS 409 private until disclosure is approved.
- Pass branded AUTH_CONFIGURATION_ERROR 500 and AUTH_REPOSITORY_FAILURE 503
  through the central handler with “Authentication unavailable”. Never forward
  causes, private assignments or credential material.
