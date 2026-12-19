# Authentication assembly checklist

## Godson — Member 1

Use Siddharth's backend/package.json, package-lock.json, .nvmrc, .env.example
and src/utils/service-error.js together with Godson 0046b16 and Rojin ac58f2e.
Review [godson.patch](../backend/integration/patches/godson.patch). From the
assembled repository root preview with
`patch --dry-run -p1 < backend/integration/patches/godson.patch`.
Apply the reviewed changes in your integration branch. The patch prevents direct
server.js startup, distinguishes explicit null from an omitted database package
and checks diagnostics on internalMessage while testing public-safe message.
No changes to authenticate or requireRole are needed.

Use npm start or npm run dev. Both call start.js. The injected hooks call
createServices(repositories, { storage, config: config.auth }) once. Middleware uses

```js
const { authService } = appRuntime.getTenantContainer();
const { userId, sessionId, tenantId, role, tokenId } =
  await authService.authenticateAccessToken({ accessToken, tenantId: req.tenant.id });
```

Keep register and login bodies limited to email and password. A registration
policy must supply an approved name unless a new request field is approved.
Match the service's normalizeEmail helper in validators. Implement the
[controller and error mappings](AUTH_EXPRESS_INTEGRATION.md), cookies and CSRF.

In the assembled backend run npm ci, npm run check:config and npm test with test
configuration. Run `node --test integration/team-contracts.js` separately.
For isolated middleware checks run
`NODE_ENV=test CLIENT_URL=http://tenantos.local:5173 node --test tests/auth.test.js tests/auth.middleware.test.js tests/authorization.middleware.test.js tests/error-contract.test.js`.

## Rojin — Member 4

The public providers, authModelDefinitions, master findById, identity,
membership and session interfaces work. The [database contract](AUTH_DATABASE_CONTRACT.md)
lists verified signatures and caveats. Address missing-field handling, enforce
unique assignments, agree role syntax and define expiry cleanup. Keep
withRegistration disabled until a recoverable strategy is approved.

Run npm ci in database and backend. From backend run
`node --test integration/auth-repositories.js` for driver doubles. For live
checks use only a disposable MongoDB server listening on 127.0.0.1:27018.
The database package tests drop their dedicated databases. From the repository root run

```sh
export TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018
(cd database && node --test --test-isolation=none)
(cd backend && node --test integration/auth-live.js)
```

## Siddharth — Member 2

The canonical lifecycle, scoped repositories, real middleware and existing-user
flow are verified. No redesign of the existing-user service is pending.
After Rojin implements transaction-bound creation run from the assembled backend
with the dedicated test URI set on a transaction-capable instance

```sh
node integration/auth-live.js --registration-contract
```

This separate future gate expects both inserts to roll back on a forced callback
failure and successful registration to commit once, support login and reject
duplicates. It deliberately fails against disabled registration. If the team
chooses compensation, replace the transaction-specific assertions with agreed
recovery and partial-account checks. Then supply the approved registrationPolicy
to start, update the disabled-state checks, and test the actual controller flow,
cookie flags, CSRF, logout and account-linking rules. Rebenchmark on deployment.
