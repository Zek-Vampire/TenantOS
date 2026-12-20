# Week 2 implementation freeze

**Hold the freeze.** Existing-account integration is testable. Live duplicate
tenant assignments and seven combined test failures remain open. See the
[command matrix](AUTH_DAY_1_TEST_PLAN.md), [owner gates](AUTH_INTEGRATION_GAPS.md)
and [handoff](MEMBER_2_HANDOFF.md).

| Branch | Inspected revision |
|---|---|
| Siddharth | 48cb98f2b6c8ffe126e14cc9b2e771e3ba66209e plus uncommitted closure changes |
| Godson | 3bbc5a4053c14b18d54d3bb1bf8e451e177d46fb |
| Rojin | 7b34a8c33356aa264229e7d46926fc87dcf02c87 |
| Nitesh | 92d5b94a8dfe957e1859a5ac54c259af4fdde394 |
| main | 65ccd6f3245dfcf25d7549b407cea82b73698b34 reference only |

The local Godson reference was 41ca6a3. The assembly used the four newer
backend files from the remote revision, including the actual auth routes.
VERIFIED refers only to the evidence described in the row.

## A. Godson — Member 1

| Item | Status | Evidence or gate |
|---|---|---|
| Tenant resolution | VERIFIED | Host selected tenant in live HTTP |
| Express runtime | PARTIALLY IMPLEMENTED | Injected lifecycle passes, default requires drain support |
| Authentication middleware | VERIFIED | Live me, revoked and foreign calls |
| Authorization middleware | VERIFIED | Exact single-role middleware and live role change |
| Authentication routes | PARTIALLY IMPLEMENTED | Login and me work, register fails closed |
| Refresh route | NOT STARTED | No handler |
| Logout route | NOT STARTED | No handler |
| Cookie and CSRF | BLOCKED BY DECISION | Transport proposal pending |
| Shared error contract | PARTIALLY IMPLEMENTED | Branded errors work, unknown error masking fails in test |
| Canonical startup | BLOCKED BY DECISION | Select one deployment script |
| HTTP response contract | PARTIALLY IMPLEMENTED | Login and flat me verified, browser alignment pending |

## B. Siddharth — Member 2

| Item | Status | Evidence or gate |
|---|---|---|
| Password hashing | VERIFIED | Real Argon2id, bounds and overload tests |
| Identity lookup | VERIFIED | Live master repository |
| Login | VERIFIED | Live HTTP |
| JWT signing and verification | VERIFIED | Real JWT and rejection tests |
| Session management | VERIFIED | Live expiry and missing rows |
| Refresh rotation | VERIFIED | Live service race and replay |
| Logout and revocation | VERIFIED | Service logout followed by HTTP 401 |
| Tenant membership validation | VERIFIED | Missing, suspended and changed roles |
| Current user | VERIFIED | Live flat profile |
| Authentication interface | VERIFIED | Five-field principal and handoff tests |
| Service integration | PARTIALLY IMPLEMENTED | Existing accounts pass, conflicting provider semantics remain |
| Registration policy boundary | VERIFIED | Denial with no writes, provisioning still blocked |
| RBAC service contract | IMPLEMENTED | Current role only, grants require approval |

## C. Rojin — Member 4

| Item | Status | Evidence or gate |
|---|---|---|
| Master identity repository | VERIFIED | Real login and hash selection |
| Tenant membership repository | VERIFIED | Live role change |
| Tenant session repository | VERIFIED | Live create, read and conditional writes |
| Database isolation | PARTIALLY IMPLEMENTED | Separate assignments pass, collisions possible |
| Unique database assignment | NOT STARTED | Two competing inserts both passed |
| Atomic rotation | VERIFIED | Exactly one winner |
| Expiry and revocation | PARTIALLY IMPLEMENTED | Live rejection passes, retention and malformed rows unresolved |
| Registration provisioning | BLOCKED BY DECISION | Disabled callback |
| Real MongoDB verification | VERIFIED | 149 database cases including two live suites, separate assignment gate fails |

## D. Nitesh — Member 3

| Item | Status | Evidence or gate |
|---|---|---|
| Tenant-aware login | PARTIALLY IMPLEMENTED | Demo and guarded adapter, live flag off |
| Current-user restoration | PARTIALLY IMPLEMENTED | Flat response mismatch |
| Session state | VERIFIED | Frontend tests with jsdom storage |
| Refresh transport | BLOCKED BY ANOTHER MEMBER | Requires HTTP delivery |
| Logout integration | PARTIALLY IMPLEMENTED | Local cleanup, server revocation pending |
| Permission checks | BLOCKED BY DECISION | Demo-only catalogue |
| Protected routes | VERIFIED | Frontend tests only |
| API registry | IMPLEMENTED | Auth entries disabled |
| Error states | PARTIALLY IMPLEMENTED | Generation and 401 handling, live recovery pending |

## E. Freeze conditions

- [ ] Owners commit their independent work and update tested SHAs.
- [x] Current contracts and unresolved proposals documented.
- [ ] Reconcile provider drain, capacity and startup behavior.
- [ ] Enforce database assignment uniqueness and pass the isolation gate.
- [x] Registration explicitly disabled pending provisioning.
- [ ] Approve refresh and logout transport, CSRF and expiry policy.
- [ ] Align the frontend with flat me data and verify a browser session.
- [x] Hand off per-owner changes and acceptance commands.
- [x] Record exact baseline revisions.
- [ ] Resolve test-mode masking and obtain agreement on deferred features.

No branch should be declared release-ready from the alternate database snapshot
alone. Re-run the official combined suites after owner changes.
