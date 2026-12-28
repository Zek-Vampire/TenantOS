# TenantOS — Node.js service contracts

## Frontend origin · Godson HTTP handoff

Keep one `PATCH /api/v1/tenant/frontend-origin` in `backend/src/routes/tenant.routes.js`.
The current `frontendOriginBodySchema` is optional. In
`backend/src/validators/validation.js`, validateCompiled treats null as absent.
The route then passes undefined to M2. Until the validator preserves null,
a valid removal request will fail with 400.

Use a route-specific schema or an opt-in nullable field in the schema compiler
and validator. Require an own frontendOrigin field on a plain JSON object.
Preserve explicit null through req.validated.body. Otherwise require a nonblank
string. Reject missing bodies, {}, undefined, arrays, other types, unknown fields
and body-supplied identity or database selectors with 400. Keep other schemas'
null behavior unchanged.

Run registry tenant resolution from the verified Host, tenant CORS,
authentication, principal tenant match, current Origin validation and exact
owner/admin authorization before mutation. Keep the current call to
createTenantIntegration({ tenantService }).updateFrontendOrigin with
tenantId from req.tenant.id and frontendOrigin from req.validated.body.
The canonical runtime resolves a missing slug privately by ID. Only trusted
server code may supply a verified slug. The alternate tenant-registry.adapter.js
must use the canonical hooks or preserve the resolver, forward the slug and
inject the same database normalizer.

| Request body | Expected HTTP result after authorization |
|---|---|
| `{"frontendOrigin":"https://Workspace.example:8443/"}` | 200 with `https://workspace.example:8443` |
| `{"frontendOrigin":null}` | 200 with explicit null |
| Missing, `{}`, `{"frontendOrigin":""}`, malformed URL or extra field | 400 without a write |

Removal success must serialize as

```json
{"success":true,"data":{"tenant":{"slug":"acme","name":"Acme","status":"active","frontendOrigin":null}}}
```

The M2 service uses the canonical normalizer for strings. HTTPS is required
except explicit development HTTP on localhost, 127.0.0.1 or the matching
tenant.localhost. Null bypasses normalization. Both operations recheck
the active slug and ID. The repository receives { tenantId, frontendOrigin }
with an own undefined value only for removal. Rojin 585cfa2 matches ID,
active status and the exact database assignment in the atomic write.
A missed predicate yields 404. An inactive precheck yields 403. Malformed
receipts fail with 500 and repository outages with 503. The response uses
the confirmed post-write public fields. Ordinary reads may omit an unset origin.

Add route regressions for both authorized roles, omitted body, empty object,
empty string, explicit null, invalid strings, wrong tenant, missing credentials,
Member denial, stale Origin, private-field exclusion and normalized responses.
Use a trusted slug resolver and current service fixtures. Assert a successful
status before testing redaction. Removal disables subsequent browser writes
from the old origin. Agree on a trusted recovery path before rollout.
Never fall back to CLIENT_URL or exempt a missing Origin.

## Current handoff for Godson

| HTTP GET | Method | Meaning |
|---|---|---|
| `/api/v1/tenant/context` | Hostname middleware only | Candidate slug and hostname |
| `/api/v1/tenant` | `tenantService.getPublicTenantContext(req.tenantContext.slug)` | Verified active identity |
| `/api/v1/tenant/config` | `tenantConfigService.getPublicTenantConfig(req.tenantContext.slug)` | Verified identity and branding if retained |

Await the method and send its result as data. The identity success body is

```json
{"success":true,"data":{"slug":"acme","name":"Acme","status":"active"}}
```

The separate configuration success body is

```json
{
  "success": true,
  "data": {
    "slug": "acme",
    "name": "Acme",
    "status": "active",
    "branding": {
      "displayName": "Acme",
      "primaryColor": "#123456",
      "secondaryColor": "#ABCDEF",
      "logoUrl": "",
      "supportEmail": ""
    }
  }
}
```

Godson's published GET /tenant projects slug, name and status explicitly.
The service public context and GET /tenant/config also include frontendOrigin
when configured. Preserve that field if adopting the shared projection.
Keep registry internals private and forward failures to branded error middleware.

## Current handoff for Nitesh

Keep the tenant hostname on API calls. Use /tenant/context only to identify
a candidate. Verify through /tenant before accepting an active tenant.
Coordinate the separate /tenant/config read with Godson. Change the current
config mapping in frontend/src/services/endpoints.js from /tenant and enable
both verified reads in the live allowlist when deployed. Consume data exactly
as shown above. Do not depend on id, userCount, plan or feature flags.

Clear previous tenant data and branding on tenant changes or verification
failures. Show tenant unavailable for 404 and inactive for 403. Preserve
400, 500 and 503 as errors. Never convert failures into a successful mock,
cached identity or hostname fallback. Active tenant identity does not
authenticate a user.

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
exactly `active`. Fail-closed: suspended, provisioning and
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
containing only the explicitly allowlisted public fields (`slug`, `name`, `status`, optional `frontendOrigin`).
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

Only null indicates an absent tenant (404). An undefined result is malformed
(500). The official repository normalizes MongoDB _id into a string.
The optional synchronous `isValidTenantId(id)` predicate supplied through
createServices must return true for valid IDs. The integration uses 24
lowercase hexadecimal characters. Validation follows the lookup, keeping
record errors distinct from repository failures. The generic service
supports nonempty string IDs when the predicate is absent.

The optional private _internal.database assignment is required only for
tenant database access. Public identity and master branding do not need it.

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
- `undefined`, arrays, or non-object records (500 `INVALID_TENANT_RECORD`).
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

Only `active` tenants pass `getActiveTenant()`. Suspended, provisioning and
unexpected statuses are all rejected (403 `TENANT_INACTIVE`).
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

- `Error.message` is always set to the public-safe message, so any transport
  layer reading `err.message` directly (such as Express error middleware)
  does not leak internal details.
- `getPublicMessage()` returns approved text or null. `internalMessage` and `cause` are private.
- `toJSON()` produces the standard API error body using the public-safe message.

Godson's centralized error handler should use `err.getPublicMessage()` (or
`err.message`, which this service guarantees is safe) rather than reading
internal error details directly.

## 12. Public metadata allowlist

`getPublicTenantContext` uses an explicit allowlist: `['slug', 'name', 'status', 'frontendOrigin']`.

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

In the combined application, `src/tenant-integration.js` calls
`createMasterDatabaseProvider({ masterConnection })` and passes tenantRepository
and tenantBrandingRepository (as brandingRepository) to createServices.
Controllers should use the resulting shared container.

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

## 17. Current verification boundary

See the [services handoff](DAY_5_SERVICES.md) for tests and pending integration.
Both repositories exist on Rojin's branch. They remain absent from this
checkout. The tenant and branding services are implemented and locally
tested with injected repositories. Live MongoDB and frontend behavior remain
unverified. The public allowlist is approved. Coordinate HTTP deployment
and the auth and RBAC proposal with the relevant owners.
