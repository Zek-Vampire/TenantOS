# TenantOS API Contract

Status: current implementation contract for the Express backend in `backend/src`.
This document describes **implemented endpoints only**, plus a clearly separated
section for planned endpoints that do not exist yet.

- Base path: `/api/v1`
- API prefix is fixed in `backend/src/config/env.js` (`apiPrefix: '/api/v1'`).
- All responses are JSON.
- JSON and URL-encoded bodies are limited to 10 kb.
- Malformed JSON returns HTTP 400 with code `INVALID_JSON` and message
  `Request body contains invalid JSON`.
- An oversized body returns HTTP 413 with message `Request body is too large`.

---

## 1. General conventions

### 1.1 JSON response envelope

Success responses use `success: true`:

```json
{
  "success": true,
  "data": {}
}
```

Some endpoints return only `success` and `message` (liveness check) or
endpoint-specific fields such as `data.ready` and `data.dependencies`
(readiness check). Each endpoint section shows its exact shape.

### 1.2 Error response envelope

Every error response uses:

```json
{
  "success": false,
  "error": {
    "code": "MACHINE_READABLE_CODE",
    "message": "Safe public message"
  }
}
```

Rules from the centralized error handler
(`backend/src/middleware/error.middleware.js`):

- `error.code` and `error.message` are always present.
- Trusted application errors (`ServiceError`, `TenantHostnameError`) keep their
  own code and explicit public message.
- In the current Godson implementation, `ServiceError.message` is internal
  diagnostic text and is never sent to a client. Only `publicMessage` may be
  returned. When no usable public message exists, a fixed fallback is sent
  (`Internal server error` for 5xx, `Request failed` for other statuses). A
  cross-branch proposal would make `message` public-safe and keep diagnostics in
  `internalMessage`; it is pending team confirmation. See
  `docs/WEEK_1_EXPRESS_INTEGRATION.md` section 8.
- Unexpected 4xx errors use code `ERROR` and a fixed message chosen by status.
- Unexpected 5xx errors use code `INTERNAL_ERROR`. In production the message is
  `Internal server error`; development keeps the original text for local
  debugging.
- `error.stack` is added **only in development**, and never for validation
  errors (`VALIDATION_ERROR`).
- 5xx log lines are redacted (`backend/src/utils/log-redaction.js`). Request
  bodies and credentials are not logged.

Unknown routes return HTTP 404:

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Route GET /api/v1/unknown not found"
  }
}
```

The path is cut to 200 characters and the query string is never reflected.

### 1.3 HTTP status code conventions

| Status | Meaning |
|--------|---------|
| 200 | Success |
| 201 | Created (reserved for planned write endpoints) |
| 204 | No content (reserved for planned write endpoints) |
| 400 | Bad request: hostname problem, validation failure, invalid JSON |
| 401 | Authentication required (auth middleware not mounted on routes yet) |
| 403 | Forbidden: reserved subdomain, inactive tenant, or role authorization failure |
| 404 | Unknown route or tenant not found |
| 409 | Conflict (reserved for planned endpoints) |
| 413 | Request body too large |
| 429 | Rate limit exceeded |
| 500 | Internal error or malformed stored record |
| 503 | Dependency unavailable (database/container) or repository failure |

Current error codes reachable from implemented routes:

| Code | HTTP | When |
|------|------|------|
| `TENANT_REQUIRED` | 400 | Root domain or no tenant context on a tenant route |
| `INVALID_HOSTNAME` | 400 | Malformed host, IP address, IPv6 host, or nested subdomain |
| `UNSUPPORTED_DOMAIN` | 400 | Host does not belong to the configured root domain |
| `MISSING_HOSTNAME` | 400 | Request has no usable host |
| `RESERVED_SUBDOMAIN` | 403 | Subdomain is in `RESERVED_SUBDOMAINS` |
| `TENANT_NOT_FOUND` | 404 | No tenant matches the hostname slug |
| `TENANT_INACTIVE` | 403 | Tenant exists but status is not `active` |
| `INVALID_TENANT_RECORD` | 500 | Stored tenant record is malformed |
| `TENANT_REPOSITORY_FAILURE` | 503 | Repository lookup failed |
| `TENANT_CONTAINER_UNAVAILABLE` | 503 | Database/container is not ready |
| `VALIDATION_ERROR` | 400 | Request body, params, or query failed validation |
| `INVALID_JSON` | 400 | Malformed JSON body |
| `NOT_FOUND` | 404 | Unknown route |
| `TOO_MANY_REQUESTS` | 429 | Rate limit exceeded |
| `ERROR` | 4xx | Other untrusted client error |
| `INTERNAL_ERROR` | 500 | Unexpected server error |

Implemented middleware error codes (not reachable from routes yet because the
middleware is not mounted):

| Code | HTTP | When |
|------|------|------|
| `UNAUTHORIZED` | 401 | Missing or invalid authentication, including authentication failures (expired, revoked, or cross-tenant credentials) and missing or invalid `req.auth` principals when authorization middleware runs; message `Authentication required` |
| `FORBIDDEN` | 403 | Authenticated principal lacks the required role; message `Forbidden` |

### 1.4 Authentication header convention

Authentication is implemented. TenantOS uses the approved Hybrid Identity
Architecture (`docs/AUTH_CONTRACT.md`): global user identity in the master
database; tenant membership, roles, sessions, and revocation records in each
tenant database. The verified `req.tenant.id` is the only source of tenant
identity for request authentication.

Access tokens are sent in this header:

```http
Authorization: Bearer <accessToken>
```

- Access tokens are sent in this header only.
- Refresh-token transport is implemented as an `HttpOnly`, `Secure`, `SameSite`
  cookie (`tenantos_refresh`, path `/api/v1/auth`). Team confirmation of this as
  the canonical transport choice is still pending; the implementation exists but
  formal approval has not been granted.
- Client-supplied tenant IDs and user roles are never trusted.
- Implemented auth endpoints are documented in section 2.5; planned endpoints
  are in section 4.

### 2.5 Auth routes

The following auth routes are implemented under `/api/v1/auth`:

| Route | Method | Authentication | Role gate | Notes |
|-------|--------|---------------|-----------|-------|
| `/api/v1/auth/login` | POST | None (public) | None | Tenant hostname required; `rateLimiters.auth` applies. Sets refresh-token HttpOnly cookie. |
| `/api/v1/auth/register` | POST | None (public) | None | Tenant hostname required; `rateLimiters.auth` applies. |
| `/api/v1/auth/me` | GET | Yes (`authenticate`) | None | Returns authenticated user profile and tenant context. |
| `/api/v1/auth/refresh` | POST | No (refresh cookie) | None | Tenant hostname required; `rateLimiters.auth` applies. Origin validation (CSRF). Rotates refresh token; sets new HttpOnly cookie. |
| `/api/v1/auth/logout` | POST | Yes (`authenticate`) | None | Tenant hostname required; `rateLimiters.auth` applies. Origin validation (CSRF). Revokes session; clears refresh cookie. |

The `authenticate` middleware is mounted on `GET /api/v1/auth/me` and `POST /api/v1/auth/logout`. It builds
frozen `req.auth` with fields `userId`, `sessionId`, `tenantId`, `role`,
`tokenId`, and rejects cross-tenant principals (the JWT `tenantId` must match
`req.tenant.id`).

The authorization middleware `requireRole()` is implemented but **not mounted**
on any route. No production route currently requires a specific role.

Refresh-token transport: `tenantos_refresh` HttpOnly cookie
(`HttpOnly`, `SameSite=Lax`, `Secure` in production, path `/api/v1/auth`).
Set on login, rotated on refresh, cleared on logout. The refresh token is never
returned in JSON response bodies.


### 1.5 Tenant identification through hostname

Tenant selection comes only from the HTTP `Host` header:

- `backend/src/middleware/tenant-resolution.middleware.js` reads
  `req.headers.host` and parses it with `backend/src/utils/tenant-hostname.js`.
  It does not use Express `req.hostname`.
- The slug is the single DNS label before the configured root domain
  (default `ROOT_DOMAIN=tenantos.local`).
- The port is optional and stripped (`acme.tenantos.local:5000` gives slug
  `acme`).
- `X-Forwarded-Host` is ignored and can never select a tenant. This matters
  when `TRUST_PROXY` is enabled: Express can derive `req.hostname` from
  `X-Forwarded-Host`, so the middleware reads the raw `Host` header instead.
- `X-Tenant-Slug`, query parameters such as `?tenant=` or `?slug=`, and
  request body fields never select a tenant.
- The root domain itself (`tenantos.local`) has no tenant context.
- Only one subdomain label is accepted. `a.b.tenantos.local` is rejected.
- IP addresses and IPv6 hosts are rejected.
- Default reserved subdomains: `www, api, admin, app` (configurable through
  `RESERVED_SUBDOMAINS`). They return 403 `RESERVED_SUBDOMAIN`.
- A valid hostname/slug only means "well formed". `tenantResolution` stores
  the candidate in frozen `req.tenantContext = { slug, hostname }` (or `null`
  for the root domain). Candidate context is not proof of registration.
- `GET /api/v1/tenant` uses `registryTenantResolution` to look up the candidate
  slug through the initialized runtime container's tenant service. After a
  successful lookup it attaches frozen `req.tenant` with exactly `id`, `slug`,
  `name`, and `status`. Private database fields such as `_internal.database`
  are never attached to `req.tenant`.
- `GET /api/v1/tenant/context` uses only `req.tenantContext` and never queries
  the master database.
- Tenant existence and status are checked in the master database.
- The official database package and Siddharth's service modules are not present
  in this checkout. Express uses the dependency-injected adapter in
  `backend/src/integration/tenant-registry.adapter.js`; see
  `docs/WEEK_1_EXPRESS_INTEGRATION.md`.

Examples (default root domain `tenantos.local`):

| Host header | Result |
|-------------|--------|
| `tenantos.local` | No tenant context; tenant routes return 400 `TENANT_REQUIRED` |
| `acme.tenantos.local` | Tenant slug `acme` |
| `acme.tenantos.local:5000` | Tenant slug `acme` |
| `api.tenantos.local` | 403 `RESERVED_SUBDOMAIN` |
| `a.b.tenantos.local` | 400 `INVALID_HOSTNAME` |
| `acme.example.com` | 400 `UNSUPPORTED_DOMAIN` |
| `127.0.0.1` or `[::1]` | 400 `INVALID_HOSTNAME` |

### 1.6 CORS

`backend/src/app.js` uses `backend/src/utils/origin-policy.js`:

- Allowed origins: the exact `CLIENT_URL` origin; the root domain and its
  subdomains; in development only, `localhost` and `127.0.0.1` on any port.
- Denied origins receive no CORS headers.
- `credentials: true` is enabled; there is no wildcard `*`.

### 1.7 Trust proxy configuration

`app.set('trust proxy', config.trustProxy)` is set in `backend/src/app.js` from
the validated `TRUST_PROXY` environment variable
(`backend/src/utils/trust-proxy.js`).

| `TRUST_PROXY` value | Behavior |
|---------------------|----------|
| unset, empty, or `false` | Default. Trust no proxy. `req.ip` is the socket address; `X-Forwarded-For` is ignored. |
| `0` | Same as `false`. |
| integer `1`–`10` | Trust that fixed number of proxy hops in front of the API. |
| anything else (`true`, `*`, negative, decimal, text) | Startup fails with an invalid environment configuration error. |

Production reverse-proxy assumptions for `TRUST_PROXY=N`:

- Exactly `N` trusted reverse proxies sit in front of the API.
- Only the trusted proxy can reach the API port; direct external access to
  the API port is blocked by the network/firewall.
- This fixed topology is a security requirement. When `TRUST_PROXY` is greater
  than `0`, a direct client is counted as a trusted hop. If an untrusted client
  can connect to the API port directly, that client can set `req.ip` with one
  `X-Forwarded-For` entry. Do not expose the API port directly while
  `TRUST_PROXY` is above `0`.
- Update `TRUST_PROXY` only when the number of trusted proxies in the fixed
  topology changes.
- The nearest proxy appends the real client address to `X-Forwarded-For` and
  does not pass through a client-supplied value as the rightmost entry.
- The reverse proxy must preserve the original tenant `Host` header when it
  forwards a request to the API, or provide a validated tenant `Host` header.
  For example, Nginx should set `proxy_set_header Host $host;`. If the proxy
  replaces `Host` with its upstream address such as `127.0.0.1:5000`, tenant
  resolution fails with 400 `INVALID_HOSTNAME`. Do not rely on
  `X-Forwarded-Host` for tenant selection; the API ignores it.
- Example deployment with one Nginx load balancer: `TRUST_PROXY=1`.
- `TRUST_PROXY=true` is rejected on purpose. It would trust every hop and let
  any client choose `req.ip` with a forged `X-Forwarded-For` header.
- With `TRUST_PROXY=1`, Express uses the rightmost `X-Forwarded-For` entry
  (added by the trusted proxy) and ignores extra entries added on the left by
  the client.
- Client IP identification is used by rate limiting. Wrong `TRUST_PROXY`
  settings make rate limits either too loose or shared across clients.

### 1.8 Rate limiting

Rate limiting is implemented in
`backend/src/middleware/rate-limit.middleware.js`.

- All limiters send standard draft-8 headers (`RateLimit` and
  `RateLimit-Policy`). Legacy `X-RateLimit-*` headers are disabled.
- The 429 response body is always:

```json
{
  "success": false,
  "error": {
    "code": "TOO_MANY_REQUESTS",
    "message": "Too many requests, please try again later"
  }
}
```

- The body is identical for every route, tenant hostname and account. A 429
  does not prove that a tenant or account exists.

| Limiter | Default window | Default max | Mounted on |
|---------|----------------|-------------|------------|
| `global` | 15 minutes | 100 | Every `/api/v1` request in `backend/src/app.js` |
| `tenant` | 15 minutes | 60 | `/api/v1/tenant` router (covers `/tenant` and `/tenant/context`) |
| `auth` | 15 minutes | 20 | Mounted on `/api/v1/auth` router via `createAuthRouter()` |
| `sensitiveWrite` | 15 minutes | 30 | Reserved for future sensitive write routes (not mounted) |

Configurable environment variables (optional; positive integers):

| Variable | Default |
|----------|---------|
| `RATE_LIMIT_GLOBAL_WINDOW_MS` | `900000` |
| `RATE_LIMIT_GLOBAL_MAX` | `100` |
| `RATE_LIMIT_AUTH_WINDOW_MS` | `900000` |
| `RATE_LIMIT_AUTH_MAX` | `20` |
| `RATE_LIMIT_TENANT_WINDOW_MS` | `900000` |
| `RATE_LIMIT_TENANT_MAX` | `60` |
| `RATE_LIMIT_WRITE_WINDOW_MS` | `900000` |
| `RATE_LIMIT_WRITE_MAX` | `30` |

Window bounds: `1000` to `86400000` ms. Max bounds: `1` to `1000000`.
Invalid values stop startup with an environment configuration error.

How to attach a limiter to a new route:

1. Import the named limiter from `backend/src/middleware/rate-limit.middleware.js`.
2. Mount it **once** at the router level, before the route handlers:

   ```js
   const { rateLimiters } = require('../middleware/rate-limit.middleware');
   router.use(rateLimiters.sensitiveWrite);
   ```

3. Do not mount the same limiter again on individual routes of that router.
   This avoids duplicate limiters on the same endpoint.
4. The global limiter still runs first; a route limiter is an additional,
   stricter ceiling.
5. Use `rateLimiters.auth` for `/api/v1/auth`, `rateLimiters.tenant` for tenant
   lookup routes, and `rateLimiters.sensitiveWrite` for future write routes.

### 1.9 Validation conventions

Reusable helpers live in `backend/src/validators/validation.js`:

- `validateInput(input, schema, options)` is a pure function, independent of
  Express.
- `validateBody(schema, options)`, `validateParams(schema, options)` and
  `validateQuery(schema, options)` are Express middleware.
- A validation failure produces a `ServiceError` with HTTP 400, code
  `VALIDATION_ERROR`, and a safe public message such as `"email" is required`,
  `"email" must be a string`, `"email" must be at most 254 characters`,
  `"slug" must be a valid tenant slug`, or `Request contains an unexpected
  field`.
- Unknown fields are rejected by default for body, params and query. Pass
  `{ rejectUnknownFields: false }` when a route needs to allow extra keys.
- After a successful check, the middleware sets a frozen `req.validated`
  object with one entry per validated source: `req.validated.body`,
  `req.validated.params`, `req.validated.query`. Each entry contains only
  schema-approved fields. Handlers should read `req.validated.<source>` and
  must not rely on raw `req.body`, `req.params` or `req.query` for validated
  input. If validation fails, the request stops with 400 `VALIDATION_ERROR`
  and `req.validated` is not written by that middleware.
- Slug fields use `slug: true`, which calls the shared `isValidSlug()` rule from
  `backend/src/utils/tenant-slug.js` (1–63 characters, lowercase letters,
  digits, internal hyphens). The tenant service, repository, and validation
  helpers all use this same rule.
- Client-supplied unknown field names and values are never echoed in errors.
- Validation errors never include `error.stack`, in any environment.
- Supported field rules: `type: 'string'` (default and only supported type),
  `required`, `minLength`, `maxLength`, `pattern` (RegExp without `g`/`y`
  flags), `slug`.
- A required string must be present and not blank.
- Missing JSON body is treated as `{}` so required-field errors are reported
  normally.

Example schema for a future route:

```js
const { validateBody } = require('../validators/validation');

const schema = {
  email: { required: true, minLength: 3, maxLength: 254 },
  password: { required: true, minLength: 8, maxLength: 128 },
};

router.post('/login', validateBody(schema), (req, res) => {
  const { email } = req.validated.body;
  // ...
});
```

### 1.10 Pagination convention (planned, not implemented)

No implemented endpoint is paginated. Future list endpoints should use:

- Query parameters: `page` (positive integer, default 1), `limit` (integer
  1–100, default 20).
- Response shape:

```json
{
  "success": true,
  "data": {
    "items": [],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 0
    }
  }
}
```

These parameters and shapes are conventions only. They are not implemented yet.

---

## 2. Implemented endpoints

Only these four endpoints exist in the backend. All other paths return 404
`NOT_FOUND`.

### 2.1 `GET /api/v1/health`

Purpose: liveness check. It does not touch the database and works on any host.

- Method: `GET`
- Authentication: none
- Tenant hostname: not required
- Rate limiter: global
- Request body: none

Success response: HTTP 200

```json
{
  "success": true,
  "message": "TenantOS API is running"
}
```

Notes:

- The response has only `success` and `message`. There is no `data` field and
  no environment name or version disclosure.

### 2.2 `GET /api/v1/health/ready`

Purpose: readiness check. Reports dependency state only.

- Method: `GET`
- Authentication: none
- Tenant hostname: not required
- Rate limiter: global
- Request body: none

Ready response: HTTP 200

```json
{
  "success": true,
  "data": {
    "ready": true,
    "dependencies": {
      "masterDatabase": "connected",
      "tenantContainer": "initialized"
    }
  }
}
```

Not ready response: HTTP 503

```json
{
  "success": false,
  "data": {
    "ready": false,
    "dependencies": {
      "masterDatabase": "disconnected",
      "tenantContainer": "uninitialized"
    }
  }
}
```

Dependency values:

- `masterDatabase`: `disconnected`, `connecting`, or `connected`.
- `tenantContainer`: `uninitialized` or `initialized`.

The response is not an error envelope; it has no `error` object. It never
contains a connection string or database query result.

### 2.3 `GET /api/v1/tenant`

Purpose: returns the active tenant for the hostname.

- Method: `GET`
- Authentication: none (public tenant metadata only)
- Tenant hostname: **required** (for example `acme.tenantos.local`)
- Rate limiters: global, then tenant
- Request body: none
- Tenant source: request `Host` header only. `X-Tenant-Slug`, query parameters,
  and request body are ignored.
- Database: master database lookup through the tenant service via the
  registry-backed middleware. The tenant must exist and have status exactly
  `active`.
- Identity: the handler uses the verified identity attached to `req.tenant` by
  the registry-backed middleware. It does not echo the hostname or serialize
  the database record.

Success response: HTTP 200

```json
{
  "success": true,
  "data": {
    "slug": "acme",
    "name": "Acme Technologies",
    "status": "active"
  }
}
```

The `data` object always has exactly three fields: `slug`, `name`, `status`.
The verified `req.tenant` also has `id` for server-side use, but `id` is not
returned by this public endpoint. Private fields such as `_internal`,
database names, credentials, and connection strings are never returned.

Hostname, status, and tenant errors:

| Condition | HTTP | `error.code` | Message |
|-----------|------|--------------|---------|
| Root domain or no tenant context | 400 | `TENANT_REQUIRED` | `This endpoint requires a tenant subdomain` |
| Reserved subdomain (`api`, `www`, `admin`, `app`) | 403 | `RESERVED_SUBDOMAIN` | `This subdomain is reserved and cannot be used as a tenant` |
| Nested subdomain / malformed host / IP | 400 | `INVALID_HOSTNAME` | Fixed hostname error message |
| Host outside `ROOT_DOMAIN` | 400 | `UNSUPPORTED_DOMAIN` | `The request hostname does not belong to the configured root domain` |
| Missing host | 400 | `MISSING_HOSTNAME` | `The request has no hostname` |
| Unknown tenant slug | 404 | `TENANT_NOT_FOUND` | `Tenant not found` |
| Tenant exists but status is not `active` | 403 | `TENANT_INACTIVE` | `Tenant is not active` |
| Database/container not ready | 503 | `TENANT_CONTAINER_UNAVAILABLE` | `Tenant service is not ready` |
| Repository lookup failure | 503 | `TENANT_REPOSITORY_FAILURE` | `Unable to look up tenant` |
| Malformed stored tenant record | 500 | `INVALID_TENANT_RECORD` | Fixed record validation message |
| Rate limit exceeded | 429 | `TOO_MANY_REQUESTS` | `Too many requests, please try again later` |

Example error response (inactive tenant):

```json
{
  "success": false,
  "error": {
    "code": "TENANT_INACTIVE",
    "message": "Tenant is not active"
  }
}
```

### 2.4 `GET /api/v1/tenant/context`

Purpose: returns the hostname-derived tenant context. Kept for existing
callers. It does not read the database and does not prove that the tenant
exists.

- Method: `GET`
- Authentication: none
- Tenant hostname: **required**
- Rate limiters: global, then tenant
- Request body: none
- Tenant source: request `Host` header only

Success response: HTTP 200

```json
{
  "success": true,
  "data": {
    "tenant": {
      "slug": "acme",
      "hostname": "acme.tenantos.local"
    }
  }
}
```

Hostname and rate-limit errors are the same as `GET /api/v1/tenant`. This
endpoint does not return `id`, `name`, or `status`, does not query the
master database, and does not prove that the tenant is registered. It
provides candidate hostname context only. Prefer `GET /api/v1/tenant` for
registry-backed tenant display data.

### 2.5 `PATCH /api/v1/tenant/frontend-origin`

Purpose: updates the verified tenant's frontend origin. Only `Owner` and `Admin`
may call this endpoint; `Member` and unauthenticated callers are rejected.

- Method: `PATCH`
- Authentication: **required** (valid Bearer access token)
- Tenant hostname: **required** (for example `acme.tenantos.local`)
- Rate limiters: global, then tenant
- Role gate: `OWNER`, `ADMIN` (via `requireRole` middleware)
- Tenant identification: request `Host` header only. `X-Tenant-Slug`, query
  parameters, and request body fields are ignored. The tenant id is taken from
  the verified `req.tenant` established by hostname resolution and registry
  lookup. Client-supplied `tenantId` or `role` in the request body are ignored.
- Request body: optional `frontendOrigin` field only. Unknown fields are
  rejected with HTTP 400 `VALIDATION_ERROR`. An empty string or omitted field
  clears the origin.
- Rate limiters: global, then tenant

Success response: HTTP 200

```json
{
  "success": true,
  "data": {
    "tenant": {
      "slug": "acme",
      "name": "Acme Technologies",
      "status": "active",
      "frontendOrigin": "https://acme.example.com"
    }
  }
}
```

The `frontendOrigin` field is present only when a non-empty origin has been
configured. When the origin is cleared (empty string or omitted field), the
field is omitted from the response.

Frontend-origin validation rules:

- Must be a valid URL
- Must use `http` or `https` scheme
- Must not include credentials (`user:pass@`)
- Must not include a path, query string, or fragment
- Port must not be `0`

Hostname, rate-limit, authentication, authorization, and validation errors:

| Condition | HTTP | `error.code` | Message |
|-----------|------|--------------|---------|
| Root domain or no tenant context | 400 | `TENANT_REQUIRED` | `This endpoint requires a tenant subdomain` |
| Reserved subdomain (`api`, `www`, `admin`, `app`) | 403 | `RESERVED_SUBDOMAIN` | `This subdomain is reserved and cannot be used as a tenant` |
| Nested subdomain / malformed host / IP | 400 | `INVALID_HOSTNAME` | Fixed hostname error message |
| Host outside `ROOT_DOMAIN` | 400 | `UNSUPPORTED_DOMAIN` | `The request hostname does not belong to the configured root domain` |
| Missing host | 400 | `MISSING_HOSTNAME` | `The request has no hostname` |
| Missing or invalid Bearer token | 401 | `UNAUTHORIZED` | `Authentication required` |
| Member role (not Owner or Admin) | 403 | `FORBIDDEN` | `Forbidden` |
| Unknown tenant slug | 404 | `TENANT_NOT_FOUND` | `Tenant not found` |
| Tenant exists but status is not `active` | 403 | `TENANT_INACTIVE` | `Tenant is not active` |
| Request body contains unknown fields | 400 | `VALIDATION_ERROR` | `Request contains an unexpected field` |
| Invalid frontend origin | 400 | `VALIDATION_ERROR` or `INVALID_FRONTEND_ORIGIN` | Fixed validation message |
| Database/container not ready | 503 | `TENANT_CONTAINER_UNAVAILABLE` | `Tenant service is not ready` |
| Repository update failure | 503 | `TENANT_REPOSITORY_FAILURE` | `Unable to update tenant` |
| Rate limit exceeded | 429 | `TOO_MANY_REQUESTS` | `Too many requests, please try again later` |

---

## 3. Method behavior

- Implemented endpoints accept only `GET`.
- `OPTIONS` preflight requests are handled by the CORS middleware for allowed
  origins.
- Unmatched paths return 404 `NOT_FOUND`.
- On a reserved, malformed, or unsupported hostname, hostname resolution can
  return its 400/403 error before the 404 for an unknown path.

---

## 4. Planned endpoints (PLANNED / NOT IMPLEMENTED)

**None of the endpoints in this section exist in the backend.** No routes are
registered for them. Do not call them from the frontend yet. Requests to them
currently return 404 `NOT_FOUND`.

### 4.1 Authentication

Implemented routes under `/api/v1/auth`:

- `POST /api/v1/auth/login` — Implemented. Public endpoint; validates email/password; issues JWT access token and sets refresh-token HttpOnly cookie.
- `POST /api/v1/auth/register` — Implemented. Public endpoint; validates email/password; creates user and membership; assigns role `'member'` server-side.
- `GET /api/v1/auth/me` — Implemented. Requires valid Bearer token; returns user profile and tenant context.
- `POST /api/v1/auth/refresh` — Implemented. Requires valid refresh-token HttpOnly cookie; rotates refresh token and issues new access token. Origin validation (CSRF).
- `POST /api/v1/auth/logout` — Implemented. Requires valid Bearer access token; revokes session and clears refresh cookie. Origin validation (CSRF).

Full proposed request/response contracts, auth rules, tenant rules, and rate
limiter rules are in [`docs/AUTH_CONTRACT.md`](AUTH_CONTRACT.md). Authentication
request validators are implemented. Authentication middleware, JWT
verification, auth services, and auth routes are implemented. The `rateLimiters.auth`
limiter is mounted on the `/api/v1/auth` router.


### 4.2 RBAC

Role authorization middleware `requireRole()` is implemented in
`backend/src/middleware/authorization.middleware.js`. It reads only
`req.auth.role` and returns 401 `UNAUTHORIZED` or 403 `FORBIDDEN`. It is
**not mounted on any route**. No production route currently requires a
specific role.

Central role definitions are implemented in
`backend/src/modules/auth/roles.js` as `OWNER`, `ADMIN`, and `MEMBER`. These
are provisional application-level definitions pending team agreement
(`docs/AUTH_CONTRACT.md` section 9). No role model, role claim, or permission
model is implemented. Tenant-specific roles will be stored with tenant
membership.


### 4.3 Branding and public tenant configuration

Planned tenant branding and public configuration endpoints. Branding service
files are not present in this backend copy, and no branding routes exist.

### 4.4 Billing

Planned subscription, plan, and invoice endpoints. Not implemented.

### 4.5 Tenant management

Planned tenant lifecycle endpoints (create, suspend, update). Not implemented.
Tenant records are currently read-only through `GET /api/v1/tenant`.

---

## 5. Team responsibilities

| Layer | Owner | Responsibility |
|-------|-------|----------------|
| Express/API layer | Godson | App setup, routes, middleware, hostname parsing, CORS, rate limiting, trust proxy, request validation middleware, error handler, API contract. Implemented auth request validators, authentication middleware (`req.auth`), JWT creation/verification, password hashing, authentication services, auth routes (`/login`, `/register`, `/me`), `requireRole()` authorization middleware, central role definitions, `composeAuth(storage, config)`, and error handling. Planned refresh/logout routes and role mounting on routes. |
| Node.js service/business layer | Siddharth | Tenant service, slug and record validation, standardized `ServiceError`, public tenant metadata; expected at `backend/src/services.js` and `backend/src/modules/tenant/tenant.service.js`. Not present in this Godson checkout; adapter prepared. Planned branding and configuration services. |
| MongoDB/database layer | Rojin | Official package `database/src/index.js`: master MongoDB connection/lifecycle, Tenant model, tenant repository, `createMasterDatabaseProvider`. Not present in this Godson checkout; adapter prepared. Planned per-tenant database isolation and branding persistence. Planned global user schema/repository, tenant membership/role schema/repository, and tenant-specific session/revocation storage |
| React frontend layer | Frontend owner | API client and pages; must call the API on the tenant hostname, parse the documented envelopes, handle loading/error states, and must not rely on planned endpoints until implemented |

Frontend integration is not verified in this working tree because no frontend
source is present. Tenant selection must use the `Host` header: the frontend
must call `http://<tenant>.<ROOT_DOMAIN>:<port>` (or use a development proxy
that preserves or rewrites the `Host` header to the tenant hostname). Calling
the API on `localhost` or a reserved subdomain such as `api.tenantos.local`
fails hostname resolution.

---

## 6. Implementation status summary

| Item | Status |
|------|--------|
| `GET /api/v1/health` | Implemented |
| `GET /api/v1/health/ready` | Implemented |
| `GET /api/v1/tenant` | Implemented with registry-backed middleware and injected adapter; live combined-checkout database verification pending |
| `GET /api/v1/tenant/context` | Implemented (candidate hostname context only; no database query) |
| Hostname-based tenant resolution | Implemented |
| Verified `req.tenant` identity | Implemented (frozen `id`, `slug`, `name`, `status`) |
| Express integration adapter | Implemented (`backend/src/integration/tenant-registry.adapter.js`); mock tests only in this checkout |
| Global and per-route rate limiting | Implemented (`tenant` mounted; `auth` and `sensitiveWrite` reserved) |
| Trust proxy configuration | Implemented (`TRUST_PROXY`) |
| Request validation helpers | Implemented (`backend/src/validators/validation.js`) |
| Authentication request validators | Implemented (`backend/src/validators/auth.validators.js`); wired to `/login` and `/register` routes |
| Authentication middleware | Implemented (`backend/src/middleware/auth.middleware.js`); builds `req.auth` on `/api/v1/auth/me` |
| JWT creation and verification | Implemented (`backend/src/modules/auth/access.js`); HS256, issuer/audience/expiry validation |
| Password hashing and credential verification | Implemented (`backend/src/modules/auth/password.js`) |
| Authentication services | Implemented (`backend/src/modules/auth/auth.service.js`) |
| Auth composition `composeAuth(storage, config)` | Implemented (`backend/src/modules/auth/index.js`) |
| Central role definitions | Implemented (`backend/src/modules/auth/roles.js`; provisional — see `docs/AUTH_CONTRACT.md` section 9) |
| Role authorization middleware `requireRole()` | Implemented (`backend/src/middleware/authorization.middleware.js`); not mounted on routes |
| Authentication routes `/api/v1/auth/login`, `/api/v1/auth/register`, `/api/v1/auth/me` | Implemented |
| Auth routes `/api/v1/auth/refresh`, `/api/v1/auth/logout` | Implemented (refresh-token cookie transport) |
| Branding, billing, tenant management | Planned only |
