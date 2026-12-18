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

## Temporary assembly

Godson 0046b16 and Rojin d3d9a9f were inspected separately. The temporary
assembly used their relevant source files, Siddharth's shared ServiceError
and service modules. With NODE_ENV=test and CLIENT_URL=http://tenantos.local:5173,
run `node --test --test-isolation=none <file>` separately for each row.

| File | Passed | Failed | Skipped |
|---|---:|---:|---:|
| tests/auth.test.js including the real middleware case | 19 | 0 | 0 |
| tests/auth.middleware.test.js | 38 | 0 | 0 |
| tests/authorization.middleware.test.js | 19 | 0 | 0 |
| tests/error-contract.test.js unchanged | 29 | 2 | 0 |
| Separate copy with proposed F5 expectations | 31 | 0 | 0 |
| integration/team-contracts.js | 5 | 0 | 0 |

The two F5 failures require [assertion changes](MEMBER_2_HANDOFF.md). The
combined auth run includes the local cases. Do not add overlapping totals.
Real middleware checked frozen req.auth, single-role matching, missing/revoked
sessions, foreign or malformed principals and a branded 503 reaching the error
handler. Lifecycle checks used real Express and Mongoose code with simulated
connections and queries. No live MongoDB authentication or cookie routes were tested.

## Live acceptance still required

Seed overlapping IDs in Acme and Globex. Exercise both directions, spoofed tenant
fields and suspended tenants. Verify no foreign reads, membership fallback or
credential leaks. Force failure between master and membership writes and inspect
both databases. Race duplicate email inserts, two refresh clients and logout versus
refresh. Require at most one rotation winner and no usable token after logout.
Check expiry before TTL cleanup, role updates and suspended memberships. Confirm
cookie flags, CSRF, HTTP failure envelopes, readiness and shutdown under outages.
