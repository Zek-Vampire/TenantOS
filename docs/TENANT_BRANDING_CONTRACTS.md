# TenantOS — Tenant Branding Contracts (Member 2 / Day 2)

## 1. Day 2 objective

Implement a secure, reusable, and independently testable tenant branding and
public configuration service layer that supports the trainer's Week 2 dynamic
theming requirement.

The intended workflow:

```
Browser visits acme.tenantos.local
                |
                v
Godson resolves the candidate tenant slug
                |
                v
Siddharth's tenant service validates the tenant (getActiveTenant)
                |
                v
Siddharth's branding service retrieves branding (getTenantBranding)
                |
                v
Rojin's future branding repository (findByTenantId)
                |
                v
Siddharth's public configuration service (getPublicTenantConfig)
                |
                v
Godson's API controller (GET /api/v1/tenant)
                |
                v
Nitesh's React TenantContext
                |
                v
Tenant-specific colours and logo
```

The Day 2 implementation works independently using injected repository
fixtures. It does not require Express, MongoDB, or external services to
execute the tests.

## 2. Relationship to the trainer's Week 2 requirements

| Week 2 requirement | Day 2 contribution | Owner | Status |
|--------------------|--------------------|-------|--------|
| Backend data segregation | Tenant-verified branding retrieval via `findByTenantId(tenantId)` | Siddharth / Rojin | Branding repository pending; compatible tenant `findBySlug(slug)` repository exists in Rojin's branch but is not integrated here |
| Frontend dynamic theming | Public tenant configuration with validated branding fields | Siddharth / Nitesh | Service defined; frontend integration pending |
| Mid-project review: cross-tenant JWT rejection | Not implemented (JWT/RBAC owned by Godson / later days) | Godson | Pending |
| Mid-project review: two tenant subdomains, different branding | Not implemented (integration pending) | All | Pending |

Day 2 does not complete Week 2. It establishes the business-service
foundation for dynamic theming only.

## 3. Team ownership boundaries

- **Member 2 (Siddharth)**: Branding validator, branding service, public
  tenant configuration service, service contracts, unit tests, documentation.
- **Member 4 (Rojin)**: Pending production branding repository
  (`findByTenantId(tenantId)`), Mongoose schemas, database connections,
  tenant database isolation.
- **Member 1 (Godson)**: Express routes, controllers, middleware, API
  integration (`GET /api/v1/tenant`).
- **Member 3 (Nitesh)**: React frontend, TenantContext, dynamic theming.

Rojin has implemented `createTenantRepository({ Tenant })` with
`findBySlug(slug)` in his branch. It is structurally compatible with the
tenant service but has not been integrated into Siddharth's development copy.
The branding repository and branding persistence remain pending. Member 2
does not implement branding mutations, database connections, authentication,
or frontend code.

## 4. Updated file structure

```
TenantOS/
├── backend/
│   ├── src/
│   │   ├── modules/
│   │   │   └── tenant/
│   │   │       ├── tenant.service.js       (Day 1, createTenantService)
│   │   │       ├── branding.validator.js   (Day 2, validateBranding)
│   │   │       ├── branding.service.js     (Day 2, createBrandingService)
│   │   │       └── tenant-config.service.js (Day 2, createTenantConfigService)
│   │   └── utils/
│   │       └── service-error.js            (Day 1, ServiceError)
│   └── tests/
│       ├── fixtures/
│       │   ├── tenant.repository.mock.js   (Day 1)
│       │   └── branding.repository.mock.js (Day 2)
│       ├── tenant.service.test.js          (Day 1 + regression)
│       ├── branding.validator.test.js      (Day 2)
│       ├── branding.service.test.js        (Day 2)
│       └── tenant-config.service.test.js   (Day 2)
└── docs/
    ├── NODE_SERVICE_CONTRACTS.md           (Day 1)
    └── TENANT_BRANDING_CONTRACTS.md        (Day 2, this document)
```

No production module imports a test fixture.

## 5. Branding validator contract

File: `backend/src/modules/tenant/branding.validator.js`

Exported function:

```js
const { validateBranding, buildDefaultBranding } = require('./branding.validator');

const branding = validateBranding(brandingRecord);
```

`validateBranding(branding)`:
- Accepts only an object with exactly the allowlisted branding properties.
- Rejects `null`, arrays, and non-object values.
- Requires all five properties as own properties (prototype-inherited
  values are rejected).
- Rejects unexpected properties.
- Uses a fixed safe message for unexpected properties; property names and
  repository values are not copied into public error messages.
- Constructs and returns a fresh validated object; never mutates input.
- Throws `ServiceError` (`INVALID_BRANDING_RECORD`, 500) on malformed data.
- Treats malformed stored branding as a server-side data integrity problem.

`buildDefaultBranding(tenantName)`:
- Returns default branding for an active tenant without custom branding.
- Uses `tenantName` only when it satisfies the full display-name contract;
  otherwise uses the safe fallback `'Tenant'`.
- Validates the completed default object with `validateBranding`.
- Returns a fresh object on every invocation.

Also exported for testing: `validateColor`, `validateDisplayName`,
`validateLogoUrl`, `validateSupportEmail`, `ALLOWLISTED_BRANDING_FIELDS`,
`DEFAULT_PRIMARY_COLOR`, `DEFAULT_SECONDARY_COLOR`.

## 6. Supported branding fields

| Field | Requirement |
|-------|-------------|
| `displayName` | nonempty plain-text string, max 100 chars, no control chars or angle brackets |
| `primaryColor` | six-digit hex colour with leading `#` |
| `secondaryColor` | six-digit hex colour with leading `#` |
| `logoUrl` | empty string, or absolute HTTPS URL (max 2048 chars) |
| `supportEmail` | empty string, or syntactically valid email (max 254 chars) |

These match the branding properties consumed by Nitesh's frontend
(`TenantContext`).

## 7. Validation rules and length limits

### Display name
- Must be a primitive string.
- Must not be empty or whitespace-only.
- Maximum length: 100 characters.
- Control characters rejected.
- Angle brackets rejected so tag-like or incomplete markup is not accepted.
- Arrays and nested objects rejected.
- No arbitrary markup permitted.

### Colours (`primaryColor`, `secondaryColor`)
- Must be primitive strings.
- Six-digit hexadecimal format with leading `#` (e.g. `#2563EB`).
- Case-insensitive input; normalized to uppercase hex digits after
  validation.
- Reject named colours (`red`), short hex (`#12345`), `rgb()`, `var()`,
  `url()`, CSS expressions, semicolons, additional declarations,
  non-string values.

### Logo URL
- Empty string accepted (no custom logo).
- A properly formed absolute HTTPS URL accepted after checking the original
  string for the required scheme and authority separators.
- Reject `javascript:`, `data:`, `file:`, `blob:`, `http:`, relative,
  protocol-relative, leading/trailing or embedded whitespace, control
  characters, backslashes, missing hostnames, malformed authority
  separators, and embedded usernames or passwords.
- Encoded spaces such as `%20` are accepted; raw whitespace is not silently
  normalized.
- Maximum length: 2048 characters.
- No network request or DNS lookup is made. Syntax validation does not prove
  that a destination or the image contents are trustworthy.

### Support email
- Only the exact empty string represents absence; whitespace-only values
  are rejected.
- Lightweight syntax validation supports ordinary business contact
  addresses, including plus signs and underscores in the local part, rather
  than every theoretically valid email representation.
- Rejects whitespace, control characters, multiple or missing `@` parts,
  malformed dots, and empty or malformed domain labels.
- Maximum length: 254 characters.
- No DNS validation, mailbox verification, or email delivery is performed.

## 8. Branding repository interface and integration status

The proposed branding repository is defined by contract; Rojin's
`findByTenantId(tenantId)` branding repository and persistence remain pending.
This is separate from his existing tenant repository, which exposes
`findBySlug(slug)` in his branch but is not integrated into this development
copy.

```js
async function findByTenantId(tenantId)
```

Contract:
- Returns `{ tenantId, branding }` when custom branding exists.
- Returns `null` when the active tenant has no custom branding.
- Rejects the promise when the repository operation fails.

`tenantId` is a normalized string (e.g. `tenant-acme-001`), originating
from the verified active tenant record — never from the frontend.

Rojin determines whether branding is stored in the master tenant
registry, a separate master collection, or the tenant's isolated database.
The service remains independent of that decision.

No branding MongoDB repository, Mongoose schema, or database connection is
implemented in Day 2. The existing tenant repository in Rojin's branch does
not establish branding persistence or MongoDB isolation in this copy.

## 9. Tenant ownership requirements

- The `tenantId` used for the repository query originates from the
  verified active tenant record obtained through `getActiveTenant()`.
- Before querying, the internal helper requires an object with own `id`,
  `slug`, `name`, and `status` fields; the ID and name must be nonempty
  strings, the slug must satisfy the tenant slug contract, and status must
  equal `active`.
- Structural checks do not establish the provenance of an arbitrary object.
  The helper must receive a record returned by the trusted tenant service;
  it is not an authentication or authorization mechanism.
- Never use an arbitrary frontend `tenantId`, a request body `databaseName`,
  an unverified tenant header, a global tenant variable, or a hardcoded
  production tenant identity.
- The returned branding record's `tenantId` must match the verified
  tenant's `id` exactly.
- A mismatched record is rejected with `BRANDING_TENANT_MISMATCH` (500).
- Another tenant's branding is never returned.

## 10. Default branding behavior

Default branding is returned only when:

1. The tenant has been verified as active (`getActiveTenant` succeeded), and
2. The branding repository explicitly returns `null`.

Default branding:

```js
{
  displayName: verifiedTenant.name, // when valid; otherwise 'Tenant'
  primaryColor: '#4F46E5',
  secondaryColor: '#0EA5E9',
  logoUrl: '',
  supportEmail: ''
}
```

- `displayName` uses the verified tenant name only when it passes the
  display-name rules (nonempty, at most 100 characters, no control
  characters or angle brackets); otherwise it is `'Tenant'`. The registered
  tenant name itself is not changed.
- The completed default object passes the same validator as custom branding.
- A fresh object is returned on every invocation (no shared mutable state).
- No fictional company name is hardcoded; no support email is invented.

Default branding is NOT returned when:
- The tenant does not exist.
- The tenant is suspended or provisioning.
- The repository is unavailable.
- The repository returns malformed data.
- The repository returns `undefined` instead of `null` or a record.
- The branding record belongs to another tenant.

Operational failures and data integrity errors remain visible; they are not
disguised as successful branding retrieval.

## 11. Repository failure behavior

All unexpected repository failures — including `ServiceError` instances
thrown by the repository — are sanitized at the service boundary:

- The original error is preserved only as the internal `cause`.
- A standardized `BRANDING_REPOSITORY_FAILURE` (503) error is thrown.
- The public message is generic: `"Unable to retrieve tenant branding"`.
- Database credentials, connection strings, and stack traces are never
  exposed publicly.
- Repository-supplied `ServiceError` instances are not trusted; they are
  wrapped like any other failure.

## 12. Branding service factory and method signatures

File: `backend/src/modules/tenant/branding.service.js`

### Factory

```js
const { createBrandingService } = require('./branding.service');

const service = createBrandingService({
  tenantService,
  brandingRepository,
});
```

`tenantService` (required): object exposing `getActiveTenant(slug)`.
`brandingRepository` (required): object exposing `findByTenantId(tenantId)`.

Dependency configuration errors use `SERVICE_CONFIGURATION_ERROR` (500).

### Public method

#### `getTenantBranding(slug)`

```js
const branding = await service.getTenantBranding('acme-corp');
```

Workflow:
1. Resolves the slug through `tenantService.getActiveTenant(slug)` —
   validates slug, checks existence, fail-closes on non-active status.
2. Obtains the verified tenant ID.
3. Queries `brandingRepository.findByTenantId(tenantId)`.
4. Distinguishes missing configuration (`null`) from repository failure.
5. Verifies returned branding ownership (`tenantId` match).
6. Validates the branding object (`validateBranding`).
7. Returns a fresh allowlisted result.

### Internal method

#### `getBrandingForVerifiedTenant(tenantRecord)`

```js
const branding = await service.getBrandingForVerifiedTenant(tenantRecord);
```

- Internal helper; operates on an already-verified active tenant record.
- Skips the tenant registry lookup (used by the public configuration
  service to avoid duplicate lookups).
- Argument must originate from `getActiveTenant()`; arbitrary objects must
  not be treated as authenticated tenant contexts.
- Checks own required fields, valid slug shape, nonempty string identity
  values, and exact active status before the branding repository is queried.
- This structural validation cannot prove provenance. Trusted internal
  wiring must pass the tenant-service result, and the helper is not a
  substitute for authentication or authorization.
- Never exposed directly to HTTP clients.

## 13. Public configuration service signatures

File: `backend/src/modules/tenant/tenant-config.service.js`

### Factory

```js
const { createTenantConfigService } = require('./tenant-config.service');

const service = createTenantConfigService({
  tenantService,
  brandingService,
});
```

`tenantService` (required): object exposing `getActiveTenant(slug)`.
`brandingService` (required): object exposing
`getBrandingForVerifiedTenant(record)`.

Dependency configuration errors use `SERVICE_CONFIGURATION_ERROR` (500).

### Public method

#### `getPublicTenantConfig(slug)`

```js
const config = await service.getPublicTenantConfig('acme-corp');
```

Workflow:
1. Single call to `tenantService.getActiveTenant(slug)` (validates existence
   and active status; no duplicate lookup).
2. `brandingService.getBrandingForVerifiedTenant(tenantRecord)` reuses the
   verified record (no duplicate registry lookup).
3. Requires all five branding properties as own properties, constructs a
   fresh allowlisted branding object, and validates it with
   `validateBranding` before returning a fresh public object. Missing or
   malformed branding is an explicit `INVALID_BRANDING_RECORD` error; this
   boundary does not invent defaults.

The configuration service requires only `getActiveTenant(slug)` on its
injected tenant service. Extra private branding metadata is filtered, while
missing or invalid public fields fail closed. Dependency injection is a
trust boundary: the tenant service and branding service must be trusted
internal services. The isolated tests do not establish Express integration,
MongoDB isolation, or production security.

## 14. Public response allowlist

The public configuration result contains only:

```js
{
  slug: "acme",
  name: "Acme Corporation",
  branding: {
    displayName: "Acme",
    primaryColor: "#2563EB",
    secondaryColor: "#60A5FA",
    logoUrl: "",
    supportEmail: "support@acme.example"
  }
}
```

Never exposed:
- Internal tenant IDs (unless the team explicitly approves a public ID
  contract).
- Database names, connection strings, credentials.
- `_internal`, raw Mongoose documents, internal repository metadata.
- Private billing configuration, JWT secrets, password hashes.
- User records, permission records.
- Plan information or feature flags (not invented).

The response is constructed from approved fields only; no unrestricted
object spreading of repository records.

## 15. Error codes and status metadata

| Error code | HTTP status | Meaning |
|------------|-------------|---------|
| SERVICE_CONFIGURATION_ERROR | 500 | Missing or invalid service dependency |
| TENANT_NOT_FOUND | 404 | No tenant matches the slug |
| TENANT_INACTIVE | 403 | Tenant exists but is not active |
| INVALID_TENANT_RECORD | 500 | Returned tenant record is malformed |
| INVALID_BRANDING_RECORD | 500 | Returned branding record is malformed |
| BRANDING_TENANT_MISMATCH | 500 | Branding record belongs to another tenant |
| BRANDING_REPOSITORY_FAILURE | 503 | Branding repository operation failed |

Tenant-service errors (`TENANT_NOT_FOUND`, `TENANT_INACTIVE`,
`INVALID_TENANT_RECORD`) propagate unchanged when tenant verification fails.

## 16. Dependency injection examples

Branding service (tests only):

```js
const { createBrandingService } = require('../src/modules/tenant/branding.service');
const { createBrandingRepositoryMock } = require('../fixtures/branding.repository.mock');

const repository = createBrandingRepositoryMock();
const service = createBrandingService({ tenantService, brandingRepository: repository });
```

Public configuration service (tests only):

```js
const { createTenantConfigService } = require('../src/modules/tenant/tenant-config.service');

const service = createTenantConfigService({
  tenantService,
  brandingService,
});
```

Production example (documentation only; Member 4 repository pending):

```js
const { createBrandingService } = require('./branding.service');
const { createTenantConfigService } = require('./tenant-config.service');
const tenantService = require('./tenant.service'); // composed with Member 4 repo
const brandingRepository = require('./branding.repository'); // Member 4 implementation

const brandingService = createBrandingService({ tenantService, brandingRepository });
const configService = createTenantConfigService({ tenantService, brandingService });
```

## 17. Example Acme and Globex configurations

Fictional examples only — not production database results.

Acme (custom blue branding):

```js
{
  slug: 'acme-corp',
  name: 'Acme Corporation',
  branding: {
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: 'https://assets.example.com/acme-logo.svg',
    supportEmail: 'support@acme.example',
  }
}
```

Globex (custom green branding):

```js
{
  slug: 'globex',
  name: 'Globex Corporation',
  branding: {
    displayName: 'Globex',
    primaryColor: '#059669',
    secondaryColor: '#10B981',
    logoUrl: '',
    supportEmail: 'billing@globex.example',
  }
}
```

Hooli (active tenant, default branding):

```js
{
  slug: 'hooli',
  name: 'Hooli',
  branding: {
    displayName: 'Hooli',
    primaryColor: '#4F46E5',
    secondaryColor: '#0EA5E9',
    logoUrl: '',
    supportEmail: '',
  }
}
```

## 18. Proposed Express integration (documentation only)

Proposed public endpoint (not implemented):

```
GET /api/v1/tenant
```

This endpoint may be needed before login so that the login screen can
display tenant branding. It must not expose protected tenant business data.

Future controller (example only — not part of this implementation):

```js
// Both middlewares must run before the handler reads req.tenantContext.slug.
app.get(
  '/api/v1/tenant',
  tenantResolutionMiddleware,
  requireTenant,
  async (req, res, next) => {
    try {
      // Root-domain requests have a null context; requireTenant should reject
      // them before this handler. Keep a guard against an ordering/config bug.
      const tenantContext = req.tenantContext;
      if (!tenantContext || typeof tenantContext.slug !== 'string') {
        return res.status(400).json({
          success: false,
          error: {
            code: 'TENANT_CONTEXT_REQUIRED',
            message: 'A tenant hostname is required',
          },
        });
      }

      const config = await tenantConfigService.getPublicTenantConfig(
        tenantContext.slug,
      );
      res.json({ success: true, data: config });
    } catch (err) {
      next(err);
    }
  },
);
```

The controller should handle service errors using the existing error
middleware and `err.getPublicMessage()`.

The hostname-resolution middleware sets `req.tenantContext` to a validated
slug and hostname for tenant hosts (for example, `acme.tenantos.local`); root
domain requests produce `null`. `requireTenant` must reject a null context
before the controller runs. The handler guard prevents an accidental
null-context TypeError if middleware ordering or configuration is wrong.

The existing `GET /api/v1/tenant/context` endpoint remains unchanged. The
proposed `GET /api/v1/tenant` endpoint has not been implemented. Never trust
an arbitrary `X-Tenant-Slug` header, request body `tenantId`, or query
parameter as an authorization mechanism.

## 19. Proposed MongoDB repository integration (documentation only)

Example adapter for Member 4 (not part of Day 2):

```js
// Example only — Member 4's production implementation.
async function findByTenantId(tenantId) {
  const doc = await Branding.findOne({ tenantId }).lean();
  if (!doc) return null;
  return {
    tenantId: String(doc.tenantId),
    branding: {
      displayName: doc.displayName,
      primaryColor: doc.primaryColor,
      secondaryColor: doc.secondaryColor,
      logoUrl: doc.logoUrl,
      supportEmail: doc.supportEmail,
    },
  };
}
```

- Normalize `tenantId` into a string.
- Distinguish `null` (no branding) from repository failure (reject).
- Return the correct ownership identifier.
- Handle malformed database records gracefully.
- Avoid credential exposure.
- Provide separate branding fixtures for two active demo tenants.

Do not dictate the final database schema or storage location.

## 20. React frontend integration requirements (documentation only)

Nitesh's frontend consumes:

```js
{
  slug: "acme",
  name: "Acme Corporation",
  branding: {
    displayName: "Acme",
    primaryColor: "#2563EB",
    secondaryColor: "#60A5FA",
    logoUrl: "",
    supportEmail: "support@acme.example"
  }
}
```

Outstanding frontend integration concerns:
- Godson's current hostname configuration uses `ROOT_DOMAIN=tenantos.local`
  and reserves `www,api,admin,app`; supported tenant hosts include
  `acme.tenantos.local`, `ghouls.tenantos.local`, and
  `zekyre.tenantos.local`. The Node.js services consume validated slugs and
  do not hardcode the root domain. See
  `docs/NODE_SERVICE_CONTRACTS.md` for the configuration and context shape.
- Nitesh's current API base URL targets `api.tenantos.local`, but `api` is a
  reserved subdomain and does not identify a tenant. Tenant-specific API
  hostnames or a hostname-preserving reverse proxy remain recommended.
- The proposed `GET /api/v1/tenant` endpoint is not implemented. The existing
  `GET /api/v1/tenant/context` endpoint remains unchanged; coordinate the
  eventual path with Godson and Nitesh.
- Nitesh's frontend development port is currently `3000`, while Godson's
  example `CLIENT_URL` is `http://tenantos.local:5173`. Coordinate the final
  development configuration.
- Mock fallback must not hide real backend failures.
- Query parameters must not override trusted tenant identity in integrated
  operation.
- The frontend should use validated colours and render logos safely.

Recommendation: tenant-specific API hostnames or a same-origin reverse
proxy that preserves the validated tenant hostname. Do not recommend
trusting `X-Tenant-Slug` as proof of tenant identity. Godson's hostname
configuration does not resolve the remaining endpoint, API-host, port, or
frontend integration work.

No frontend files are modified in Day 2.

## 21. Local testing instructions

From the repository root:

```
node --test backend/tests/tenant.service.test.js backend/tests/branding.validator.test.js backend/tests/branding.service.test.js backend/tests/tenant-config.service.test.js
```

Or run all discovered tests:

```
node --test
```

Requirements: Node.js only. No Express, MongoDB, internet access, external
APIs, environment secrets, or third-party testing frameworks.

## 22. Security limitations

- These tests establish business-service behavior and tenant-specific
  repository selection; they do not establish actual MongoDB database
  isolation or complete JWT security.
- Actual Express, MongoDB, and frontend integration has not been demonstrated.
- Godson's hostname configuration is defined, but actual Express integration
  has not been demonstrated in this development copy.
- No actual frontend theming has been demonstrated.
- No tenant database isolation is implemented.
- Week 2 and the mid-project milestone are not complete.
- Cross-tenant JWT rejection and multi-subdomain branding demonstration
  belong to later integration work.

## 23. Decisions requiring team approval

- Default branding colours (`#4F46E5`, `#0EA5E9`) and fallback behaviour.
- Public tenant ID exposure (currently withheld).
- Final route path (`/api/v1/tenant`).
- Branding storage location (master registry vs separate collection vs
  tenant database).
- Whether additional approved image-origin restrictions apply to logo URLs.

## 24. Outstanding Week 2 requirements

- Backend: Mongoose connection pooling, per-tenant database isolation
  (Member 4).
- Frontend: React Context Provider, dynamic CSS variable updates
  (Member 3).
- Mid-project review demonstrations: cross-tenant JWT rejection,
  two-subdomain branding (integration across members).
- Branding mutations/persistence and logo upload (later days).
