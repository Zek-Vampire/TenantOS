# Week 1 — Express Tenant Resolution Integration

Status: Express-side implementation and mock verification are complete.
Live combined-checkout verification is blocked because the official database
package and Siddharth's service modules are not present in this checkout.
Week 1 is not claimed complete end-to-end. Week 2 was not started.

## 1. Checkout inspection

Inspection was read-only. No branch switch, fetch, merge, pull, commit, push or
stage operation was performed.

- Current branch: `Godson`
- Current commit: `a4b0fa62f665a87febbeb8e6ec549c19d7b639b6`
- Starting working tree: clean (`backend` and `docs` only; no unrelated
  uncommitted changes)
- Remote-tracking refs available locally:
  - `origin/Godson` = `a4b0fa62f665a87febbeb8e6ec549c19d7b639b6`
  - `origin/Rojin` = `8cdf7ce33bb04807da1ca7a4ed64586c04f8fd71`
  - `origin/Siddharth` = `40faa6539504af048b8b5102043838cf3e20c1c7`
- The Rojin and Siddharth commits are present as local Git objects, so their
  trees were inspected with read-only `git show`/`git ls-tree`.
- Actual files in this Godson checkout:
  - No `database/` directory and no `database/src/index.js`.
  - No `backend/src/services.js`, `backend/src/tenant-integration.js`,
    `backend/src/tenant-handlers.js`, `backend/src/database-bindings.js`, or
    Siddharth's branding/configuration modules.
  - Godson previously had local duplicate files for the master connection,
    tenant model, repository, service, and container. Those duplicates were
    removed as part of this change.
- Backend dependencies (`backend/package.json`): `express`, `mongoose`,
  `express-rate-limit`, `helmet`, `cors`, `dotenv`, `morgan`; dev dependency
  `nodemon`. Tests use Node's built-in `node --test`.
- Official module expectations were read from the remote-tracking trees:
  - Rojin `database/src/index.js` exports `connectMasterDatabase`,
    `getMasterConnection`, `closeMasterDatabase`,
    `createMasterDatabaseProvider`, and other database helpers.
  - Siddharth `backend/src/services.js` exports `createServices(repositories)`,
    where `repositories` includes `tenantRepository` and `brandingRepository`;
    the tenant service exposes `getActiveTenant(slug)`.

## 2. Middleware flow

Files:

- `backend/src/middleware/tenant-resolution.middleware.js`
- `backend/src/routes/index.js`
- `backend/src/routes/tenant.routes.js`

Flow for a registry-backed tenant request:

1. `tenantResolution` reads the raw HTTP `Host` header (`req.headers.host`). It
   never reads Express `req.hostname`, so `X-Forwarded-Host` cannot select a
   tenant even when `TRUST_PROXY` is enabled.
2. `parseTenantHost` validates the hostname against `ROOT_DOMAIN`.
3. Malformed, nested, reserved, unsupported, and missing hostnames are rejected
   with the existing `TenantHostnameError` codes and statuses.
4. A valid tenant label becomes the candidate slug in frozen
   `req.tenantContext = { slug, hostname }`. The root domain gives `null`.
5. `requireTenant` rejects requests without a candidate slug with 400
   `TENANT_REQUIRED`.
6. On `GET /api/v1/tenant`, `registryTenantResolution` obtains the tenant
   service from the initialized runtime container
   (`appRuntime.getTenantContainer()`).
7. It calls `tenantService.getActiveTenant(candidateSlug)` to query the master
   registry.
8. Unknown tenants return 404 `TENANT_NOT_FOUND`.
9. Suspended and provisioning tenants return 403 `TENANT_INACTIVE`.
10. Only after a successful lookup does it attach frozen `req.tenant` with
    exactly `id`, `slug`, `name`, and `status`.

The registry-backed middleware is exported as `registryTenantResolution` and
can be reused on downstream tenant routes after `tenantResolution` and
`requireTenant`.

## 3. Candidate versus verified tenant context

| Value | Source | Shape | Proof of registration? | Database query? |
|-------|--------|-------|------------------------|-----------------|
| `req.tenantContext` | Raw `Host` header parser | Frozen `{ slug, hostname }` or `null` | No. Candidate only. | No |
| `req.tenant` | Successful `getActiveTenant(slug)` lookup through the adapter | Frozen `{ id, slug, name, status }` | Yes, for the current request | Yes |

- `GET /api/v1/tenant/context` keeps the candidate-only behavior. It uses
  `req.tenantContext` and never queries the registry or needs a container.
- `GET /api/v1/tenant` uses `req.tenant`, not `req.tenantContext` as proof of
  identity.
- A lookup failure, malformed record, inactive record, or unavailable container
  never creates `req.tenant`.

## 4. Database package integration

File: `backend/src/integration/tenant-registry.adapter.js`

The adapter expects the official package at `database/src/index.js`. It binds
the official lifecycle functions:

- `connectMasterDatabase(options)`
- `getMasterConnection()`
- `closeMasterDatabase()`

`backend/src/server.js` now uses these adapter lifecycle wrappers as its
defaults. It does not create a second master connection. The removed local
`backend/src/database/master-connection.js` was a duplicate of Rojin's master
connection module.

For container creation, the adapter calls:

```js
database.createMasterDatabaseProvider({ masterConnection })
```

Expected provider result:

- `tenantRepository` with asynchronous `findBySlug(slug)` (required).
- `tenantBrandingRepository` with asynchronous `findByTenantId(tenantId)`
  (required; passed to `createServices` as `brandingRepository`).

The adapter does not expose the provider, repository, or `_internal.database`
to Express handlers. Only a wrapped `tenantService` is returned.

Module loading is lazy. Requiring the adapter or `server.js` does not require
missing integration files. If the official package or services module is
missing, startup catches the controlled `SERVICE_CONFIGURATION_ERROR`, logs a
safe message, and leaves readiness false. It does not silently fall back to a
local duplicate model, repository, or service.

## 5. Service composition

The adapter expects Siddharth's module at `backend/src/services.js` to export
`createServices(repositories)`. It calls:

```js
const repositories = {
  tenantRepository: provider.tenantRepository,
  brandingRepository: provider.tenantBrandingRepository,
};
const services = servicesModule.createServices(repositories);
```

Siddharth's actual `createServices` always builds the branding service, and
`createBrandingService` requires `brandingRepository.findByTenantId(tenantId)`.
The adapter therefore requires and maps Rojin's
`tenantBrandingRepository`; it does not treat it as optional.

The adapter uses `services.tenantService.getActiveTenant(slug)` and exposes only
a frozen wrapper:

```js
{
  tenantService: {
    getActiveTenant(slug) // returns frozen { id, slug, name, status }
  }
}
```

The wrapper validates the returned record:

- Must be an object with own nonempty string fields `id`, `slug`, `name`, and
  `status`.
- `slug` must equal the requested candidate slug.
- `status` must be exactly `active`; otherwise it fails closed with 403
  `TENANT_INACTIVE`.
- Malformed records produce 500 `INVALID_TENANT_RECORD`.
- The result is a new frozen object with exactly the four approved fields;
  `_internal`, credentials, and extra fields are dropped.

The adapter does not use Siddharth's tenant database resolution handler and
does not create tenant database connections.

## 6. Request identity contract

Verified `req.tenant` contains exactly:

```json
{
  "id": "tenant-acme-001",
  "slug": "acme",
  "name": "Acme Technologies",
  "status": "active"
}
```

- The object is frozen.
- No `_internal` field, database name, URI, credential, or extra database field
  is attached.
- `id` is available to server code for downstream tenant routes, but it is not
  part of the public `GET /api/v1/tenant` response.

## 7. Endpoint response contract

`GET /api/v1/tenant` returns exactly:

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

The handler reads the verified `req.tenant` attached by
`registryTenantResolution` and constructs the response explicitly. It does not
echo the hostname and does not serialize the database record.

Controlled errors:

| Condition | HTTP | Code |
|-----------|------|------|
| Root domain or no candidate context | 400 | `TENANT_REQUIRED` |
| Missing/malformed/nested/IP hostname | 400 | `MISSING_HOSTNAME` / `INVALID_HOSTNAME` |
| Host outside `ROOT_DOMAIN` | 400 | `UNSUPPORTED_DOMAIN` |
| Reserved subdomain | 403 | `RESERVED_SUBDOMAIN` |
| Unknown tenant | 404 | `TENANT_NOT_FOUND` |
| Suspended, provisioning, or other non-active tenant | 403 | `TENANT_INACTIVE` |
| Container not initialized or database unavailable | 503 | `TENANT_CONTAINER_UNAVAILABLE` |
| Repository lookup failure | 503 | `TENANT_REPOSITORY_FAILURE` |
| Malformed stored record | 500 | `INVALID_TENANT_RECORD` |
| Rate limit exceeded | 429 | `TOO_MANY_REQUESTS` |

`GET /api/v1/tenant/context` still returns only candidate hostname context:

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

It never proves registration and never reads the database.

## 8. ServiceError contract decision (pending team confirmation)

Required proposed contract:

- `message`: public-safe text.
- `internalMessage`: private diagnostics.
- `cause`: private.
- `stack`: never serialized to clients.

Current implementations differ:

| Aspect | Current Godson `backend/src/utils/service-error.js` | Siddharth branch `backend/src/utils/service-error.js` |
|--------|-----------------------------------------------------|--------------------------------------------------------|
| `Error.message` | Internal diagnostic text passed to `super(internalMessage)` | Public-safe message (`publicMessage`, legacy 4xx fallback, or fixed fallback) |
| Internal diagnostic | Stored on enumerable `internalMessage`; `message` also holds it | Stored on non-enumerable `internalMessage`; `message` is public-safe |
| `cause` | Own enumerable property | Non-enumerable property |
| Legacy 4xx codes | Never uses `message` as public text | Uses `message` as public text when `publicMessage` is omitted for `INVALID_TENANT_SLUG`, `TENANT_NOT_FOUND`, and `TENANT_INACTIVE` |
| Shared behavior | Brand `Symbol.for('tenantos.ServiceError')`, `code`, `statusCode`, `getPublicMessage()`, `hasPublicMessage()`, `toJSON()`, fixed status fallbacks | Same brand and method names |

The mismatch is documented as unresolved. Team agreement on the proposed
contract is not recorded in this repository. No change was made to
`backend/src/utils/service-error.js` or to the error handler's trust rules.
The new adapter and middleware pass an explicit `publicMessage` on every
`ServiceError` they create, so they do not depend on the disputed fallback.

Existing failing assertions in the original Godson suite with Siddharth's
module (from `origin/Siddharth:docs/DAY_4_INTEGRATION.md`):

1. `backend/tests/error-contract.test.js:443` — `safe.message`: expected
   `lookup failed for a missing record`, observed `Tenant not found`.
2. `backend/tests/error-contract.test.js:454` — `error.message`: expected
   `internal only`, observed `Internal server error`.
3. `backend/tests/tenant.container.test.js:246` — `assert.rejects` `message`:
   expected `Tenant repository lookup failed`, observed
   `Unable to look up tenant`.
4. `backend/tests/tenant.service.test.js:458` — `err.message`: expected
   `Tenant repository lookup failed`, observed `Unable to look up tenant`.

The first two assertions remain in `backend/tests/error-contract.test.js`. The
last two tests were removed with the deleted Godson duplicate container and
service files; deleting them does not resolve the contract conflict. Live
combined-checkout test verification remains pending.

Decision required from Godson and Siddharth: approve whether `message` is the
public-safe field (with diagnostics in `internalMessage`) or remains internal
(with public text only on `publicMessage`). Update only Godson-owned code and
tests after that agreement.

## 9. Lifecycle and readiness behavior

File: `backend/src/server.js`

- Importing `server.js` starts no listener, no signal handler, and no database
  connection (`require.main === module` guard remains).
- `start()` starts the HTTP listener without waiting for MongoDB, so liveness
  stays independent of the database.
- `initializeDatabase()`:
  1. Requires `MONGO_URI` and `MONGO_DB_NAME`; otherwise readiness stays false
     with reason `not-configured`.
  2. Marks database state `connecting` and calls the official
     `connectMasterDatabase`.
  3. Reads the single connection with official `getMasterConnection`.
  4. Builds the tenant container with the adapter (official provider +
     Siddharth service).
  5. Sets the container first, then marks the database connected. Readiness is
     true only when both the master connection and container exist.
  6. Any failure is caught, logged with redaction, and leaves readiness false.
     No unhandled rejection is created and no automatic retry is started.
- `shutdown()` marks the runtime shutting down (readiness false), stops the
  HTTP listener, waits for in-flight requests with a timeout, then closes the
  master connection through the official `closeMasterDatabase` wrapper. It is
  idempotent.
- `GET /api/v1/health` answers 200 on any host without MongoDB.
- `GET /api/v1/health/ready` returns 503 until both the master connection and
  tenant container are initialized.
- Registry lookup returns controlled 503 `TENANT_CONTAINER_UNAVAILABLE` before
  initialization and 503 `TENANT_REPOSITORY_FAILURE` for repository failures.

Because the official package is absent in this checkout, the default startup
path cannot complete a real connection here. This failure is controlled and
logged safely; readiness remains false.

## 10. Tests and exact results

Added or updated tests:

- `backend/tests/tenant-registry.adapter.test.js`: 11 tests. Covers contract
  paths/exports, lazy import safety, configuration errors, provider/service
  composition, branding repository handoff, four-field sanitization and
  freezing, malformed/unknown/inactive failures, and official lifecycle
  delegation.
- `backend/tests/tenant-registry.middleware.test.js`: 7 tests. Covers exact
  frozen `req.tenant`, no verified identity before lookup, failed lookup leaves
  no identity, root candidate rejection without lookup, unavailable container
  503, malformed record rejection, and non-active fail-closed rejection.
- `backend/tests/tenant.registry.integration.test.js`: 10 tests. Uses real
  Express routes and injected mock official modules. Covers active `acme` and
  `globex`, exact three-field response, no private/URI/credential leakage, bare
  root, unknown tenant 404, suspended/provisioning 403, nested/reserved/malformed
  hostnames, missing container 503, repository failure 503, candidate-only
  context without registry lookup, and `X-Forwarded-Host` rejection.
- `backend/tests/tenant.api.test.js`: 20 tests. Updated for the three-field
  response, verified identity path, candidate-only context no-query test, and
  existing error/private-field/health cases.
- `backend/tests/server.lifecycle.test.js`: 16 tests. Runs with injected fake
  connection/container; covers liveness without MongoDB, readiness before/after
  initialization, startup failure without container, once-only container
  initialization, no-listener import, shutdown/readiness/idempotency,
  registry 503 before initialization and 200 after, safe startup logging, and no
  unhandled rejection.
- Existing trust-proxy and hostname tests, plus the new integration tests,
  cover `acme.tenantos.local`, `globex.tenantos.local`, bare root, nested,
  reserved, malformed, and `X-Forwarded-Host` cannot override `Host` (including
  the real proxy client-IP/rate-limit test).

Final verification from `backend`:

```text
> backend@1.0.0 test
> node --test
...
ℹ tests 210
ℹ suites 0
ℹ pass 210
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1391.0709

TEST_EXIT=0
```

`npm audit`:

```text
found 0 vulnerabilities
AUDIT_EXIT=0
```

## 11. Mock versus live database verification

- All verification in this checkout is unit or integration testing with mocks,
  fake connections, in-memory repository fixtures, or fake service modules.
- No live MongoDB server was started or queried.
- No real official `database/src/index.js` or Siddharth
  `backend/src/services.js` module was loaded in this checkout.
- Mock tests verify the adapter calls the expected interfaces, sanitizes
  records, and the Express middleware/routes produce the documented responses
  and errors. They do not prove real MongoDB connectivity, schema behavior,
  indexes, or live tenant data.
- A combined-checkout live run remains required before Week 1 can be called
  complete.

## 12. Remaining integration dependencies

1. Rojin official database package at `database/src/index.js` must exist in the
   combined checkout and export:
   - `connectMasterDatabase`, `getMasterConnection`, `closeMasterDatabase`
   - `createMasterDatabaseProvider({ masterConnection })` returning
     `tenantRepository.findBySlug(slug)` and
     `tenantBrandingRepository.findByTenantId(tenantId)`.
   - The database package has its own `database/package.json`; the combined
     backend manifest/lockfile alignment is still pending.
2. Siddharth service composition at `backend/src/services.js` must exist and
   export `createServices(repositories)`, returning a tenant service with
   `getActiveTenant(slug)`. `createServices` requires both
   `tenantRepository.findBySlug(slug)` and
   `brandingRepository.findByTenantId(tenantId)`; the adapter maps Rojin's
   `tenantBrandingRepository` to `brandingRepository`.
3. ServiceError contract decision remains pending confirmation from Godson and
   Siddharth (see section 8).
4. Live MongoDB verification and combined-checkout tests must be run after the
   official package and service modules are present.
5. Deployment proxy must preserve or provide a validated `Host` header (for
   example Nginx `proxy_set_header Host $host;`); the API ignores
   `X-Forwarded-Host`. Do not expose the API port directly when `TRUST_PROXY > 0`.
6. Existing limitations unchanged: in-memory rate-limit store, no auth/RBAC, no
   frontend in this tree, no tenant database connection resolution.

## 13. Exact files changed

Added:

- `backend/src/integration/tenant-registry.adapter.js`
- `backend/tests/tenant-registry.adapter.test.js`
- `backend/tests/tenant-registry.middleware.test.js`
- `backend/tests/tenant.registry.integration.test.js`
- `docs/WEEK_1_EXPRESS_INTEGRATION.md`

Modified:

- `backend/src/middleware/tenant-resolution.middleware.js`
- `backend/src/routes/tenant.routes.js`
- `backend/src/server.js`
- `backend/tests/server.lifecycle.test.js`
- `backend/tests/tenant.api.test.js`
- `docs/API_CONTRACT.md`
- `docs/NODE_SERVICE_CONTRACTS.md`

Deleted (duplicate Godson implementations and their tests replaced by the
adapter and mock verification):

- `backend/src/database/master-connection.js`
- `backend/src/models/tenant.model.js`
- `backend/src/repositories/tenant.repository.js`
- `backend/src/modules/tenant/tenant.service.js`
- `backend/src/modules/tenant/tenant.container.js`
- `backend/tests/database/tenant.repository.test.js`
- `backend/tests/tenant.container.test.js`
- `backend/tests/tenant.service.test.js`

Unchanged protected files include `backend/.env`, `backend/src/utils/service-error.js`,
`backend/src/utils/tenant-hostname.js`, `backend/src/middleware/error.middleware.js`,
and the non-duplicate test fixtures used by mocks.

## 14. Branch and commit

- Branch: `Godson`
- Commit: `a4b0fa62f665a87febbeb8e6ec549c19d7b639b6`
- All changes are uncommitted in the working tree. No Git staging, commit,
  push, pull, merge, fetch, or branch switch was performed.
