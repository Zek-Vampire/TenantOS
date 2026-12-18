# Authentication assembly checklist

## Godson — Member 1

- Use Siddharth’s backend/package.json, package-lock.json, .nvmrc and
  src/utils/service-error.js together. Keep one class with the global brand.
  Use npm start (production) or npm run dev. Both enter src/start.js and inject
  createDatabaseHooks into your createServerLifecycle. Do not run server.js
  separately. Keep your config/env.js as the sole dotenv loader. Append the
  [environment block](AUTH_RBAC_SERVICE_CONTRACT.md#deployment-and-environment-example)
  to your .env.example. No deployment keys in source.
- The runtime composes `const { createServices } = require('./services')`
  followed by `createServices(repositories, { storage, config: config.auth })`.
  Controllers use the installed instance. Do not construct services per request.

```js
const { authService } = appRuntime.getTenantContainer();
const { userId, sessionId, tenantId, role, tokenId } =
  await authService.authenticateAccessToken({ accessToken, tenantId: req.tenant.id });
```

- Only the verified tenant supplies tenantId. Register with registerUser({ tenantId,
  email, password, name? }). Require an approved name source and eligibility
  policy before opening the route. Reject unknown keys. Share normalizeEmail from
  src/modules/auth/validation.js for both validators. Preserve passwords exactly.
- Use login({ tenantId, email, password }), refreshSession({ tenantId, refreshToken }),
  logoutSession({ tenantId, userId, sessionId }) and getCurrentUser({ tenantId, userId }).
  Take userId and sessionId from req.auth. Put refresh credentials only in the
  approved cookie. Confirm cookie attributes, CSRF, logout after expiry and
  repeated logout policy. See [response fields](AUTH_EXPRESS_INTEGRATION.md).
- Return 401 UNAUTHORIZED / Authentication required for failed credentials, missing
  membership, inactive login and invalid session/token. Preserve TENANT_INACTIVE
  403 before auth and FORBIDDEN 403 for role denial. AUTH_USER_EXISTS is service
  409, keep registration closed pending disclosure approval. Forward branded
  AUTH_CONFIGURATION_ERROR 500 and AUTH_REPOSITORY_FAILURE 503 with public
  Authentication unavailable. The [service table](AUTH_RBAC_SERVICE_CONTRACT.md#service-failures)
  distinguishes service codes from HTTP mapping.
- Update two F5 assertions in backend/tests/error-contract.test.js at 0046b16.
  The unmodified suite expects diagnostics on message. This exact proposal was
  verified on a separate test copy.

```diff
-  assert.equal(safe.message, 'lookup failed for a missing record');
+  assert.equal(safe.internalMessage, 'lookup failed for a missing record');
+  assert.equal(safe.message, 'Tenant not found');
-  assert.equal(error.message, 'internal only');
+  assert.equal(error.internalMessage, 'internal only');
+  assert.equal(error.message, 'Internal server error');
```

Run `NODE_ENV=test CLIENT_URL=http://tenantos.local:5173 node --test tests/auth.test.js tests/auth.middleware.test.js tests/authorization.middleware.test.js tests/error-contract.test.js`
from the combined backend. Middleware operates on five strings with one exact role.

## Rojin — Member 4

- Implement the [exact record shapes and indexes](AUTH_DATABASE_CONTRACT.md).
  Extend the existing master provider with identityRepository.findByEmail({ email }),
  findById({ userId }), create({ email, name, passwordHash }) and tenantRepository.findById({ tenantId })
  returning an active matching trusted record with private assignment.
- Export authModelDefinitions for Membership and Session, createMembershipRepository({ Membership, tenantId })
  with findByUserId({ tenantId, userId }) and create({ tenantId, userId, role }),
  and createSessionRepository({ Session, tenantId }) with create, findById,
  findByRefreshTokenHash, rotate and revoke. Enforce scope, unique normalized global
  email, unique tenant membership, unique session IDs and unique live digests.
  Rotate by one conditional write on scope, ID, digest, unrevoked state and
  unchanged future deadline. Return updated row or null. Revoke and clear digest together.
- Export withRegistration({ tenantId, identityRepository, Membership }, write)
  using one shared client/session or obtain approval for recoverable provisioning.
  Force rollback and exercise concurrent refresh using two independent callers.
- Run `node --test tests/auth-storage.test.js` in backend for the executable
  package fixture. Then run `node --test integration/team-contracts.js` in the
  combined backend. These use doubles or simulated connections. Run npm test in
  database and add live transaction and compare-and-swap tests there.

## Siddharth — Member 2

- Complete in this branch: crypto, validation, authentication operations, strict
  storage adapter, ID resolution, configuration, single bootstrap, shared error,
  real crypto tests, controlled races and benchmark.
- Once the exports match, start.js automatically consumes database.authModelDefinitions
  and the default storage adapter. No service changes are expected. Add the approved
  registrationPolicy to the existing start call only after storage guarantees are
  verified. Approve eligibility, name, member default, duplicate handling and any
  existing-account invitation flow first. No implicit account linking.
- Run npm ci, npm run check:config, npm test, npm run bench:auth and
  `node --test integration/team-contracts.js` from backend. Start with npm start
  against a configured staging deployment. Exercise HTTP registration rollback,
  login, cookie rotation races, cross-tenant denial, live role change and logout.
  Verify startup readiness and shutdown. Production remains blocked until those
  checks and the database and HTTP deliverables are complete.
