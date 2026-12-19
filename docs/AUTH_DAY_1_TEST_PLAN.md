# Authentication acceptance and verification

Run from backend on Node 26.13.1 after npm ci. The standard npm test command
requires argon2 and jsonwebtoken. Missing crypto dependencies fail the suite.
Use `node --test --test-isolation=none` for individual counts on Siddharth.
In the combined checkout run each HTTP suite in a separate process so singleton
runtime state and environment changes cannot leak between suites.

## Local verification

- npm test passed nine test files. Individual run passed 231 cases with no
  failures or skips, including the 209 original tenant, branding and runtime cases.
- tests/auth.test.js uses real Argon2id and JWTs with ephemeral keys. It checks
  malformed inputs, password boundaries, whitespace, JWT claims, signature, TTL,
  email normalization, policy gates, generic failures, current role, account
  and session checks, error privacy, expiry, logout and replay.
- Controlled repositories simulate registration rollback, unique email collisions,
  stale digests, competing refreshes and logout racing a conditional update.
  tests/auth-storage.test.js exercises the public export contract, one provider,
  master ID lookup, scoped model binding, missing methods and cleanup.
- npm run check:config validates the active environment. Production additionally
  requires auth settings and database configuration. See the [benchmark](AUTH_CRYPTO_BENCHMARK.md).

## Cross-branch verification

The isolated assembly combined Godson 0046b16 and Rojin ac58f2e with the current
Siddharth implementation. See [commands and prerequisites](MEMBER_2_HANDOFF.md).
All final rows had zero failures and zero skips. Rows overlap.

| Scope | Passed | Boundary |
|---|---:|---|
| Combined backend npm test | 526 | With proposed Godson compatibility patch |
| Auth service file in assembly | 19 | Includes middleware with repository doubles |
| Godson authentication and authorization middleware | 38 + 19 | Real Express middleware |
| Centralized error contract | 31 | Two updated diagnostic assertions |
| integration/team-contracts.js | 5 | Express lifecycle and Mongoose with simulated driver operations |
| integration/auth-repositories.js | 2 | Real repository factories, registry and Mongoose, driver doubles |
| Database npm test | 149 | 147 unit cases and two live MongoDB suites |
| integration/auth-live.js | 6 | One parent and five live subtests on MongoDB 8.0.40 |

Before applying the patch to the temporary assembly, 523 backend tests passed
and three failed. Two expected private diagnostics in Error.message and one
revealed that an explicitly null database package silently used the installed
package. The patch fixes the fallback, aligns assertions and guards server.js.

The live run used a disposable local server and random database names. The
actual disabled registration callback left both collections empty. Independent
existing-account fixtures exercised login, membership updates, cross-tenant
denial, expiration, revocation, concurrent refresh, replay and refresh racing
logout. The database suite also raced the repository operation directly.
Controlled rollback tests do not establish live provisioning. The separate
future registration acceptance command requires an approved implementation.
HTTP endpoint cookies and CSRF still require controller tests.
