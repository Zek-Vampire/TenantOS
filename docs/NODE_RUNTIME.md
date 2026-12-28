# TenantOS backend runtime

From `backend/`, use Node 26.x (`nvm use` selects 26.13.1) and run
`npm ci`. Use the single backend lockfile for Express, Mongoose, Argon2 and JWT dependencies.

- `npm test` runs the backend tests with Node's built-in runner.
- `npm run dev` runs the same src/start.js composition under Nodemon with --dev.
- `npm run check:config` validates the process environment and exits silently on success.
- `npm start` requires explicit production settings, then loads Member 1's
  `src/server.js`. It exits with an error until that entry point is integrated.
  This checkout cannot serve HTTP traffic.

## Shared environment

Startup and check:config use loadApplicationConfig(). In a combined checkout
Godson’s config/env.js loads dotenv first. The service-only checkout reads process.env.
Use loadBackendConfig(source) for standalone validation.
The smaller `loadRuntimeConfig()` remains available for shared HTTP settings. Pass an environment object instead for isolated tests.
Production requires [authentication configuration](AUTH_RBAC_SERVICE_CONTRACT.md#deployment-and-environment-example).
Production also requires [RBAC persistence](RBAC_CROSS_BRANCH_HANDOFFS.md).
The environment check cannot verify database exports. Missing RBAC support
prevents container readiness even when check:config succeeds.
Development enables authentication when any auth setting is present.
Run npm run bench:auth to measure the local password profile.

| Variable | Development and test | Production |
| --- | --- | --- |
| NODE_ENV | Defaults to development. Set test for test mode. | Set production explicitly for startup. |
| PORT | Defaults to 5000 | Required |
| CLIENT_URL | Defaults to http://tenantos.local:5173 | Required HTTPS origin |
| MONGO_URI | Optional with MONGO_DB_NAME | Required MongoDB URI |
| MONGO_DB_NAME | Optional with MONGO_URI | Required master database name |

Use decimal ports from 1 to 65535 and an HTTP(S) client origin without credentials,
path, query or fragment. An optional trailing slash is removed. Invalid values
throw an Error identifying the setting without repeating its value.
The frozen result has `env`, `isDevelopment`, `isTest`, `isProduction`, numeric
`port` and normalized `clientUrl`. Keep this object server-side.

The full loader adds non-enumerable `mongoUri` and `mongoDbName` when configured.
The combined backend uses the sibling package's public `database/src/index.js`.
Its `createMasterDatabaseProvider({ masterConnection })` supplies the tenant
repository and `tenantBrandingRepository`, passed directly as `brandingRepository`.
See [Day 4 integration](DAY_4_INTEGRATION.md) for lifecycle hooks, package
requirements and combined test results.

Member 1 retains hostname parsing, ROOT_DOMAIN, RESERVED_SUBDOMAINS and CORS.
Use [the assembly checklist](MEMBER_2_HANDOFF.md) for the single lifecycle,
trusted ID resolver, provider exports and integration tests.

## Service composition

From the backend root, with the tenant and branding repositories injected
and a slug supplied by Member 1's tenant middleware, use the following inside
an async function.

```js
const { createServices } = require('./src/services');
const { tenantService, tenantConfigService } = createServices({
  tenantRepository,
  brandingRepository,
});
const publicConfig = await tenantConfigService.getPublicTenantConfig(slug);
```

Compose once at application startup. The factory also returns `brandingService`.
Missing repository methods raise `SERVICE_CONFIGURATION_ERROR`. Only serialize
the results of `getPublicTenantContext`, `getTenantBranding` or
`getPublicTenantConfig`. Use `ServiceError.toJSON()` for service failures.
Keep raw errors, causes, configuration and tenant records out of logs.

- [Tenant contract](NODE_SERVICE_CONTRACTS.md) covers `findBySlug(slug)`.
  For database access, pass the full verified result of
  `tenantService.getActiveTenant(slug)` internally to Member 4's manager.
  Its input needs string `id`, active `status` and `_internal.database`.
  The tenant service preserves database metadata when supplied. The manager
  must reject missing or invalid database assignments.
- [Branding contract](TENANT_BRANDING_CONTRACTS.md) covers
  `findByTenantId(tenantId)`. Only an explicit null selects defaults.
  The ID comes from the verified record. Browser-supplied identity cannot
  establish authorization or database ownership.

The isolated tests do not demonstrate real HTTP integration or database isolation.
