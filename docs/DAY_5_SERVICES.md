# Member 2 services handoff

Verified 15 December 2026. Read-only GitHub head inspection matched the local references for Siddharth `4941976`, Godson `a1f0e5b`, Rojin `8cdf7ce`, Nitesh `e0fbcd9` and main `65ccd6f`. This report covers the working changes on Siddharth.

| Scope | Status | Evidence |
|---|---|---|
| Public identity and branded configuration | Implemented and locally tested | Both use one allowlist of primitive slug, name and active status. Configuration alone adds validated branding. Each method makes one active tenant lookup. |
| Auth and RBAC | Documented only | [Proposed boundaries and errors](AUTH_RBAC_SERVICE_CONTRACT.md). No factories, routes, tokens, sessions, schemas or permissions enforcement were added. |
| Official repository adapter | Blocked by unmerged dependency | Rojin has the master provider and both repositories. This checkout lacks database/package.json and database/src/index.js. The earlier Day 4 temporary environment is historical evidence only. |
| Express and frontend | Handoff required | The route and frontend mappings have not been changed. |
| Live MongoDB | Unverified | No live connection, persistence or cross-database isolation test ran. |

## Godson

Use the shared container after tenantResolution and requireTenant. Await `tenantService.getPublicTenantContext(req.tenantContext.slug)` in the existing GET /api/v1/tenant route. Replace the current internal lookup and ID-bearing payload with `{ success: true, data: { slug, name, status: "active" } }`. For GET /api/v1/tenant/config, if retained, use `tenantConfigService.getPublicTenantConfig(slug)`. It adds only branding with displayName, primaryColor, secondaryColor, logoUrl and supportEmail. Express owns both envelopes. Coordinate a single config registration with src/start.js.

Forward branded ServiceError failures and preserve the [HTTP mapping](NODE_SERVICE_CONTRACTS.md#11-error-codes-and-status-metadata). Malformed slug gives 400 INVALID_TENANT_SLUG, absence 404 TENANT_NOT_FOUND, inactive 403 TENANT_INACTIVE, malformed record 500 INVALID_TENANT_RECORD and repository failure 503 TENANT_REPOSITORY_FAILURE. Internal diagnostics belong on internalMessage. Never serialize cause or raw records. The four earlier cross-branch assertions about Error.message need agreement and were not rerun here. Future authentication and authorization operations cannot be called yet.

## Nitesh

Use /api/v1/tenant/context only for a candidate hostname. Verify identity through /api/v1/tenant and consume data.slug, data.name and data.status. Coordinate moving the config read in frontend/src/services/endpoints.js to /api/v1/tenant/config and enabling both verified reads in the live allowlist. Consume branding from data.branding. Keep the tenant hostname, clear stale state on changes or rejection, show unavailable on 404 and inactive on 403, and never manufacture success through mock or cached data. See the [full response examples](NODE_SERVICE_CONTRACTS.md).

## Rojin and the integration owner

Make the official database package and its lockfile available in the shared checkout alongside backend. Install the database package's own locked dependencies. No new repository implementation or backend dependency is needed. After integration, run from the repository root

```bash
npm --prefix database ci
npm --prefix database test
node --test --test-name-pattern="official master provider" backend/integration/team-contracts.js
```

The targeted test loads the official source entry, exercises real repositories with mocked collection reads, and checks normalized ObjectIds, missing tenants, branding by verified ID and both public shapes. It no longer loads Express at module scope. Run the entire file after Godson's server and dependencies are also present. Even a passing adapter test does not verify live database isolation.

## Local verification

Run from backend. Counts overlap. All local runs had zero failures, skips and cancellations.

| Command | Baseline | Final |
|---|---|---|
| `npm test` | 7 files passed | 7 files passed |
| `node --test --test-isolation=none` | 202 passed | 206 passed |
| `node --test --test-isolation=none tests/tenant.service.test.js tests/tenant-config.service.test.js tests/services.test.js tests/tenant-integration.test.js` | Not run | 95 passed |
| `npm run check:config` | Passed | Passed |

The integration now passes the official tenant repository directly to createServices and injects a synchronous ID predicate. Invalid Mongo IDs are classified after lookup, so malformed data returns 500 instead of being caught as a repository outage. Only null signals a missing tenant. Undefined results are malformed. The optional database assignment is unnecessary for public identity and master branding. Resource access still requires a validated assignment.
