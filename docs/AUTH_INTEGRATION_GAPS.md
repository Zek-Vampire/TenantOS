# Hybrid authentication integration status

Source baseline: Siddharth fe6757a, Godson 0046b16, Rojin ac58f2e. Independent
branches were assembled in a temporary directory for testing. The service checkout
does not contain a database package or Express application.

## Verified

- Node 26.13.1, npm 11.20.0. The backend lockfile preserves Godson's existing
  versions and adds argon2 0.45.3 and jsonwebtoken 9.0.3. No extra loader.
- Production start.js calls Godson's lifecycle once with the database hooks.
  One master provider, connection manager and tenant provider supply the frozen
  container. Model definitions from the database package take precedence over
  extra definitions with the same name. Registry lookup by ID works.
- MongoDB 8.0.40 on an isolated local instance passed real password login,
  global identity and tenant membership reads, current role changes, signed
  token checks, tenant binding, concurrent refresh, replay rejection, logout,
  session expiry and shutdown. Seed data used the real repository create methods.
  The service called the real registration gate separately and wrote nothing.
- The [test report](AUTH_DAY_1_TEST_PLAN.md) separates live runs from driver
  doubles and shows results before and after the proposed Express patch.

## Outstanding decisions and implementation

| Owner | Remaining work |
|---|---|
| Godson | Review [compatibility patch](../backend/integration/patches/godson.patch), keep one entrypoint and error class, implement controllers, cookies and CSRF. Confirm the name source and registration disclosure. |
| Rojin | Keep registration closed until provisioning is recoverable. Confirm database assignment uniqueness, role format, handling of malformed rows and revoked digest retention. |
| Team | Decide eligibility, existing-account linking, logout after access expiry, repeated logout behavior and production hashing capacity. |
| Siddharth | Run the transaction acceptance command after provisioning lands. Supply an approved policy and validate the HTTP flow once routes exist. |

No JWT-level revocation list is assumed. Rotation invalidates the old refresh
credential. Previously issued access tokens still require an active session.
