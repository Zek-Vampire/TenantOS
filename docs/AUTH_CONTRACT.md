# TenantOS Authentication Contract (PLANNED / NOT IMPLEMENTED)

**Status: PLANNED / NOT IMPLEMENTED.**

No authentication routes are registered in the backend. No JWT library,
password hashing library, session store, or user model has been added. Requests
to any `/api/v1/auth/*` path currently return 404 `NOT_FOUND`.

This document defines the proposed contract for a future authentication
milestone. It does not describe current behavior. Nothing here may be treated
as an implemented API until the routes exist, have tests, and this header is
updated.

---

## 1. Shared rules for all planned authentication endpoints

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
- Error codes below are proposed and must be confirmed by the team before
  implementation.

---

## 2. Planned endpoints

### 2.1 `POST /api/v1/auth/register`

- Status: **PLANNED / NOT IMPLEMENTED**
- Purpose: create a user account inside the tenant identified by the request
  hostname.
- Authentication requirement: none (public endpoint).
- Tenant resolution requirement: required. The tenant comes from the `Host`
  header. The server derives the tenant ID from the master database record for
  that slug. A body field, header, or query parameter cannot select the tenant.
- Rate limiter: `rateLimiters.auth` (planned) plus the global limiter.
- Request body (proposed):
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
- Expected error responses:
  - 400 `VALIDATION_ERROR`: missing, wrong type, too short/long, invalid
    email, or unknown field.
  - 400/403/404 tenant hostname and tenant errors listed in section 1.
  - 409 `ACCOUNT_EXISTS` (proposed): the email already exists in this tenant.
    The message must stay generic and must not confirm other tenants' accounts.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 `TENANT_REPOSITORY_FAILURE` / `TENANT_CONTAINER_UNAVAILABLE` when the
    database is unavailable.
  - 500 `INTERNAL_ERROR` on unexpected failures.

### 2.2 `POST /api/v1/auth/login`

- Status: **PLANNED / NOT IMPLEMENTED**
- Purpose: verify email and password for the tenant hostname and issue a
  short-lived access token and a refresh token.
- Authentication requirement: none (public endpoint).
- Tenant resolution requirement: required. The server looks up the user
  membership inside the tenant derived from the `Host` header.
- Rate limiter: `rateLimiters.auth` (planned) plus the global limiter. Failure
  responses and rate-limit responses must be identical for known and unknown
  emails so the endpoint cannot be used to find accounts.
- Request body (proposed):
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
      "expiresIn": 900,
      "user": {
        "id": "user-id",
        "email": "person@example.com",
        "role": "member"
      }
    }
  }
  ```
  The refresh token is delivered in an `HttpOnly`, `Secure`, `SameSite`
  cookie (proposed name `tenantos_refresh`, path `/api/v1/auth`), not in the
  JSON body.
- Expected error responses:
  - 400 `VALIDATION_ERROR`: invalid body.
  - 401 `INVALID_CREDENTIALS` (proposed): wrong email or password. The same
    code and message are used for both cases. No account existence detail.
  - 400/403/404 tenant hostname and tenant errors listed in section 1.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 `TENANT_REPOSITORY_FAILURE` / `TENANT_CONTAINER_UNAVAILABLE`.
  - 500 `INTERNAL_ERROR`.

### 2.3 `POST /api/v1/auth/refresh`

- Status: **PLANNED / NOT IMPLEMENTED**
- Purpose: rotate the refresh session and issue a new access token.
- Authentication requirement: valid refresh token from the `HttpOnly` cookie.
  No access token is required for this endpoint. The refresh token must be
  revoked/rotated on use.
- Tenant resolution requirement: required. The refresh session is bound to a
  tenant ID. The tenant ID from the hostname must match the session tenant ID;
  otherwise return 401 `INVALID_REFRESH_TOKEN` (proposed) without details.
- Rate limiter: `rateLimiters.auth` (planned) plus the global limiter.
- Request body: none (or `{}`). Unknown body fields rejected if a body is sent.
- Success response: HTTP 200
  ```json
  {
    "success": true,
    "data": {
      "accessToken": "<jwt>",
      "tokenType": "Bearer",
      "expiresIn": 900
    }
  }
  ```
  A new refresh cookie replaces the old one.
- Expected error responses:
  - 401 `INVALID_REFRESH_TOKEN` (proposed): missing, expired, revoked, or
    tenant-mismatched refresh token.
  - 400/403/404 tenant hostname and tenant errors listed in section 1.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 `TENANT_REPOSITORY_FAILURE` / `TENANT_CONTAINER_UNAVAILABLE`.
  - 500 `INTERNAL_ERROR`.

### 2.4 `POST /api/v1/auth/logout`

- Status: **PLANNED / NOT IMPLEMENTED**
- Purpose: revoke the current refresh session and clear the refresh cookie.
- Authentication requirement: valid access token in
  `Authorization: Bearer <accessToken>` (proposed) and/or a valid refresh
  cookie. The access token identifies the user and session.
- Tenant resolution requirement: required. The token session must belong to
  the tenant identified by the `Host` header.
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
  The refresh cookie is cleared with an expired `Set-Cookie` header. Logout is
  idempotent: an already-revoked session still returns the same success body
  when authentication succeeds.
- Expected error responses:
  - 401 `UNAUTHORIZED` (proposed): missing, invalid, or expired access token.
  - 400/403/404 tenant hostname and tenant errors listed in section 1.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 dependency errors.
  - 500 `INTERNAL_ERROR`.

### 2.5 `GET /api/v1/auth/me`

- Status: **PLANNED / NOT IMPLEMENTED**
- Purpose: return the authenticated user's profile and tenant context.
- Authentication requirement: valid access token in
  `Authorization: Bearer <accessToken>` (proposed).
- Tenant resolution requirement: required. The authenticated user must belong
  to the tenant derived from the `Host` header. A valid token for tenant A
  must not work on tenant B's hostname.
- Rate limiter: `rateLimiters.read` or `rateLimiters.auth` (planned; whichever
  the team confirms; default proposal is `rateLimiters.auth`) plus the global
  limiter.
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
- Expected error responses:
  - 401 `UNAUTHORIZED` (proposed): missing, invalid, or expired token.
  - 403 `ACCOUNT_DISABLED` (proposed): user account is disabled.
  - 400/403/404 tenant hostname and tenant errors listed in section 1.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 dependency errors.
  - 500 `INTERNAL_ERROR`.

---

## 3. Future authenticated request context contract

When authentication is implemented, the authentication middleware (not route
handlers and not the client) will build one immutable object:

```js
req.auth = Object.freeze({
  userId: 'user-id',
  sessionId: 'session-id',
  tenantId: 'tenant-id', // from the verified tenant record, never from the client
  role: 'member',        // loaded from the server-side membership record
  tokenId: 'jti-or-session-id',
});
```

Trust rules:

- `req.auth` is set only by the authentication middleware after it verifies the
  access token and the server-side session/membership.
- The tenant is always derived from the hostname through
  `tenantResolution` and the master database. Client-supplied values such as
  `X-Tenant-Id`, `tenantId` in the body, `role`, `isAdmin`, or query
  parameters are ignored and rejected by validation if they are unknown
  fields.
- The access token (JWT) identifies the user and session (`sub`, `sid`, `iat`,
  `exp`, `iss`, `aud`). Role and tenant membership are read from the database
  for the pair (verified user, hostname tenant). A role or tenant claim in the
  token is not trusted as the source of authority; if claims are included they
  must be checked against the database record.
- A token issued for one tenant must not authenticate on another tenant's
  hostname. Return 401 or 403 with no tenant details.
- Routes must fail closed: if `req.auth` is missing, deny the request. Do not
  default to a guest role or a default tenant.
- Authorization checks for RBAC belong in a separate middleware that reads
  `req.auth.role` from the server-side record.

---

## 4. Rate limiter behavior for authentication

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

## 5. Implementation checklist (not started)

- [ ] Choose and approve password hashing library and JWT library.
- [ ] Define user and session schemas in the database layer (owner: Rojin).
- [ ] Implement auth service and validation schemas (owner: Siddharth/Godson).
- [ ] Add auth middleware that builds `req.auth` (owner: Godson).
- [ ] Register `/api/v1/auth` routes with `rateLimiters.auth`.
- [ ] Add tests for every endpoint, including tenant mismatch and generic
      error behavior.
- [ ] Update `docs/API_CONTRACT.md` to move these endpoints out of the planned
      section.
