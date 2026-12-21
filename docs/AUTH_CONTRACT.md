# TenantOS Authentication Contract (Hybrid Identity Architecture)

**Status: PARTIAL / IMPLEMENTED.**

The authentication middleware, JWT creation/verification, password hashing,
credential verification, authentication services, session logic, and auth routes
are implemented. The following items remain unimplemented or unresolved:

- Refresh-token transport (`/api/v1/auth/refresh` and `/api/v1/auth/logout` routes not mounted).
- Canonical role names and role assignment policy (section 9).
- Permission model and role hierarchy (section 9).
- JWT signing-key storage and rotation.
- Global user uniqueness rule.

Implemented:

- Authentication request validators (`backend/src/validators/auth.validators.js`).
- Authentication middleware that builds frozen `req.auth` (`backend/src/middleware/auth.middleware.js`).
- JWT creation and verification (`backend/src/modules/auth/access.js`).
- Password hashing and credential verification (`backend/src/modules/auth/password.js`).
- Authentication business services (`backend/src/modules/auth/auth.service.js`).
- Auth composition (`composeAuth(storage, config)` at `backend/src/modules/auth/index.js`).
- Role authorization middleware `requireRole()` (`backend/src/middleware/authorization.middleware.js`).
- Central role definitions (`backend/src/modules/auth/roles.js`; provisional — see section 9).
- Tenant resolution and verified `req.tenant` (`backend/src/middleware/tenant-resolution.middleware.js`).
- Auth routes: `POST /api/v1/auth/login`, `POST /api/v1/auth/register`, `GET /api/v1/auth/me` (`backend/src/routes/auth.routes.js`).

Authentication routes are registered in the backend. Requests to
`/api/v1/auth/login`, `/api/v1/auth/register`, and `/api/v1/auth/me` are handled.
Requests to `/api/v1/auth/refresh` and `/api/v1/auth/logout` return 404 `NOT_FOUND`
because those routes are not mounted.

---

## 1. Approved Hybrid Identity Architecture

TenantOS uses a **Hybrid Identity Architecture**:

1. Global user identity is stored centrally in the master database.
2. Tenant-specific membership records are stored in each tenant database.
3. Tenant-specific roles are stored with tenant membership.
4. Tenant-specific sessions and revocation records are stored in the
   corresponding tenant database.
5. One global user may belong to multiple tenants.
6. The same user may have different roles in different tenants.
7. Sessions must be tenant-scoped.
8. A session created for one tenant must never authenticate a request for
   another tenant.
9. The verified `req.tenant.id` is the only source of tenant identity for
   request authentication.

Consequences:

- A user account is global. Membership, role, session, and revocation data are
  tenant-local.
- A valid token or session for tenant A must be rejected on tenant B's
  hostname, even when the same global user belongs to both tenants.
- The tenant is always derived from the verified `req.tenant` record. Client
  input never selects the tenant for authentication.

---

## 2. Member responsibilities

| Member | Responsibility |
|--------|----------------|
| Member 1 | Express authentication middleware; authorization middleware; Bearer-token extraction and request validation; tenant-JWT/session binding; creation of the trusted `req.auth` principal. |
| Member 2 | JWT creation and verification; password hashing and credential verification; authentication business services; session creation, expiry, revocation and refresh logic; account status and tenant membership checks. |
| Member 4 | Global user schema and repository; tenant membership and role schema/repository; tenant-specific session and revocation storage; tenant database integration and indexes. |

---

## 3. Implemented authentication service interface

Member 1's authentication middleware calls the authentication service method:

```js
authService.authenticateAccessToken({
  accessToken,
  tenantId,
})
```

Expected result:

```js
{
  userId: 'nonempty string',
  sessionId: 'nonempty string',
  tenantId: 'nonempty string',
  role: 'nonempty string',
  tokenId: 'nonempty string',
}
```

The service independently enforces tenant-scoped session and membership
lookup. It verifies the token, loads the session and membership from the
tenant database for `tenantId`, and checks account status. Role is fetched
fresh from the tenant membership record on every call; it is not embedded in
the JWT and is not trusted from token claims.

### 3.1 Middleware requirements

Member 1's middleware:

- Requires a verified `req.tenant`.
- Passes `req.tenant.id` to the service as `tenantId`.
- Validates the returned principal fields.
- Requires `result.tenantId === req.tenant.id`.
- Creates a new frozen `req.auth` containing exactly the five documented fields:
  `userId`, `sessionId`, `tenantId`, `role`, `tokenId`.
- Never trusts client-provided tenant or role values.
- Never decodes or verifies JWTs itself.
- Never accesses MongoDB directly.

The middleware fails closed. If `req.tenant` is missing, if the service
fails, or if any principal field is missing or invalid, the request is denied.

Role definitions are exported from `backend/src/modules/auth/roles.js` as
`OWNER`, `ADMIN`, and `MEMBER`. These are provisional application-level
definitions pending team agreement (section 9).

---

## 4. Error contract

Approved error responses for authentication and authorization:

| HTTP | `error.code` | `error.message` | When |
|------|--------------|-----------------|------|
| 401 | `UNAUTHORIZED` | `Authentication required` | Missing, invalid, or expired credentials; missing, revoked, or cross-tenant session or token |
| 403 | `FORBIDDEN` | `Forbidden` | Authenticated principal lacks the required role |
| 403 | `TENANT_INACTIVE` | `Tenant is not active` | Tenant exists but status is not `active` |

Rules:

- Cross-tenant token or session rejection returns 401 `UNAUTHORIZED` with
  message `Authentication required`.
- Keep invalid signature, expiry, missing session, revoked session, and
  cross-tenant token responses generic. Do not reveal which check failed.
- `FORBIDDEN` is already used by the implemented `requireRole()` middleware.
- Do not invent exact messages for unapproved error codes. Other codes in this
  document are marked proposed and need team agreement.

### 4.1 ServiceError contract

All errors thrown by auth and tenant services are instances of `ServiceError`
(`backend/src/utils/service-error.js`). Each error carries:

| Field | Semantics | Serialized to client? |
|-------|-----------|----------------------|
| `code` | Machine-readable error code | Yes |
| `statusCode` | HTTP status code | Yes |
| `message` | Public-safe message for legacy 4xx codes (`INVALID_TENANT_SLUG`, `TENANT_NOT_FOUND`, `TENANT_INACTIVE`); internal diagnostic otherwise | Yes only when safe |
| `publicMessage` | Explicit public-safe message | Yes |
| `internalMessage` | Private diagnostic details | No |
| `cause` | Original wrapped error | No |

The centralized error handler (`backend/src/middleware/error.middleware.js`):

- Sends `error.code` and a safe `error.message` in every response.
- For trusted `ServiceError` instances, uses `getPublicMessage()` (which
  returns `publicMessage` or a fixed fallback based on `statusCode`).
- Never sends `error.stack`, `internalMessage`, `cause`, or any database
  credentials/connection strings to clients in any environment.
- Adds `error.stack` only in development, never for validation errors.
- Redacts 5xx log lines (`backend/src/utils/log-redaction.js`).

---

## 5. Shared rules for planned authentication endpoints

- Base path: `/api/v1/auth`
- Response envelopes follow `docs/API_CONTRACT.md`:
  - success: `{ "success": true, "data": ... }`
  - error: `{ "success": false, "error": { "code": "...", "message": "..." } }`
- Request bodies are JSON, maximum 10 kb, and rejected with 400
  `VALIDATION_ERROR` when invalid. Unknown fields are rejected.
- Tenant resolution: every endpoint requires a tenant hostname, for example
  `acme.tenantos.local`. The tenant slug comes only from the `Host` header.
  `X-Tenant-Slug`, query parameters, request bodies, and client headers never
  choose the tenant. The server loads the tenant from the master database and
  requires status `active` (same rules as `GET /api/v1/tenant`).
- Hostname errors are the existing ones: 400 `TENANT_REQUIRED`,
  `INVALID_HOSTNAME`, `UNSUPPORTED_DOMAIN`, `MISSING_HOSTNAME`; 403
  `RESERVED_SUBDOMAIN`; 404 `TENANT_NOT_FOUND`; 403 `TENANT_INACTIVE`; 503
  `TENANT_CONTAINER_UNAVAILABLE` or `TENANT_REPOSITORY_FAILURE`.
- Rate limiter: the planned `auth` limiter (`rateLimiters.auth`, default 20
  requests per 15 minutes per client IP) will be mounted **once** on the
  `/api/v1/auth` router, before the route handlers. The global limiter also
  applies. A 429 response uses the shared generic body:

  ```json
  {
    "success": false,
    "error": {
      "code": "TOO_MANY_REQUESTS",
      "message": "Too many requests, please try again later"
    }
  }
  ```

  Rate-limit behavior must never reveal whether an account, email, or tenant
  exists. The same status and body are used for known and unknown accounts.
- Client IP for rate limiting comes from `req.ip` with the configured
  `TRUST_PROXY` policy. See `docs/API_CONTRACT.md` §1.7.
- Password values are never logged, echoed in errors, or included in
  responses.
- Error codes marked proposed below must be confirmed by the team before
  implementation.

---

## 6. Planned endpoints

### 6.1 `POST /api/v1/auth/register`

- Status: **IMPLEMENTED** (`backend/src/routes/auth.routes.js:96-117`).
- Purpose: create a global user account and a tenant membership for the tenant
  identified by the request hostname. User identity is global in the master
  database. Membership is tenant-specific in the tenant database.
- Authentication requirement: none (public endpoint).
- Tenant resolution requirement: required. The tenant comes from the `Host`
  header. The server derives the tenant ID from the master database record for
  that slug. A body field, header, or query parameter cannot select the tenant.
- Rate limiter: `rateLimiters.auth` plus the global limiter (mounted once at
  router level in `backend/src/routes/auth.routes.js:13`).
- Request body (implemented):
  ```json
  {
    "email": "person@example.com",
    "password": "at-least-8-characters"
  }
  ```
  Validation: `email` required string, length 3–254, email format pattern;
  `password` required string, length 8–128. Unknown fields are rejected.
- Success response: HTTP 201
  ```json
  {
    "success": true,
    "data": {
      "user": {
        "id": "user-id",
        "email": "person@example.com",
        "role": "member"
      }
    }
  }
  ```
  No token is returned by register; the client uses login. The role assigned
  at registration is chosen by server policy, never by the request body.
  Registration currently assigns role `'member'` server-side
  (`backend/src/modules/auth/auth.service.js:77`). Formal role names and role
  assignment policy require team agreement (section 9).
- Expected error responses:
  - 400 `VALIDATION_ERROR`: missing, wrong type, too short/long, invalid
    email, or unknown field.
  - 400/403/404 tenant hostname and tenant errors listed in section 5.
  - 409 `AUTH_USER_EXISTS` (proposed): duplicate global account or existing
    tenant membership. The message must stay generic and must not confirm
    other tenants' accounts. How registration handles an existing global
    account or an existing tenant membership requires team agreement
    (section 9). Do not assume that registration rejects the account, creates
    a new tenant membership, or follows another flow.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 `TENANT_REPOSITORY_FAILURE` / `TENANT_CONTAINER_UNAVAILABLE` when the
    database is unavailable.
  - 500 `INTERNAL_ERROR` on unexpected failures.

### 6.2 `POST /api/v1/auth/login`

- Status: **IMPLEMENTED** (`backend/src/routes/auth.routes.js:51-75`).
- Purpose: verify email and password against the global user identity in the
  master database for the tenant hostname, then issue an access token.
- Authentication requirement: none (public endpoint).
- Tenant resolution requirement: required. Credentials are verified against
  the global user identity in the master database. The user's membership and
  role are then checked in the tenant database identified by verified
  `req.tenant.id`. A global account without membership in the requested tenant
  must not authenticate there.
- Rate limiter: `rateLimiters.auth` plus the global limiter. Failure
  responses and rate-limit responses must be identical for known and unknown
  emails so the endpoint cannot be used to find accounts.
- Request body (implemented):
  ```json
  {
    "email": "person@example.com",
    "password": "at-least-8-characters"
  }
  ```
  Validation: both fields required strings; `email` length 3–254; `password`
  length 8–128; unknown fields rejected.
- Success response: HTTP 200
  ```json
  {
    "success": true,
    "data": {
      "accessToken": "<jwt>",
      "tokenType": "Bearer",
      "expiresIn": "<seconds>",
      "user": {
        "id": "user-id",
        "email": "person@example.com",
        "role": "member"
      }
    }
  }
  ```
  The actual access-token lifetime and `expiresIn` value require team
  agreement (section 9). The example role `"member"` is illustrative only.
  Formal role names and role assignment policy require team agreement
  (section 9). Refresh-token transport is unresolved and requires team
  agreement (section 9). One proposed option, shown for illustration only and
  not approved, is an `HttpOnly`, `Secure`, `SameSite` cookie (illustrative
  name `tenantos_refresh`, path `/api/v1/auth`) instead of a JSON body field.
  Do not treat cookie transport or the cookie name as decided.
  The refresh token is created internally by the service but is not exposed
  in the response body and no cookie is set until the team confirms the
  transport.
- Expected error responses:
  - 400 `VALIDATION_ERROR`: invalid body.
  - 401 `AUTH_TOKEN_INVALID` / `UNAUTHORIZED` (proposed): wrong email or
    password. The same code and message are used for both cases. No account
    existence detail.
  - 400/403/404 tenant hostname and tenant errors listed in section 5.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 `TENANT_REPOSITORY_FAILURE` / `TENANT_CONTAINER_UNAVAILABLE`.
  - 500 `INTERNAL_ERROR`.

### 6.3 `POST /api/v1/auth/refresh`

- Status: **PLANNED / NOT IMPLEMENTED** (route not mounted).
- Purpose: issue a new access token from a valid refresh session. Refresh-token
  rotation is a proposed strategy only and requires team agreement
  (section 9). Do not treat rotation as mandatory or approved.
- Authentication requirement: a valid refresh token. How the client sends the
  refresh token is unresolved and requires team agreement (section 9). The
  illustrative option is an `HttpOnly`, `Secure`, `SameSite` cookie; cookie
  transport is not approved. No access token is required for this endpoint.
  Whether the refresh token is revoked or rotated on use is unresolved
  (section 9).
- Tenant resolution requirement: required. The refresh session is bound to a
  tenant ID. The tenant ID from the hostname must match the session tenant ID;
  otherwise return 401 `UNAUTHORIZED` with message `Authentication required`
  and no details.
- Rate limiter: `rateLimiters.auth` (planned) plus the global limiter.
- Request body: none (or `{}`). Unknown body fields rejected if a body is sent.
- Success response: HTTP 200
  ```json
  {
    "success": true,
    "data": {
      "accessToken": "<jwt>",
      "tokenType": "Bearer",
      "expiresIn": "<illustrative-seconds>"
    }
  }
  ```
  The actual access-token lifetime and `expiresIn` value require team
  agreement (section 9). If cookie transport and rotation are approved, a new
  refresh cookie would replace the old one; both are proposed only.
- Expected error responses:
  - 401 `UNAUTHORIZED` with message `Authentication required`: missing,
    expired, revoked, or tenant-mismatched refresh token.
  - 400/403/404 tenant hostname and tenant errors listed in section 5.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 `TENANT_REPOSITORY_FAILURE` / `TENANT_CONTAINER_UNAVAILABLE`.
  - 500 `INTERNAL_ERROR`.

Note: the `refreshSession` service method exists in
`backend/src/modules/auth/auth.service.js` but no HTTP route calls it. The
route is not mounted and refresh-token transport remains unresolved.

### 6.4 `POST /api/v1/auth/logout`

- Status: **PLANNED / NOT IMPLEMENTED** (route not mounted).
- Purpose: end the current session. The exact logout flow and the credentials
  required for logout are unresolved and require team agreement (section 9).
  Do not assume that logout requires an access token, a refresh token, or
  both.
- Authentication requirement: unresolved and requires team agreement
  (section 9). The team must decide whether logout requires an access token in
  `Authorization: Bearer <accessToken>`, a refresh token, or both. The
  illustrative option of a refresh cookie is not approved.
- Tenant resolution requirement: required. The session used for logout must
  belong to the tenant identified by the `Host` header. A session for another
  tenant is rejected with 401 `UNAUTHORIZED` and message
  `Authentication required`.
- Rate limiter: `rateLimiters.auth` (planned) plus the global limiter.
- Request body: none.
- Success response: HTTP 200
  ```json
  {
    "success": true,
    "data": {
      "loggedOut": true
    }
  }
  ```
  If cookie transport is approved, the refresh cookie would be cleared with an
  expired `Set-Cookie` header; this is proposed only. Idempotent logout is a
  proposed behavior: an already-revoked session would return the same success
  body when authentication succeeds. This behavior requires team agreement
  (section 9). Do not treat it as final.
- Expected error responses:
  - 401 `UNAUTHORIZED` with message `Authentication required`: missing,
    invalid, expired, revoked, or cross-tenant credentials.
  - 400/403/404 tenant hostname and tenant errors listed in section 5.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 dependency errors.
  - 500 `INTERNAL_ERROR`.

Note: the `logoutSession` service method exists in
`backend/src/modules/auth/auth.service.js` but no HTTP route calls it. The
route is not mounted and logout credential requirements remain unresolved.

### 6.5 `GET /api/v1/auth/me`

- Status: **IMPLEMENTED** (`backend/src/routes/auth.routes.js:22-39`).
- Purpose: return the authenticated user's profile and tenant context.
- Authentication requirement: valid access token in
  `Authorization: Bearer <accessToken>`.
- Tenant resolution requirement: required. The authenticated user must belong
  to the tenant derived from the `Host` header. A valid token for tenant A
  must not work on tenant B's hostname.
- Rate limiter: `rateLimiters.auth` plus the global limiter.
- Request body: none.
- Success response: HTTP 200
  ```json
  {
    "success": true,
    "data": {
      "id": "user-id",
      "email": "person@example.com",
      "role": "member",
      "tenant": {
        "id": "tenant-id",
        "slug": "acme",
        "name": "Acme Technologies"
      }
    }
  }
  ```
  The example role `"member"` is illustrative only. Formal role names and role
  assignment policy require team agreement (section 9).
- Expected error responses:
  - 401 `UNAUTHORIZED` with message `Authentication required`: missing,
    invalid, expired, revoked, or cross-tenant token.
  - 403 `ACCOUNT_DISABLED` (proposed): user account is disabled. Exact code,
    message, and behavior require team agreement.
  - 400/403/404 tenant hostname and tenant errors listed in section 5.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 dependency errors.
  - 500 `INTERNAL_ERROR`.

---

## 7. Future authenticated request context contract

When authentication is implemented, the authentication middleware (not route
handlers and not the client) will build one immutable object with exactly five
fields:

```js
req.auth = Object.freeze({
  userId: 'nonempty string',
  sessionId: 'nonempty string',
  tenantId: 'nonempty string', // from the verified req.tenant.id, never from the client
  role: 'nonempty string',     // loaded from the tenant membership record
  tokenId: 'nonempty string',  // exact source requires team agreement
});
```

Trust rules:

- `req.auth` is set only by the authentication middleware after it verifies the
  access token and the tenant-scoped session and membership.
- The tenant is always derived from the hostname through `tenantResolution` and
  the master database. Client-supplied values such as `X-Tenant-Id`,
  `tenantId` in the body, `role`, `isAdmin`, or query parameters are ignored
  and rejected by validation if they are unknown fields.
- The access token (JWT) identifies the user and session. Role and tenant
  membership are read from the tenant database for the pair (verified user,
  verified tenant). A role or tenant claim in the token is not trusted as the
  source of authority; if claims are included they must be checked against the
  database record.
- A token or session issued for one tenant must not authenticate on another
  tenant's hostname. Return 401 `UNAUTHORIZED` with message
  `Authentication required` and no tenant details.
- Routes must fail closed: if `req.auth` is missing, deny the request. Do not
  default to a guest role or a default tenant.
- Authorization checks for RBAC belong in a separate middleware that reads
  `req.auth.role` from the server-side record. `requireRole()` is implemented
  and reads only `req.auth.role`.

---

## 8. Rate limiter behavior for authentication

- The `auth` limiter is created in
  `backend/src/middleware/rate-limit.middleware.js` and is reserved for the
  planned `/api/v1/auth` router. It is not mounted today because the router
  does not exist.
- Mount it once in the future auth router:

  ```js
  router.use(rateLimiters.auth);
  ```

- Do not also mount it on individual auth routes.
- The limiter key is the client IP (`req.ip` with `TRUST_PROXY`). It is not
  keyed by email or tenant. Responses must not differ for existing and
  non-existent accounts.
- Consider adding per-account counters later (for example after login
  failures) as a separate approved change, with the same generic error body.

---

## 9. Decisions requiring team agreement

These items are unresolved. Do not treat any value in this document as final.

- Signing-key storage and rotation.
- Refresh-token strategy and rotation.
- Refresh cookie versus other transport.
- Global user uniqueness rule (for example email normalization and uniqueness).
- Registration behavior for an existing global account or an existing tenant
  membership.
- Formal role names and role assignment policy, including any role hierarchy.
- User account disablement behavior.
- Session expiry and revocation details.
- Authentication-related environment variable names.
- Whether auth service availability changes readiness.
- Proposed error codes `ACCOUNT_EXISTS`, `INVALID_CREDENTIALS`, and
  `ACCOUNT_DISABLED`, and their exact messages.
- Logout credential requirement and logout flow (access token, refresh token,
  or both).
- Logout idempotency behavior for already-revoked sessions.

The following are resolved in the implementation but team agreement on their
values may still be desired:

- JWT claims and signing algorithm: HS256, claims `{ sub, tenantId, sid, jti, iss, aud, iat, exp }`.
- Issuer and audience: configured via `AUTH_JWT_ISSUER` and `AUTH_JWT_AUDIENCE` (defaults `tenantos` and `tenantos-api`).
- Access-token lifetime and `expiresIn` value: configured via `AUTH_ACCESS_TOKEN_TTL`.
- Exact source of `tokenId`: `randomUUID()`.

## 10. Implementation checklist (partially complete)

- [x] Implement authentication request validators (Member 1).
- [x] Implement `requireRole()` authorization middleware (Member 1).
- [x] Implement authentication middleware that builds `req.auth` (Member 1).
- [x] Implement JWT creation and verification (Member 1).
- [x] Implement password hashing and credential verification (Member 1).
- [x] Implement authentication services (Member 1).
- [x] Implement auth composition `composeAuth(storage, config)` (Member 1).
- [x] Implement central role definitions (Member 1; provisional).
- [x] Implement `/api/v1/auth/login` route (Member 1).
- [x] Implement `/api/v1/auth/register` route (Member 1).
- [x] Implement `/api/v1/auth/me` route (Member 1).
- [ ] Mount `/api/v1/auth/refresh` route (transport unresolved — section 9).
- [ ] Mount `/api/v1/auth/logout` route (transport unresolved — section 9).
- [ ] Mount `requireRole()` on production routes (role names unresolved — section 9).
- [x] Add tests for every endpoint, including tenant mismatch and generic
      error behavior.
- [ ] Agree on all open decisions in section 9.
- [ ] Update `docs/API_CONTRACT.md` to move implemented endpoints out of the
      planned section.
