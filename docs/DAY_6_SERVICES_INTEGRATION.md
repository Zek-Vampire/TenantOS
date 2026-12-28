# Day 6 services integration

16 December 2026 · Member 2 · Siddharth

**Status — partially complete.** Local services passed 209 tests. The Express compatibility check passed 216 of 218 with the service source included. The two failing assertions concern one error contract. The official database adapter and full combined file await the approved shared checkout.

## Branch audit

Read-only `git ls-remote --heads origin` and the GitHub files at the following revisions were used because the local tracking refs were stale. No fetch wrote refs. No develop branch was advertised. The current branch had no tracked changes at baseline. Local tooling state appeared under .agents and .serena.

| Branch | Verified head | Relevant contents |
|---|---|---|
| Siddharth | `40faa6539504af048b8b5102043838cf3e20c1c7` | Day 5 services, hooks and contracts. No database directory or Express server |
| Godson | `d2ecaf4115fcb230471a43efb5f4e96a96ab299a` | Registry adapter, raw Host resolution, registry middleware, identity route and lifecycle |
| Rojin | `4183a431bee0486b44eed63ccabf355d62e0c0e1` | Public database index, master provider and both repositories |
| Nitesh | `ede3934617d3694448d79c1b424a3d21370bee43` | Verified /tenant identity read and explicit missing/inactive states |
| main | `65ccd6f3245dfcf25d7549b407cea82b73698b34` | Initial commit, no assembled application |

## Database boundary

Rojin's database/src/index.js exports the master connect/get/close operations, master provider, model factories, repository factories, tenant manager, registry and provider. createMasterDatabaseProvider({ masterConnection }) binds both models to the same connection. findBySlug selects the private assignment, converts _id to a string and returns null on absence. findByTenantId validates and trims the verified string ID and returns null or an owned record with five branding fields. These findings come from source inspection. The package has not been merged into this checkout.

The existing backend/src/database-bindings.js uses the public source entry. backend/src/tenant-integration.js passes the provider repositories directly to createServices and supplies the normalized ObjectId predicate. The generic tenant service validates slug, own fields, record correspondence and active status. Missing assignments do not block master identity or branding. Resource resolution requires a validated private assignment. It rejects master and system names. The connection manager must reject changes to a cached tenant's assignment. Assignment uniqueness across IDs still needs provisioning and live index verification.

## Day 6 changes

- **backend/src/tenant-integration.js** keeps the full record inside the composed services and resource resolver. The Express-facing tenantService.getActiveTenant returns a frozen server identity with id, slug, name and status. The container no longer exposes getTenantBySlug or the branding helper accepting a raw record. Direct createServices users retain the original internal service contract.
- **backend/tests/tenant-integration.test.js** checks a single registry read, a frozen identity, private field exclusion, missing assignments and the separation between public errors and private diagnostics.
- **backend/integration/team-contracts.js** now exercises Godson's default adapter separately from Member 2's injected startup hooks. It checks official repository object identity, a single lookup, malformed and inactive records, safe error propagation and the HTTP identity envelopes for Acme and Globex. The HTTP check supplies conflicting forwarded host and client identifiers. These checks are prepared and syntax-checked. Execution requires the shared dependencies.

## Godson handoff

There are two selectable startup paths. Running both would duplicate construction.

1. Godson's server.js defaults to createTenantRegistryContainer. Its adapter lazily loads the official index and services.js. It calls the master provider, passes tenantRepository unchanged and renames tenantBrandingRepository to brandingRepository for createServices. It wraps getActiveTenant but drops the other composed services. It omits the Mongo ID predicate. Lookup rejections propagate as branded errors. Provider and construction exceptions become configuration errors.
2. Member 2's start.js uses Godson's createServerLifecycle with createDatabaseHooks injected. Its buildContainer replaces the default adapter for this path. It supplies the ID predicate, public configuration, resource model resolution and close hooks. A pass through this bootstrap alone would not prove the default adapter runs.
3. For coordinated review, retain one lifecycle and one buildContainer. Use the existing createDatabaseHooks(database, config, modelDefinitions) on the shared lifecycle, or have the adapter delegate to the same composition. Do not call both providers. Keep Godson's hostname guards and HTTP mapping. Use the frozen identity from the container instead of repeating the complete service validation in validateAndFreezeTenantIdentity and buildVerifiedIdentity. A boundary check for an absent service remains useful.
4. tenantResolution reads the raw Host header and sets candidate req.tenantContext. requireTenant guards tenant-only paths. registryTenantResolution performs one getActiveTenant(slug) and stores frozen req.tenant. In the identity handler use buildPublicTenantContext(req.tenant) from the tenant service module to project that verified record. Do not call another slug lookup. If using getPublicTenantContext(slug) directly, use it as the only registry lookup.
5. For config, use tenantConfigService.getPublicTenantConfig(req.tenantContext.slug) after the hostname guards. It resolves once and reuses the record for branding. Keep only one /config registration. For resource routes, use resolveTenantDatabase after the hostname guards, without stacking another registry lookup. It adds req.tenant and non-enumerable req.tenantDb, a model map. The four-field identity alone cannot select a database.
6. On initialization failure keep readiness false. Godson drains HTTP before cleanup. The injected hooks close the tenant provider and master even when one fails. Godson's default lifecycle only wires master cleanup. Its shutdown catches close failures and still returns ok. Godson should propagate a failed shutdown result to the process.

## Public contract and frontend

| GET under /api/v1 | Expected data inside the success envelope | Status |
|---|---|---|
| /tenant/context | Candidate slug and hostname under tenant | No proof of existence |
| /tenant | { slug, name, status: "active" } | Godson's route and Nitesh's endpoint agree |
| /tenant/config | Same identity plus branding with displayName, primaryColor, secondaryColor, logoUrl and supportEmail | Member 2 handler ready. Godson's router and Nitesh's endpoints do not include this read by default |

Nitesh's TenantContext.jsx reads endpoints.tenant.identity, clears tenant state on failure and distinguishes TENANT_NOT_FOUND from an absent route. It copies data.id but does not require it to accept identity. Its tests still supply an ID. It accepts missing status as active. Nitesh should remove the unused ID assumption, require exact active status and a matching slug, and test the three-field payload with no ID. Coordinate a separate config read if adopted. No browser test was run here.

## Error and authentication contracts

Use a single shared ServiceError class and brand. Keep message public-safe, internalMessage and cause private and non-enumerable, and toJSON limited to success, error.code and error.message. Use explicit publicMessage for new errors. Godson checks instance and brand and calls getPublicMessage. His class still calls super(internalMessage). His development middleware can return stacks and untrusted diagnostics. Remove those response branches and avoid raw driver diagnostics in logging.

| Godson tests/error-contract.test.js | His expected message | Shared message | Private internalMessage |
|---|---|---|---|
| 443, F5: ServiceError serialization never includes internal text, cause or stack | lookup failed for a missing record | Tenant not found | lookup failed for a missing record |
| 454, F5: an internal message alone never becomes the public message | internal only | Internal server error | internal only |

Godson should assert diagnostics on internalMessage and assert safe message and serialization separately. The two other historical failing files, tenant.container.test.js and tenant.service.test.js, were removed on his branch. Their absence does not prove their old assertions passed. No test was changed to accept leaked diagnostics.

Preserve 400 INVALID_TENANT_SLUG, 404 TENANT_NOT_FOUND, 403 TENANT_INACTIVE, 500 INVALID_TENANT_RECORD and 503 TENANT_REPOSITORY_FAILURE. Branding ownership and malformed branding are 500 errors. Repository outages are 503 errors.

The [auth proposal](AUTH_RBAC_SERVICE_CONTRACT.md) and Godson's planned AUTH_CONTRACT.md both require trusted tenant membership. His proposed immutable req.auth has one role and session/token identifiers. The service principal has roles and permissions. Agree on membership cardinality and an explicit mapping before implementation. Never choose the first role implicitly. Session and token data stay with the HTTP owner. No authentication or RBAC implementation was added.

## Package review proposal

The two CommonJS backend manifests and locks are independent. Siddharth pins Node 26 and has no package dependencies. Godson declares Express, cors, dotenv, express-rate-limit, helmet, morgan, mongoose and development nodemon. Rojin's database package owns Mongoose and its own lock. Godson has removed the old backend models, repository and tenant container. Review remaining direct Mongoose imports before retaining a second declaration.

Godson and Siddharth should approve one backend manifest preserving the HTTP dependency versions and Node 26. Proposed scripts are start = node src/start.js with the injected lifecycle, dev = nodemon src/server.js after aligning the development composition, test = node --test, test:watch = node --test --watch and check:config = node src/config/runtime.js --backend. Keep the production guard. Load environment settings once before validation, keep Godson's hostname, proxy and limiter settings and agree on development CLIENT_URL. Require PORT, HTTPS CLIENT_URL, MONGO_URI and MONGO_DB_NAME in production. After approval generate one backend lock with npm install --package-lock-only and verify npm ci. No manifest or lock was changed here.

## Test evidence

Node 26.13.1. Counts overlap. All completed runs had zero skipped and zero cancelled. No live database operations were performed.

| Working directory and command | Passed | Failed | Boundary |
|---|---:|---:|---|
| backend baseline, npm test | 7 files | 0 | Local |
| backend baseline, node --test --test-isolation=none | 206 | 0 | Local |
| backend final, npm test | 7 files | 0 | Local |
| backend final, node --test --test-isolation=none | 209 | 0 | Local fixtures |
| backend final, node tests/tenant-integration.test.js | 18 | 0 | Injected dependencies |
| Isolated Godson backend, node tests/tenant-registry.adapter.test.js | 11 | 0 | Godson's injected test doubles |
| Isolated Godson backend, node --test | 218 | 0 | Express and mocked integrations |
| Isolated Godson backend with Siddharth src, node --test | 216 | 2 | Same untouched Express tests, failures above |

In backend, npm run check:config passed before and after the changes. node --check passed for integration/team-contracts.js and src/tenant-integration.js. Git whitespace checks passed.

The Express audit used temporary directories outside the repository. The pinned Godson code and tests used his lock and npm ci --offline --ignore-scripts --no-audit --no-fund. A second copy included Siddharth's backend/src at matching paths. Both full runs used NODE_ENV=test CLIENT_URL=http://tenantos.local:5173 node --test. Initial sandbox runs denied loopback binding with EPERM. The table reports the reruns with listener access. The adapter and registry tests inject dependencies, so those results do not establish the official repository path.

## Blocked checks and owners

Rojin and the integration owner must supply the official database directory and lock in the approved shared checkout. Godson must supply the HTTP sources and approved backend manifest. No database sources were copied. None of the following repository-root checks ran in this pass. They have no pass count.

```bash
npm --prefix database ci
npm --prefix database test
node --test --test-name-pattern="official master provider" backend/integration/team-contracts.js
node --test backend/integration/team-contracts.js
```

The first adapter test needs the database package. The full file also needs Express, the registry adapter and installed backend dependencies. It uses actual models and repositories with simulated collection operations. Live connectivity, writes, real database isolation, process signals and deployed behavior remain unverified. Day 6 stays open until the approved integration, shared error agreement and combined checks are complete.
