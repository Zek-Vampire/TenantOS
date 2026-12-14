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
| Express app, routes, middleware, controllers | Member 1 (Godson) | HTTP layer, hostname parsing, tenant-context extraction | Hostname configuration is defined in Godson's backend; integration with this development copy is pending |
| Node.js business services | Member 2 (Siddharth) | Tenant lookup, validation, status checks, public metadata, branding, public configuration | Implemented here |
| MongoDB schemas, connections, repositories | Member 4 (Rojin) | Master tenant registry, `findBySlug(slug)` implementation | Tenant repository exists in Rojin's branch; not integrated here |

## 3. Day 1 directory structure

```
TenantOS/
├── backend/
│   ├── src/
│   │   ├── modules/
│   │   │   └── tenant/
│   │   │       ├── tenant.service.js       (createTenantService factory)
│   │   │       ├── branding.validator.js   (validateBranding)
│   │   │       ├── branding.service.js     (createBrandingService)
│   │   │       └── tenant-config.service.js (createTenantConfigService)
│   │   └── utils/
│   │       └── service-error.js            (ServiceError class)
│   └── tests/
│       ├── fixtures/
│       │   ├── tenant.repository.mock.js   (injectable test repository)
│       │   └── branding.repository.mock.js (injectable test repository)
│       ├── tenant.service.test.js          (tenant service tests)
│       ├── branding.validator.test.js      (branding validator tests)
│       ├── branding.service.test.js        (branding service tests)
│       └── tenant-config.service.test.js   (public configuration tests)
└── docs/
    ├── NODE_SERVICE_CONTRACTS.md           (Day 1 tenant service contracts)
    └── TENANT_BRANDING_CONTRACTS.md        (Day 2 branding contracts)
```

No production module imports the mock repository. The mock exists exclusively
under `backend/tests/fixtures/`.

## 4. Service factory signature

File: `backend/src/modules/tenant/tenant.service.js`

```js
const { createTenantService } = require('./tenant.service');

const service = createTenantService({ tenantRepository });
```

`tenantRepository` (required): an object exposing an asynchronous
`findBySlug(slug)` method. The factory validates that the dependency exists
and exposes the required method before creating the service.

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
// { slug: 'acme-corp', name: 'Acme Corporation' }
```

Retrieves an active tenant via `getActiveTenant()` and returns a new object
containing only the explicitly allowlisted public fields (`slug`, `name`).
Never returns the full database record; never exposes credentials, database
names, connection strings, or private configuration. This is the only method
safe to serialize into an HTTP response.

For dynamic theming, use the branding and public configuration services
documented in `docs/TENANT_BRANDING_CONTRACTS.md` instead of calling these
internal methods directly from an HTTP controller.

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
  "name": "Acme Corporation"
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

Rojin has implemented `createTenantRepository({ Tenant })` with a
`findBySlug(slug)` method in his branch. It is structurally compatible with
the existing tenant service, which accepts a repository exposing that
method. The repository has not been integrated into Siddharth's development
copy; the service tests here continue to use injected fixtures.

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

Rojin's Mongoose implementation may use `_id` internally and should
normalize it into the agreed `id` field of the repository contract. The exact
record structure must be confirmed with Rojin before integration.

The repository exists in Rojin's branch, but no real MongoDB repository or
database integration has been demonstrated in this development copy.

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
| `ServiceError` (any status) | its `code` | its `publicMessage` (`message` when none is given), in every environment |
| `TenantHostnameError` | its `code` | its fixed sentence |
| Invalid JSON body | `INVALID_JSON` | `Request body contains invalid JSON` |
| Any other error with a 4xx status | `ERROR` | a fixed sentence chosen by status, or `Request failed` |
| Any other error with a 5xx status | `INTERNAL_ERROR` | `Internal server error` in production; the original text in development |

Rules that follow from this:

- A `code` property on an arbitrary error is never trusted, so system codes such
  as `ENOENT`, `EACCES`, `E11000` and `ECONNREFUSED` never reach a client.
- `error.stack` is added only when `NODE_ENV=development`.
- The 5xx log line is redacted with `backend/src/utils/log-redaction.js`; no
  connection string, credential or absolute path is written to it.
- The 404 body uses the path only (no query string), cut to 200 characters, and
  still sends `NOT_FOUND`.
- `GET /api/v1/health` returns `success` and `message` only. It does not name the
  environment.

## 12. Public metadata allowlist

`getPublicTenantContext` uses an explicit allowlist: `['slug', 'name']`.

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

Production composition example (documentation only; the repository is in
Rojin's branch and is not integrated into this copy):

```js
const { createTenantService } = require('./tenant.service');
const tenantRepository = require('./tenant.repository'); // Rojin's implementation

const service = createTenantService({ tenantRepository });
```

## 15. Relationship to branding service

Day 2 adds a branding validator, a branding service, and a public tenant
configuration service, documented separately in
`docs/TENANT_BRANDING_CONTRACTS.md`. The branding service composes with this
tenant service: it calls `getActiveTenant(slug)` to verify the tenant before
retrieving branding, and the public configuration service combines the
verified tenant record with validated branding into an allowlisted public
object. The configuration service requires the injected tenant service to
expose `getActiveTenant(slug)`; it does not require
`getPublicTenantContext()`.

The branding helper used to reuse the verified record performs structural
checks without making another registry lookup. Its caller must pass the
record returned by the trusted tenant service: structure alone cannot prove
where an arbitrary object came from. The helper is an internal service
boundary, not authentication or authorization. These contracts are covered
by isolated unit tests; they do not demonstrate Express integration,
production repository behavior, or production security.

## 16. Local testing instructions

From the repository root:

```
node --test backend/tests/tenant.service.test.js
```

Requirements: Node.js only. No Express, MongoDB, internet access, external
APIs, environment secrets, or third-party testing frameworks.

## 17. Current limitations

- Tenant existence, activity, and database assignment are not validated
  against a real master tenant registry in this development copy; Rojin's
  compatible tenant repository exists in his branch but is not integrated
  here.
- Godson's hostname configuration is documented above, but actual Express
  middleware and application integration have not been demonstrated here.
- No real MongoDB schemas, connections, or repositories are integrated into
  this development copy.
- Slug contract and record structure remain subject to confirmation with
  Rojin.
- Mocked tests do not establish real MongoDB isolation.
- Branding persistence, the `findByTenantId(tenantId)` branding repository,
  per-tenant connection management, and tenant database isolation remain
  unimplemented in this copy (owned by Rojin).
- Frontend integration has not been demonstrated. The current frontend API
  base URL targets reserved `api.tenantos.local`; see the integration notes
  in `docs/TENANT_BRANDING_CONTRACTS.md`.

## 18. Pending integration dependencies

- Integration of Rojin's existing Mongoose `findBySlug(slug)` repository
  from his branch into this development copy.
- Rojin's branding persistence and `findByTenantId(tenantId)` repository.
- Confirmation of the tenant record contract with Rojin.
- Express application integration that passes the validated middleware slug
  to the service.
- Confirmation of error-code mapping in Godson's centralized error handler.
- Implementation and coordination of the proposed `GET /api/v1/tenant`
  endpoint. The existing `GET /api/v1/tenant/context` endpoint remains
  unchanged.
- Coordination of the frontend API hostname and development port.

## 19. Decisions requiring team approval

- Slug pattern and length limits (`/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/`, 1–63 chars).
- Error codes and HTTP status metadata.
- Public metadata allowlist fields.
- Tenant record `id` normalization from Mongoose `_id` with Rojin.
- Default branding colours and fallback behaviour.

Implemented functionality: `ServiceError`, `createTenantService`, mock
repository, unit tests, and this documentation. Proposed future integration is
clearly distinguished and appears in documentation only.
