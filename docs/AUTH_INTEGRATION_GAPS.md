# Historical integration decisions on Siddharth

**For Phase 5 use the [current integration contracts](PHASE_5_AUTH.md).**
The patch instructions below apply only to the older pinned assembly.
Do not use them with the current Godson and Rojin revisions.

[Published heads](WEEK_2_IMPLEMENTATION_FREEZE.md) · [Test evidence](AUTH_DAY_1_TEST_PLAN.md)

| Area | Implemented | Remaining |
|---|---|---|
| Lifecycle | [Option C](CONNECTION_MANAGER_RECONCILIATION.md) preserves failed cleanup without retry. Five focused integration checks passed. | Include the database shutdown patch in the assembled tree. |
| Browser | The [compatibility patch](../backend/integration/patches/tenant-browser.patch) passed Chromium with Acme and Globex, plus credentialed preflight and cookie tests. | Include the patch in the combined backend. Validate deployed HTTPS routing and domain ownership separately. |
| Registration | The [protected CLI](REGISTRATION_PROVISIONING_DECISIONS.md#protected-one-shot-worker) passed both paths against MongoDB. Public signup remains disabled. | Supply operator-approved records under a dedicated account. |
| Roles | Owner and Admin can update their tenant’s frontend origin. | All additional grants are denied by policy. |

## Assembling the shutdown fix

From the combined tree's backend directory, apply the [shutdown patch](../backend/integration/patches/tenant-shutdown.patch)
to the sibling database package at the pinned Rojin revision. The patch changes
the manager and its lifecycle regression test. The backend test is unchanged.

```sh
patch --dry-run --batch --forward -d ../database -p1 < integration/patches/tenant-shutdown.patch
patch --batch --forward -d ../database -p1 < integration/patches/tenant-shutdown.patch
node --test tests/tenant-connection-manager.test.js ../database/tests/database/tenant-connection-manager*.test.js
```

## Assembling the browser integration

From the combined backend containing the [pinned Godson sources](WEEK_2_IMPLEMENTATION_FREEZE.md)
and Siddharth modules, check and apply the patch once in that assembly.

```sh
patch --dry-run --batch --forward -p1 < integration/patches/tenant-browser.patch
patch --batch --forward -p1 < integration/patches/tenant-browser.patch
```

The patch moves credentialed CORS from the global app to the tenant router
after Host parsing. Login, refresh and logout independently recheck the
active tenant ID and exact origin. The adapter and middleware retain the
optional public origin. Cookie expiry uses the service's absolute
refreshExpiresAt milliseconds. The two test fixtures supply the new contracts.
No global fallback applies. The patch does not change the published branch.

Run `node integration/team-contracts.js`. For the live tests, use an isolated
backend without .env and disposable MongoDB on 127.0.0.1:27018. Set
TENANTOS_TEST_MONGODB_URI to mongodb://127.0.0.1:27018 and TENANTOS_FRONTEND
to the absolute frontend directory with dependencies and Chromium installed.
Run `node integration/auth-live.js`, `node integration/provisioning-live.js`
and `node integration/browser-live.js`. The Chromium test needs port 5187
and waits for real session deadlines.
