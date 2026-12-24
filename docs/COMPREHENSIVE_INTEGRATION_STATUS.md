# TenantOS integration status

**Release blocked.** Node 26.13.1, disposable MongoDB 8.0, real Express, Vite and Playwright Chromium. Reviewed main 65ccd6f and Siddharth 34905ba plus this working tree. Remote Godson f03fc6c and Nitesh 9aa71ea were newer than local tracking refs 7cc7324 and 4131b65. Rojin 677f857 matched. No historical patches applied.

Godson added tenant-aware authentication Origin checks including register, route CORS and preservation of frontendOrigin in tenant resolution. Nitesh's current client passed the wire contract and two-workspace browser journey. The canonical entry point uses Siddharth's container with Rojin's providers. Godson's alternate wrapper still strips frontendOrigin. Godson's database copy is excluded to keep one authoritative Rojin implementation. Overlapping service modules, runtime configuration, service error and backend package files use Siddharth's versions. Godson owns the HTTP middleware, routers and server.

## Acceptance by scenario

| Scenarios | Evidence and limits |
|---|---|
| 1–7 resolution, login, me, expiry, rotation, concurrency and logout | Live Acme and Globex browser pass. HTTP rotation race produced one winner and one rejection. Login origin serialization and global CORS remain blocked. |
| 8 logout-all | Service rechecks active identity and membership, validates scoped bulk receipt and rereads current session. Controlled race tests pass. No live bulk repository or route. |
| 9–10 password reset and verification | Controlled tests only. Pending expiry and consumed retention receipts checked. No global invalidation, delivery or MongoDB proof. |
| 11–13 switching, isolation and role changes | Browser workspace switch, cross-tenant credential rejection and live membership reread passed. Multi-tab synchronization remains open. |
| 14–16 origin setting and suspensions | Owner and admin writes, public data.tenant, config readback, member denial, suspended membership and tenant, invalid input and sibling isolation assertions ran. Extra targeting fields accepted. ID lookup uses the master model's private _id/slug projection, then active slug-to-ID recheck. Atomic suspension race remains. |
| 17–18 provisioning and recovery | Real operator worker, interrupted after membership persistence, resumed after lease expiry. Verified assignment, owner, invitation, exact roles, unchanged replay and changed fingerprint rejection. Index initialization conflict remains. |
| 19 session retention | Real migration, rotation, repeated revocation, TTL index and eventual deletion passed. Existing populated bad dates require repair. |
| 20–22 recovery, audit and provisioning retention | Policy arithmetic tested. Models or deadlines and TTL indexes missing. No live retention credit. |
| 23 shutdown | Real browser and HTTP runs drained and closed. Option C simulations cover startup failure, concurrent shutdown, late opens, failed cleanup, signal status and no retry. No production outage simulation. |

## Before release

Rojin must reconcile provisioning indexes, implement missing persistence, atomic active-tenant writes and migration safety. Godson must enforce exact request shapes, tenant-only CORS and serialized origins, preserve the alternate registry projection and update stale fixtures. Nitesh needs cross-tab coordination and gated new flows. Approve CSRF, deployment topology and recovery policies before connecting public routes. Existing Owner/Admin permission and trusted provisioning policy stand. Public signup remains closed.

[Commands and results](INTEGRATION_TEST_LEDGER.md) · [Persistence](PERSISTENCE_CONTRACTS.md) · [Recovery](AUTH_RECOVERY_INTEGRATION.md) · [Handoffs](CROSS_BRANCH_HANDOFFS.md)
