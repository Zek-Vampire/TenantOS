# Member 2 completion report

Existing-account authentication passed real Express HTTP and live MongoDB checks.
The service now caps password work, validates JWT header type, protects refresh
credentials from serialization and exposes a tested transport handoff. Live
registration remains deliberately closed. See [test counts](AUTH_DAY_1_TEST_PLAN.md),
[owner gates](AUTH_INTEGRATION_GAPS.md) and [revision checklist](WEEK_2_IMPLEMENTATION_FREEZE.md).

## Godson — Express

Use one backend package with Siddharth's Node 26.x engine, .nvmrc 26.13.1,
CommonJS scripts and lockfile. The two locks resolve identical package versions.
Preserve Express 5.3.0, its existing HTTP dependencies, Mongoose 9.13.4,
argon2 0.45.3, jsonwebtoken 9.0.3 and Nodemon. The sibling database package owns
its own Mongoose connections. Use its public exports. Do not install a second
backend package. Production uses npm start and development npm run dev.

Recommended composition is src/start.js → loadApplicationConfig (Godson dotenv
first) → createServerLifecycle with injected createDatabaseHooks → one master
provider, tenant manager and provider → createServices → frozen runtime container.
This keeps tenantService, brandingService, tenantConfigService, resolveTenantDatabase
and authService. The native server.js CLI has its own integrated default and is
not required in parallel. Do not apply the retired patch. Use start.js in deployment
and, if direct invocation must remain, delegate the CLI to start after exporting
createServerLifecycle. Do not call both bootstrap paths. The default adapter
requires provider.stopAcceptingNewConnections. The injected path forwards the
hook when available and closes both pools after drain.

Keep one src/utils/service-error.js. Both branches agree on safe message,
private internalMessage and cause, brand and JSON. Keep the five-string principal.
See [exact controller mapping](AUTH_EXPRESS_INTEGRATION.md). Routes exist for
register, login and me. Wire the new helper only with approved cookie and CSRF
callbacks. Include HTTP header, replay, revocation and foreign-host tests.

## Rojin — persistence

The service consumes your public exports without repository replacements.
Resolve the live [assignment defect](AUTH_DATABASE_CONTRACT.md) and reconcile
the two lifecycle files before freeze. Verify assignment constraints even on
updates. Do not silently enable registration. Choose a shared-session transaction
or a recoverable workflow and supply the corresponding test capability.

## Nitesh — browser

| Operation | Current contract and next change |
|---|---|
| Login | POST email/password. Require accessToken, Bearer tokenType, expiresIn seconds and user { id, email, role }. Store only access in memory by verified slug. |
| Me | GET with Bearer returns flat data { id, email, role }. apiClient unwraps data. Wrap profile as { user: profile } before AuthContext. No name, tenant or permissions. |
| Refresh | Pending. Keep credentials include, send approved CSRF header, single-flight per tenant and generation. No JavaScript refresh storage. |
| Logout | Pending. Capture bearer before clearing the local session. Ignore stale completions and clear local state even on network failure. |
| Errors | Retry eligible 401 at most once after renewal. Do not refresh on 403. Cancel old requests on switch. Require matching generation on every response. |
| Authorization | Keep live granular checks closed. No admin privilege inferred from role text. Keep registry entries disabled until live browser acceptance. |

## Siddharth — next verification

Run the [command matrix](AUTH_DAY_1_TEST_PLAN.md). After approval use the dedicated
disposable database URI. Execute exactly the applicable future gate from backend.

- Transaction: `node integration/auth-live.js --registration-contract`. Requires
  rollback after both writes and one successful commit, login and duplicate denial.
- Compensation proposal: `node integration/auth-live.js --recovery-contract`.
  Requires Rojin’s tests/fixtures/registration-recovery module implementing
  failMembershipOnce({ master, Membership, tenantId }) returning
  assertIdentityWriteAttempted() and reconcile(). The gate expects a failed
  membership after identity write, no login, two safe recovery passes, no orphan,
  successful retry and duplicate denial. This assumes approved compensation by
  removal. Adapt expected terminal state if the team chooses another strategy.

Neither future gate passed in this run. Supply the approved registrationPolicy
only after the selected persistence gate passes. Keep the existing disabled-state
test until then. Re-run browser and live suites after HTTP transport is delivered.
