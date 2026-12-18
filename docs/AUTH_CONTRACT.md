# TenantOS Authentication Contract (Hybrid Identity Architecture)

**Status: PARTIAL / NOT IMPLEMENTED.**

Implemented today:

- Authentication request validators (`backend/src/validators/auth.validators.js`).
- Role authorization middleware `requireRole()` (`backend/src/middleware/authorization.middleware.js`).
- Tenant resolution and verified `req.tenant` (`backend/src/middleware/tenant-resolution.middleware.js`).

Not implemented today:

- Authentication middleware that builds `req.auth`.
- JWT creation or verification.
- Password hashing and credential verification.
- Authentication services.
- Session and revocation models or storage.
- `/api/v1/auth/*` routes.

No authentication routes are registered in the backend. No JWT library,
password hashing library, session store, or user model has been added. Requests
to any `/api/v1/auth/*` path currently return 404 `NOT_FOUND`.

This document defines the approved architecture and the proposed contract for a
future authentication milestone. It does not describe current endpoint
behavior. Nothing here may be treated as an implemented API until the routes
exist, have tests, and this header is updated.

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

## 3. Proposed authentication service interface

**Status: PROPOSED — requires confirmation from Member 2.**

Member 1's authentication middleware will call one authentication service
method:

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

The service must independently enforce tenant-scoped session and membership
lookup. It must verify the token, load the session and membership from the
tenant database for `tenantId`, and check account status.

### 3.1 Middleware requirements

Member 1's middleware must:

- Require a verified `req.tenant`.
- Pass `req.tenant.id` to the service as `tenantId`.
- Validate the returned principal fields.
- Require `result.tenantId === req.tenant.id`.
- Create a new frozen `req.auth` containing exactly the five documented fields:
  `userId`, `sessionId`, `tenantId`, `role`, `tokenId`.
- Never trust client-provided tenant or role values.
- Never decode or verify JWTs itself.
- Never access MongoDB directly.

The middleware must fail closed. If `req.tenant` is missing, if the service
fails, or if any principal field is missing or invalid, the request is denied.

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

- Status: **PLANNED / NOT IMPLEMENTED**
- Purpose: create a global user account and a tenant membership for the tenant
  identified by the request hostname. User identity is global in the master
  database. Membership is tenant-specific in the tenant database.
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
  at registration is chosen by server policy, never by the request body. The
  example role `"member"` is illustrative only. Formal role names and role
  assignment policy require team agreement (section 9).
- Expected error responses:
  - 400 `VALIDATION_ERROR`: missing, wrong type, too short/long, invalid
    email, or unknown field.
  - 400/403/404 tenant hostname and tenant errors listed in section 5.
  - 409 `ACCOUNT_EXISTS` (proposed): duplicate global account or existing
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

- Status: **PLANNED / NOT IMPLEMENTED**
- Purpose: verify email and password against the global user identity in the
  master database for the tenant hostname, then issue an access token and a
  refresh token.
- Authentication requirement: none (public endpoint).
- Tenant resolution requirement: required. Credentials are verified against
  the global user identity in the master database. The user's membership and
  role are then checked in the tenant database identified by verified
  `req.tenant.id`. A global account without membership in the requested tenant
  must not authenticate there.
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
      "expiresIn": "<illustrative-seconds>",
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
- Expected error responses:
  - 400 `VALIDATION_ERROR`: invalid body.
  - 401 `INVALID_CREDENTIALS` (proposed): wrong email or password. The same
    code and message are used for both cases. No account existence detail.
  - 400/403/404 tenant hostname and tenant errors listed in section 5.
  - 429 `TOO_MANY_REQUESTS`.
  - 503 `TENANT_REPOSITORY_FAILURE` / `TENANT_CONTAINER_UNAVAILABLE`.
  - 500 `INTERNAL_ERROR`.

### 6.3 `POST /api/v1/auth/refresh`

- Status: **PLANNED / NOT IMPLEMENTED**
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

### 6.4 `POST /api/v1/auth/logout`

- Status: **PLANNED / NOT IMPLEMENTED**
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

### 6.5 `GET /api/v1/auth/me`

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

- JWT claims and signing algorithm.
- Signing-key storage and rotation.
- Issuer, audience, and token expiry, including the access-token lifetime and
  `expiresIn` value.
- Refresh-token strategy and rotation.
- Refresh cookie versus other transport.
- Exact source of `tokenId`.
- Global user uniqueness rule (for example email normalization and uniqueness).
- Registration behavior for an existing global account or an existing tenant
  membership.
- Formal role names and role assignment policy, including any role hierarchy.
- User account disablement behavior.
- Session expiry and revocation details.
- Exact repository and service method names.
- Authentication-related environment variable names.
- Whether auth service availability changes readiness.
- The proposed `authService.authenticateAccessToken` interface and its result
  shape (requires Member 2 confirmation).
- Proposed error codes `ACCOUNT_EXISTS`, `INVALID_CREDENTIALS`, and
  `ACCOUNT_DISABLED`, and their exact messages.
- Logout credential requirement and logout flow (access token, refresh token,
  or both).
- Logout idempotency behavior for already-revoked sessions.

---

## 10. Implementation checklist (partially complete)

- [x] Implement authentication request validators (Member 1).
- [x] Implement `requireRole()` authorization middleware (Member 1).
- [ ] Agree on all open decisions in section 9.
- [ ] Choose and approve password hashing library and JWT library.
- [ ] Define global user schema and repository (Member 4).
- [ ] Define tenant membership, role, session, and revocation schemas and
      repositories (Member 4).
- [ ] Implement auth services and JWT/password/session logic (Member 2).
- [ ] Confirm the `authService.authenticateAccessToken` interface (Member 2).
- [ ] Implement auth middleware that builds `req.auth` (Member 1).
- [ ] Register `/api/v1/auth` routes with `rateLimiters.auth`.
- [ ] Add tests for every endpoint, including tenant mismatch and generic
      error behavior.
- [ ] Update `docs/API_CONTRACT.md` to move these endpoints out of the planned
      section.
