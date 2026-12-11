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
| Express app, routes, middleware, controllers | Member 1 (Godson) | HTTP layer, hostname parsing, tenant-context extraction | Not present in this branch; integration pending |
| Node.js business services | Member 2 (Siddharth) | Tenant lookup, validation, status checks, public metadata | Implemented here |
| MongoDB schemas, connections, repositories | Member 4 | Master tenant registry, `findBySlug(slug)` implementation | Not implemented here |

## 3. Day 1 directory structure

```
TenantOS/
├── backend/
│   ├── src/
│   │   ├── modules/
│   │   │   └── tenant/
│   │   │       └── tenant.service.js   (createTenantService factory)
│   │   └── utils/
│   │       └── service-error.js        (ServiceError class)
│   └── tests/
│       ├── fixtures/
│       │   └── tenant.repository.mock.js (injectable test repository)
│       └── tenant.service.test.js      (native node:test suite)
└── docs/
    └── NODE_SERVICE_CONTRACTS.md       (this document)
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
and exposes the required method before creating the service, throwing a
`ServiceError` (`TENANT_REPOSITORY_FAILURE`, 503) on invalid input.

Factory argument validation handles all of the following consistently,
without allowing raw destructuring TypeErrors:

- `createTenantService()` — no arguments
- `createTenantService(null)` — null argument
- `createTenantService({})` — empty object
- `createTenantService({ tenantRepository: null })` — null repository
- `createTenantService({ tenantRepository: {} })` — repository missing `findBySlug`

All produce `TENANT_REPOSITORY_FAILURE` (503).

## 5. Public service method signatures

All methods are asynchronous and receive primitive values only — never Express
request/response objects.

### `getTenantBySlug(slug)`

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

Returns the tenant record on success.

### `getActiveTenant(slug)`

```js
const tenant = await service.getActiveTenant('acme-corp');
```

Retrieves the tenant via `getTenantBySlug()` and verifies its status is
exactly `active`. Fail-closed: suspended, provisioning, missing, and
unexpected statuses are all rejected (403 `TENANT_INACTIVE`).

Returns the active tenant record on success.

### `getPublicTenantContext(slug)`

```js
const context = await service.getPublicTenantContext('acme-corp');
// { slug: 'acme-corp', name: 'Acme Corporation' }
```

Retrieves an active tenant and returns a new object containing only the
explicitly allowlisted public fields (`slug`, `name`). Never returns the full
database record; never exposes credentials, database names, connection strings,
or private configuration.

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

## 8. Proposed repository interface

Member 4's Mongoose repository should expose:

```js
async function findBySlug(slug) {
  // returns a tenant record, null when not found, or rejects on failure
}
```

Contract:
- Returns a tenant record when a match exists.
- Returns `null` when no match exists.
- Rejects the promise when the repository operation fails.

Member 4's Mongoose implementation may use `_id` internally and should
normalize it into the agreed `id` field of the repository contract. The exact
record structure must be confirmed with Member 4 before integration.

No real MongoDB schemas, connections, or repositories are implemented here.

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
| TENANT_REPOSITORY_FAILURE | 503 | Repository operation failed or missing/invalid repository dependency |

These are proposed integration conventions, not pre-existing repository
contracts.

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

- `Error.message` is always set to the public-safe message, so any transport
  layer reading `err.message` directly (such as Express error middleware)
  does not leak internal details.
- `getPublicMessage()` returns the safe public message.
- `toJSON()` produces the standard API error body using the public-safe message.

Godson's centralized error handler should use `err.getPublicMessage()` (or
`err.message`, which this service guarantees is safe) rather than reading
internal error details directly.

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
- Repository records are never mutated.
- No global tenant state and no caching on Day 1.
- Production code never imports the test mock repository.
- No real secrets appear in source, tests, or documentation.

## 14. Dependency injection examples

Creating the service with the mock repository (tests only):

```js
const { createTenantService } = require('../src/modules/tenant/tenant.service');
const { createTenantRepositoryMock } = require('../fixtures/tenant.repository.mock');

const repository = createTenantRepositoryMock();
const service = createTenantService({ tenantRepository: repository });
```

Future production example (Member 4's repository adapter, documentation only):

```js
const { createTenantService } = require('./tenant.service');
const tenantRepository = require('./tenant.repository'); // Member 4 implementation

const service = createTenantService({ tenantRepository });
```

## 15. Example integration for Godson's middleware (documentation only)

Godson's middleware establishes `req.tenantContext = { slug, hostname }`. A
future route handler could use the service like this:

```js
// Example only — not part of this implementation.
app.get('/api/v1/tenant', async (req, res, next) => {
  try {
    const { slug } = req.tenantContext;
    const context = await tenantService.getPublicTenantContext(slug);
    res.json({ success: true, data: context });
  } catch (err) {
    next(err);
  }
});
```

Godson's centralized error handler could consume `ServiceError`:

```js
app.use((err, req, res, next) => {
  if (err instanceof ServiceError) {
    return res.status(err.statusCode).json({
      success: false,
      error: { code: err.code, message: err.getPublicMessage() },
    });
  }
  res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
});
```

Always use `err.getPublicMessage()` to avoid leaking internal details. While
this service sets `err.message` to the public-safe message, other error
sources may not.

These examples appear in documentation only. No Express middleware or route
files are created or modified here.

## 16. Example repository adapter for Member 4 (documentation only)

```js
// Example only — Member 4's production implementation, not part of Day 1.
const Tenant = require('./models/Tenant');

async function findBySlug(slug) {
  const doc = await Tenant.findOne({ slug }).lean();
  if (!doc) return null;
  return {
    id: String(doc._id), // normalize Mongoose _id into the contract
    slug: doc.slug,
    name: doc.name,
    status: doc.status,
  };
}

module.exports = { findBySlug };
```

## 17. Local testing instructions

From the repository root:

```
node --test backend/tests/tenant.service.test.js
```

Requirements: Node.js only. No Express, MongoDB, internet access, external
APIs, environment secrets, or third-party testing frameworks.

## 18. Current limitations

- Tenant existence, activity, and database assignment are not validated
  against a real master tenant registry (Member 4's repository is absent).
- Godson's Express middleware is not integrated (his backend files are not
  present in this branch).
- No real MongoDB schemas, connections, or repositories are implemented.
- Slug contract and record structure are proposed conventions pending team
  confirmation with Member 4.
- Mocked tests do not establish real MongoDB isolation.

## 19. Pending integration dependencies

- Member 4's Mongoose `findBySlug(slug)` repository implementation.
- Confirmation of the tenant record contract with Member 4.
- Godson's Express middleware integration wiring the slug into the service.
- Confirmation of error-code mapping in Godson's centralized error handler.

## 20. Decisions requiring team approval

- Slug pattern and length limits (`/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/`, 1–63 chars).
- Error codes and HTTP status metadata.
- Public metadata allowlist fields.
- Tenant record `id` normalization from Mongoose `_id`.

Implemented functionality: `ServiceError`, `createTenantService`, mock
repository, unit tests, and this documentation. Proposed future integration is
clearly distinguished and appears in documentation only.
