# Express integration for authentication

Compared [middleware](https://github.com/Zek-Vampire/TenantOS/blob/0046b1602b6263ff793fef261b31c8f23441a50a/backend/src/middleware/auth.middleware.js)
and [contract](https://github.com/Zek-Vampire/TenantOS/blob/0046b1602b6263ff793fef261b31c8f23441a50a/docs/AUTH_CONTRACT.md)
at Godson 0046b16. The document's opening implementation list lags the middleware
source. The isolated assembly exercised the real middleware with repository doubles. Routes and end-to-end behavior remain pending.

## Composition and request order

Siddharth's createServices(repositories) returns tenantService, brandingService and
tenantConfigService. The internal tenant service supports getTenantBySlug,
getActiveTenant and getPublicTenantContext. createDatabaseHooks builds a frozen
container exposing active and public lookups, getTenantBranding, tenantConfigService
and resolveTenantDatabase(slug). Configured auth adds authService before freezing the container.
Do not expose raw database assignments through the principal.

The private auth resolver uses master.tenantRepository.findById({ tenantId })
and checks active status, exact ID and private assignment before binding models. Never use mutable global
current-tenant state or interpret the ID as a slug.

1. Godson resolves the active tenant before auth. Only the verified frozen
   req.tenant with an own nonblank data property id is authoritative. Ignore body,
   query, browser grants and unverified headers for scope.
2. Middleware extracts Bearer credentials and calls the shared service.

```js
const { authService } = appRuntime.getTenantContainer();
const principal = await authService.authenticateAccessToken({
  accessToken,
  tenantId: req.tenant.id,
});
// Exactly { userId, sessionId, tenantId, role, tokenId }
```

3. All five own data properties must be nonblank strings, with matching tenantId.
   No extras, symbols, getters, credentials or database details. Middleware freezes
   a fresh req.auth. Godson's requireRole uses its current role. The tokenId
   source is jti. The old roles/permissions principal is incompatible.

## Controller handoff

Godson owns validation, routes, controllers, middleware, authorization, cookie
creation and clearing, CSRF policy and HTTP serialization. Siddharth owns
[service logic](AUTH_RBAC_SERVICE_CONTRACT.md), hashing, signing, verification,
session orchestration, rotation, revocation and safe projections.

| /api/v1/auth operation | Proposed mapping with verified tenantId |
|---|---|
| POST register | registerUser with email, password and optional name approved by policy. Return user only. Blocked on policy and validator changes. |
| POST login | login with email and password. Set refresh cookie, return accessToken, tokenType, expiresIn and user. |
| POST refresh | refreshSession with cookie value, empty body. Replace cookie only on success. Return accessToken, tokenType and expiresIn. |
| POST logout | logoutSession with req.auth.userId and req.auth.sessionId. Clear cookie after success. Agree how to log out after access expiry. |
| GET me | getCurrentUser with req.auth.userId. Add only verified public tenant id, slug and name. |

Never serialize the raw service token bundle. Agree cookie path, Secure, HttpOnly,
SameSite, expiry and CSRF controls with Godson. His register schema only declares
email and password, and allows domains without a dot. Align name and email rules
with the database before launch. Both password schemas specify 8–128. Confirm
password whitespace preservation. Use the shared normalizeEmail helper on both
paths. Allow only email, password and optionally name on register. Do not accept
tenantId or role from the body. See [hybrid persistence](AUTH_DATABASE_CONTRACT.md).

## Failures

Middleware collapses rejected credentials (including inactive-user 403) and invalid
principals to 401 UNAUTHORIZED with “Authentication required”. Only same-class,
branded ServiceError instances with integer status >= 500 pass through that catch.
Share the error module. Missing service wiring is SERVICE_CONFIGURATION_ERROR.
Use the same generic 401 for unknown login email, wrong password, token and session
failures in controllers. Suppress inactive-account detail on login pending agreement.
Do not forward internal AUTH_* codes through toJSON unchanged for these cases.
Keep TENANT_INACTIVE (403) before auth and FORBIDDEN (403) for role denial.
Agree registration conflict disclosure and safe 5xx mappings before publishing.
