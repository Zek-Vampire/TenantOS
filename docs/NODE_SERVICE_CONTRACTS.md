# TenantOS — Node.js Service Contracts (Member 2 / Day 1)

## 1. Purpose of Member 2's service layer

Member 2 (Siddharth) owns the Node.js business service layer. Its Day 1 purpose
is to provide a minimal, secure, reusable, and independently testable foundation
for tenant lookup and validation. It sits between Godson's Express middleware
and Member 4's tenant repository:

```
Incoming HTTP request
        |
        v
Godson's Express middleware  (hostname -> tenant slug)
        |
        v
Siddharth's tenant business service  (tenant.service.js)
        |
        v
Member 4's tenant repository  (findBySlug(slug))
        |
        v
MongoDB master tenant registry
```

The business service never depends on Express, MongoDB, HTTP request/response
objects, or database connections. External dependencies are injected so the
layer can be developed and tested independently of the other members'
implementations.

## 2. Separation of responsibilities

| Layer | Owner | Responsibility | Status |
|-------|-------|----------------|--------|
| Express app, routes, middleware, controllers | Member 1 (Godson) | HTTP layer, hostname parsing, candidate and verified request context, request validation, rate limiting, integration adapter | Implemented in `backend/src`; mock verification only for registry integration |
| Node.js business services | Member 2 (Siddharth) | Tenant lookup, validation, status checks, public metadata, branding, public configuration | Expected at `backend/src/services.js` and `backend/src/modules/tenant/tenant.service.js`; not present in this Godson checkout. Adapter prepared; branding/config services are not present in this copy |
| MongoDB schemas, connections, repositories | Member 4 (Rojin) | Master tenant registry, `findBySlug(slug)` implementation, official lifecycle | Expected in the separate package `database/src/index.js`; not present in this Godson checkout. Adapter prepared; per-tenant database isolation is not implemented |

## 3. Current backend layout

```
TenantOS/ (Godson checkout)
├── backend/
│   ├── .env.example
│   ├── package.json
│   ├── src/
│   │   ├── app.js
│   │   ├── server.js
│   │   ├── config/env.js
│   │   ├── integration/
│   │   │   └── tenant-registry.adapter.js
│   │   ├── middleware/
│   │   │   ├── error.middleware.js
│   │   │   ├── not-found.middleware.js
│   │   │   ├── rate-limit.middleware.js
│   │   │   └── tenant-resolution.middleware.js
│   │   ├── routes/
│   │   │   ├── index.js
│   │   │   └── tenant.routes.js
│   │   ├── runtime/app-runtime.js
│   │   ├── utils/
│   │   │   ├── log-redaction.js
│   │   │   ├── origin-policy.js
│   │   │   ├── service-error.js
│   │   │   ├── tenant-hostname.js
│   │   │   ├── tenant-slug.js
│   │   │   └── trust-proxy.js
│   │   └── validators/validation.js
│   └── tests/
│       ├── fixtures/
│       │   ├── error-env-probe.js
│       │   └── tenant.repository.mock.js
│       ├── tenant-registry.adapter.test.js
│       ├── tenant-registry.middleware.test.js
│       ├── tenant.registry.integration.test.js
│       └── (other backend test files)
├── docs/
│   ├── API_CONTRACT.md
│   ├── AUTH_CONTRACT.md
│   ├── NODE_SERVICE_CONTRACTS.md
│   └── WEEK_1_EXPRESS_INTEGRATION.md
└── (expected in combined checkout, absent here)
    ├── database/src/index.js
    └── backend/src/services.js
```

No duplicate local tenant model, repository, business service, container, or
master connection remains in `backend/src`. No production module imports the
mock repository. Test fixtures exist under `backend/tests/fixtures/`.

Branding validator, branding service, tenant-config service and
`docs/TENANT_BRANDING_CONTRACTS.md` are planned and are not present in this
repository copy.

## 4. Service factory signature

Expected from Siddharth's branch: `backend/src/modules/tenant/tenant.service.js`,
composed through `backend/src/services.js`. These files are not present in
this Godson checkout; the Express adapter expects `createServices`.

```js
const { createServices } = require('./services');

const services = createServices({
  tenantRepository,
  brandingRepository,
});
// services.tenantService.getActiveTenant(slug)
```

`tenantRepository` (required): an object exposing an asynchronous
`findBySlug(slug)` method.

`brandingRepository` (required by the actual `createServices`): an object
exposing an asynchronous `findByTenantId(tenantId)` method. The factory builds
the branding service unconditionally and validates both dependencies before
returning.

Dependency configuration errors use `SERVICE_CONFIGURATION_ERROR` (500).
Repository operation failures use `TENANT_REPOSITORY_FAILURE` (503).

Factory argument validation handles all of the following consistently,
without allowing raw destructuring TypeErrors:

- `createTenantService()` — no arguments
- `createTenantService(null)` — null argument
- `createTenantService({})` — empty object
- `createTenantService({ tenantRepository: null })` — null repository
- `createTenantService({ tenantRepository: {} })` — repository missing `findBySlug`

All produce `SERVICE_CONFIGURATION_ERROR` (500).

A repository that rejects during `findBySlug(slug)` produces
`TENANT_REPOSITORY_FAILURE` (503).

## 5. Public service method signatures

All methods are asynchronous and receive primitive values only — never Express
request/response objects.

### Internal methods (may return private database configuration)

#### `getTenantBySlug(slug)`

```js
const tenant = await service.getTenantBySlug('acme-corp');
```

Responsibilities:
- Validates the slug before querying the repository (400 `INVALID_TENANT_SLUG`).
- Queries the injected repository.
- Rejects nonexistent tenants (404 `TENANT_NOT_FOUND`).
- Validates required fields and slug match on the returned record
  (500 `INVALID_TENANT_RECORD`).
- Wraps unexpected repository failures (503 `TENANT_REPOSITORY_FAILURE`).

Returns the tenant record on success. This is an **internal** method: it may
return private database configuration (e.g. `_internal`) and must never be
serialized directly into an HTTP response.

#### `getActiveTenant(slug)`

```js
const tenant = await service.getActiveTenant('acme-corp');
```

Retrieves the tenant via `getTenantBySlug()` and verifies its status is
exactly `active`. Fail-closed: suspended, provisioning, missing, and
unexpected statuses are all rejected (403 `TENANT_INACTIVE`).

Returns the active tenant record on success. This is an **internal** method:
it may return private database configuration and must never be serialized
directly into an HTTP response.

### Public method

#### `getPublicTenantContext(slug)`

```js
const context = await service.getPublicTenantContext('acme-corp');
// { slug: 'acme-corp', name: 'Acme Corporation', status: 'active' }
```

Retrieves an active tenant via `getActiveTenant()` and returns a new object
containing only the explicitly allowlisted public fields (`slug`, `name`,
`status`).
Never returns the full database record; never exposes credentials, database
names, connection strings, or private configuration. This is the only method
safe to serialize into an HTTP response.

For future dynamic theming, planned branding and public configuration services
are described in section 15. Those services and
`docs/TENANT_BRANDING_CONTRACTS.md` are planned and are not present in this
repository copy. Do not call them from an HTTP controller until they are
implemented.

## 6. Parameter requirements

| Parameter | Type | Required | Constraint |
|-----------|------|----------|------------|
| `tenantRepository.findBySlug` | function | yes | async, accepts a slug string |
| `slug` | string | yes | lowercase alphanumeric + hyphens, 1–63 chars |

Slug contract (matches Godson's hostname label parser):

```
/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
```

Rules:
- Minimum length: 1 character.
- Maximum length: 63 characters.
- Start and end with a lowercase alphanumeric character (`[a-z0-9]`).
- Contain only lowercase ASCII letters, digits, and internal hyphens.
- Consecutive internal hyphens are allowed.
- Leading or trailing hyphens are rejected.
- Whitespace, dots, underscores, and other invalid characters are rejected.
- Malformed input is rejected; it is never silently normalized.

### Hostname resolution boundary

Godson's current development configuration is:

```ini
NODE_ENV=development
PORT=5000
CLIENT_URL=http://tenantos.local:5173
ROOT_DOMAIN=tenantos.local
RESERVED_SUBDOMAINS=www,api,admin,app
```

Supported tenant hostname examples include:

```text
acme.tenantos.local
ghouls.tenantos.local
zekyre.tenantos.local
```

After hostname resolution, the middleware provides a tenant context such as:

```js
req.tenantContext = {
  slug: 'acme',
  hostname: 'acme.tenantos.local',
};
```

Requests for the root domain produce a `null` tenant context. The Node.js
business services remain independent of `ROOT_DOMAIN` and consume a validated
tenant slug. Hostname parsing and configuration belong to the HTTP layer; do
not hardcode the root domain or reserved subdomains in the service layer.

## 7. Return value structures

Tenant record (minimum, from repository):

```json
{
  "id": "tenant-identifier",
  "slug": "acme-corp",
  "name": "Acme Corporation",
  "status": "active"
}
```

Private fields (e.g. `_id`, database configuration, credentials) may exist on
the record but must never be exposed through public service methods.

Public tenant context:

```json
{
  "slug": "acme-corp",
  "name": "Acme Corporation",
  "status": "active"
}
```

Service error:

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable message"
  }
}
```

## 8. Repository interface and integration status

The official repository is owned by Rojin in the separate package at
`database/src/index.js` and is not present in this Godson checkout. Godson's
duplicate local model, repository, service, container, and master-connection
files were removed. The Express integration adapter at
`backend/src/integration/tenant-registry.adapter.js` composes
`createMasterDatabaseProvider({ masterConnection })` with Siddharth's
`createServices` and expects `tenantRepository.findBySlug(slug)`. The server
lifecycle uses the official `connectMasterDatabase`, `getMasterConnection`, and
`closeMasterDatabase` exports through the adapter. Tests use injected mocks and
fixtures, so they need no MongoDB.

The repository contract is:

```js
async function findBySlug(slug) {
  // returns a tenant record, null when not found, or rejects on failure
}
```

Contract:
- Returns a tenant record when a match exists.
- Returns `null` when no match exists.
- Rejects the promise when the repository operation fails.

The Mongoose repository uses `_id` internally and normalizes it into the
agreed `id` field of the repository contract. The record structure is
described in section 9.

## 9. Tenant record requirements

Minimum required fields (all must be own properties of the record, not
inherited through a prototype):

| Field | Type constraint |
|-------|-----------------|
| `id` | nonempty string |
| `slug` | nonempty string matching the requested slug exactly |
| `name` | nonempty string |
| `status` | nonempty string |

The service rejects:
- `null`, `undefined`, arrays, or non-object records (500 `INVALID_TENANT_RECORD`).
- Records missing any required field as an own property (500 `INVALID_TENANT_RECORD`).
- Records with invalid field types or empty values (500 `INVALID_TENANT_RECORD`).
- Records whose `slug` does not match the requested slug (500 `INVALID_TENANT_RECORD`).
- Fields inherited through a prototype are not accepted; only own properties count.

A malformed record (500 `INVALID_TENANT_RECORD`) is distinct from an inactive
tenant (403 `TENANT_INACTIVE`): malformed means the record violates the
repository contract; inactive means the record is well-formed but its `status`
is not exactly `active`.

Private fields (e.g. `_id`, database configuration, credentials) may exist on
the record but must never be exposed through public service methods.

## 10. Supported tenant statuses

- `active`
- `suspended`
- `provisioning`

Only `active` tenants pass `getActiveTenant()`. Suspended, provisioning,
missing, and unexpected statuses are all rejected (403 `TENANT_INACTIVE`).
Unknown statuses never authorize access. The service fails closed whenever
tenant identity or status cannot be verified.

A missing `status` field is treated as a malformed record
(500 `INVALID_TENANT_RECORD`), not as an inactive tenant — the record itself
violates the repository contract. A present but non-`active` status is treated
as inactive (403 `TENANT_INACTIVE`).

## 11. Error codes and status metadata

| Error code | HTTP status | Meaning |
|------------|-------------|---------|
| INVALID_TENANT_SLUG | 400 | Slug missing, wrong type, or malformed |
| VALIDATION_ERROR | 400 | Request body, params, or query failed validation |
| TENANT_NOT_FOUND | 404 | No tenant matches the slug |
| TENANT_INACTIVE | 403 | Tenant exists but is not active |
| INVALID_TENANT_RECORD | 500 | Returned record is malformed |
| SERVICE_CONFIGURATION_ERROR | 500 | Service factory dependency is missing or invalid |
| TENANT_REPOSITORY_FAILURE | 503 | Repository operation failed |

These are proposed integration conventions, not pre-existing repository
contracts.

### Error classification

- `SERVICE_CONFIGURATION_ERROR` (500): programming/configuration errors
  detected at service creation (missing or invalid dependencies). Not an
  operational repository failure.
- `TENANT_REPOSITORY_FAILURE` (503): operational repository failures
  detected at runtime (the repository rejects during a lookup).

### Repository error sanitization

All unexpected repository failures — including `ServiceError` instances
thrown by the repository — are sanitized at the service boundary:

- The original error is preserved only as the internal `cause`.
- A standardized `TENANT_REPOSITORY_FAILURE` (503) error is thrown.
- The public message is a safe, generic string (`"Unable to look up tenant"`).
- The internal cause is never serialized into the public response.
- Database credentials, connection strings, and sensitive error details are
  never exposed publicly.

Repository-supplied `ServiceError` instances are not automatically trusted;
they are wrapped and sanitized like any other repository failure.

### `ServiceError` message separation

This describes the current Godson implementation. A cross-branch proposal
(`message` public-safe, diagnostics in `internalMessage`) and the unresolved
conflict with Siddharth's implementation are recorded in
`docs/WEEK_1_EXPRESS_INTEGRATION.md` section 8; the contract is pending team
confirmation.

`ServiceError` separates internal and public messages:

- `message` (also kept as `internalMessage`) is diagnostic text for logs and
  developers. It may describe an internal reason, so it is never sent to a
  client.
- `publicMessage` is the only text a client may see. It must be supplied
  explicitly as a non-empty string. It is never copied from `message`, `cause`
  or an underlying driver error.
- `getPublicMessage()` returns that string, or `null` when none was supplied or
  the supplied value is blank or not a string.
- `hasPublicMessage()` reports whether a usable public message exists.
- `toJSON()` produces the standard API error body. When no public message
  exists it uses a fixed sentence (`Internal server error` for 5xx,
  `Request failed` otherwise). It never includes `message`, `cause` or a stack.

Godson's centralized error handler reads `err.getPublicMessage()` only. When no
usable public message exists it sends a fixed sentence chosen by status code, in
every environment. A 500 therefore cannot expose internal text merely because
the error is a `ServiceError`.

### Transport-layer mapping (Godson's centralized error handler)

`backend/src/middleware/error.middleware.js` applies these rules to every error:

| Error source | Code sent | Message sent |
|--------------|-----------|--------------|
| `ServiceError` (any status) | its `code` | its `publicMessage`, or a fixed fallback when none is given, in every environment |
| `TenantHostnameError` | its `code` | its fixed sentence |
| Invalid JSON body | `INVALID_JSON` | `Request body contains invalid JSON` |
| Any other error with a 4xx status | `ERROR` | a fixed sentence chosen by status, or `Request failed` |
| Any other error with a 5xx status | `INTERNAL_ERROR` | `Internal server error` in production; the original text in development |

Rules that follow from this:

- A `code` property on an arbitrary error is never trusted, so system codes such
  as `ENOENT`, `EACCES`, `E11000` and `ECONNREFUSED` never reach a client.
- `error.stack` is added only when `NODE_ENV=development`, and never for validation errors (`VALIDATION_ERROR`).
- The 5xx log line is redacted with `backend/src/utils/log-redaction.js`; no
  connection string, credential or absolute path is written to it.
- The 404 body uses the path only (no query string), cut to 200 characters, and
  still sends `NOT_FOUND`.
- `GET /api/v1/health` returns `success` and `message` only. It does not name the
  environment.

## 12. Public metadata allowlist

`getPublicTenantContext` uses an explicit allowlist: `['slug', 'name', 'status']`.

Only validated primitive string values are copied into a new object.
Nested private objects, non-string values, and fields not on the allowlist
are never exposed. Fields are copied only when present and are strings;
they are never deleted from the original record — they are simply omitted
from the constructed public object.

Additional public fields require an agreed public API contract before inclusion.

## 13. Security assumptions

- Fail closed whenever tenant identity or status cannot be verified.
- Invalid input is rejected before any repository query.
- Whitespace-only values for `id`, `name`, and `status` are rejected as
  malformed records.
- Repository records are never mutated.
- `getTenantBySlug()` and `getActiveTenant()` are internal methods that may
  return private database configuration; they must never be serialized
  directly into HTTP responses.
- `getPublicTenantContext()` returns explicitly allowlisted public metadata
  only.
- No global tenant state and no caching on Day 1.
- Production code never imports the test mock repository.
- No real secrets appear in source, tests, or documentation.
- Repository causes must not be exposed to clients or indiscriminately logged.

## 14. Dependency injection examples

Creating the service with the mock repository (tests only):

```js
const { createTenantService } = require('../src/modules/tenant/tenant.service');
const { createTenantRepositoryMock } = require('../fixtures/tenant.repository.mock');

const repository = createTenantRepositoryMock();
const service = createTenantService({ tenantRepository: repository });
```

Production composition uses the Express integration adapter with an open
master connection from the official database package:

```js
const {
  createTenantRegistryContainer,
} = require('./integration/tenant-registry.adapter');

const container = createTenantRegistryContainer({ masterConnection });
// container.tenantService.getActiveTenant(slug) returns a frozen
// { id, slug, name, status } identity.
```

In this Godson checkout the official package and service module are absent, so
production composition cannot complete here. Tests inject the official modules
as mock dependencies into the adapter; see `docs/WEEK_1_EXPRESS_INTEGRATION.md`.

## 15. Relationship to branding service (planned)

The branding validator, branding service, public tenant configuration service,
and `docs/TENANT_BRANDING_CONTRACTS.md` are planned and are not present in this
repository copy. When implemented, the branding service will compose with this
tenant service: it will call `getActiveTenant(slug)` to verify the tenant before
retrieving branding, and the public configuration service will combine the
verified tenant record with validated branding into an allowlisted public
object. The configuration service will require the injected tenant service to
expose `getActiveTenant(slug)`; it will not require
`getPublicTenantContext()`.

The planned branding helper will reuse the verified record without another
registry lookup. Its caller must pass the record returned by the trusted tenant
service: structure alone cannot prove where an arbitrary object came from. The
helper is an internal service boundary, not authentication or authorization.

## 16. Local testing instructions

From the `backend` directory:

```
cd backend
npm test
```

This runs the full backend test suite with the Node.js test runner. It needs
the installed backend dependencies, but no MongoDB server, no internet access,
no external APIs and no environment secrets. To run only the tenant service
tests:

```
node --test backend/tests/tenant.service.test.js
```

## 17. Current limitations

- The official database package (`database/src/index.js`) and Siddharth's
  service composition (`backend/src/services.js`) are not present in this
  Godson checkout. Express integration therefore uses a dependency-injected
  adapter and mock tests only. Live combined-checkout and live MongoDB
  verification remain pending.
- Tenant existence and status are intended to be validated against the master
  database through Rojin's repository and Siddharth's tenant service. Tenant
  database assignment (`_internal.database`) is stored by the database layer,
  but per-tenant connection management is not implemented here.
- Hostname resolution, candidate `req.tenantContext`, verified frozen
  `req.tenant`, `GET /api/v1/tenant` (three public fields),
  `GET /api/v1/tenant/context` (candidate-only, no database query), request
  validation, rate limiting, and trust-proxy configuration are implemented and
  covered by automated tests.
- The server lifecycle imports the official lifecycle through the adapter and
  uses fake connections/containers in tests. It does not require a running
  MongoDB. The default startup path fails safely and stays not ready while the
  official package is absent.
- Slug contract and record structure remain subject to team confirmation.
- Tests with mocked repositories do not establish real MongoDB isolation.
- Branding persistence, the `findByTenantId(tenantId)` branding repository,
  per-tenant connection management, and tenant database isolation remain
  unimplemented in this copy.
- Authentication (JWT, password storage, sessions), RBAC, billing and
  tenant-management APIs are planned only; see `docs/AUTH_CONTRACT.md` and
  `docs/API_CONTRACT.md`.
- Frontend integration has not been verified against a frontend in this
  working tree. See `docs/API_CONTRACT.md` for the hostname-based API contract.

## 18. Pending integration dependencies

- Rojin's official database package at `database/src/index.js` with
  `connectMasterDatabase`, `getMasterConnection`, `closeMasterDatabase`, and
  `createMasterDatabaseProvider({ masterConnection })` returning
  `tenantRepository.findBySlug(slug)` and
  `tenantBrandingRepository.findByTenantId(tenantId)`.
- Siddharth's `backend/src/services.js` with `createServices(repositories)` and a
  tenant service exposing `getActiveTenant(slug)`. The actual `createServices`
  requires both `tenantRepository` and `brandingRepository`; the adapter passes
  Rojin's `tenantBrandingRepository` as `brandingRepository`.
- ServiceError contract confirmation between Godson and Siddharth: current
  Godson uses internal `message` and explicit `publicMessage`; Siddharth's
  branch uses public-safe `message`, private `internalMessage`, and legacy 4xx
  fallback. The four original cross-branch failing assertions are recorded in
  `docs/WEEK_1_EXPRESS_INTEGRATION.md`; the mismatch is not resolved.
- Live MongoDB and combined-checkout verification after the official package and
  service modules are present.
- Rojin's branding persistence and `findByTenantId(tenantId)` repository.
- Team review of the implemented error-code mapping in
  `backend/src/middleware/error.middleware.js` and documented in
  `docs/API_CONTRACT.md` (implementation and tests are complete).
- Implementation of the planned authentication endpoints documented in
  `docs/AUTH_CONTRACT.md`.
- Coordination of the frontend API hostname and development port.

## 19. Decisions requiring team approval

- Slug pattern and length limits (`/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/`, 1–63 chars).
- Error codes and HTTP status metadata.
- Public metadata allowlist fields.
- Tenant record `id` normalization from Mongoose `_id` with Rojin.
- Default branding colours and fallback behaviour.

Implemented functionality in this Godson checkout: `ServiceError`, tenant slug
utility, Express app, hostname resolution, candidate and verified request
context, registry-backed tenant middleware, the dependency-injected tenant
registry adapter, implemented API endpoints with the three-field verified
response, request validation helpers, rate limiting, trust proxy configuration,
error handling, and mock/unit/integration tests. Duplicate local model,
repository, service, container, and master-connection files were removed.
Official database and service modules remain external dependencies, so live
integration is not complete. Planned work (authentication, RBAC, branding,
billing and tenant management) is documented in `docs/API_CONTRACT.md` and
`docs/AUTH_CONTRACT.md`. Decisions that still require team approval are listed
above.
