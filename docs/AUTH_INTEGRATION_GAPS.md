# Remaining integration decisions

> Scope — The combined test assembly included Express and database changes that are excluded from the Siddharth branch.

[Current evidence](AUTH_DAY_1_TEST_PLAN.md) · [Pinned heads](WEEK_2_IMPLEMENTATION_FREEZE.md)

| Owner | Verified | Remaining action |
|---|---|---|
| Godson and Siddharth | Exact tenant origin on login, refresh and logout. Credentialed auth CORS and expiration alignment. | Validate production HTTPS routing, registry values and trusted proxy boundaries. Decide whether to add a CSRF token in depth. No fallback for absent Origin. |
| Rojin and Siddharth | [Retryable cleanup](CONNECTION_MANAGER_RECONCILIATION.md), live leases, Saga and session retention. | Audit legacy records and agree operator recovery, cancellation and escalation procedures. |
| Nitesh | Both live workspaces passed Chromium with one API and the current frontend. | Verify the deployed HTTPS topology and chosen live feature flags. Keep demo permissions out of enforcement. |
| Product and security owners | Registration disabled. Current roles have no implicit hierarchy. | Sign off [provisioning policy](REGISTRATION_PROVISIONING_DECISIONS.md) and [permissions](RBAC_PERMISSION_DECISIONS.md) before opening signup or elevated operations. |

No unresolved regression in the recorded final suites. Local browser evidence
does not establish production domain ownership or proxy configuration.
