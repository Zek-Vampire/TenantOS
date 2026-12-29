# Week 3 Day 2 and Day 3 · Siddharth service verification

The initial checkout was clean on Siddharth at 7579974ed6e3e7df697c3c183ab7f3f56bf1e9b4. All implementation evidence and test inputs came from that local checkout. The initial Git inventory also displayed other branch names and tip summaries before the branch restriction was read. No other branch contents were opened or used in this verification.

## Day 2

The Node service work is complete against the [service contract](RBAC_SERVICE_CONTRACT.md). The existing policy module remains the only production source for 20 permissions and five defaults. Tests pin the exact catalogue, check each of the 100 decisions and exercise missing associations. Owner and Admin each have 20 permitted entries, Manager six, Viewer four and Member zero. A tenant-local grant is required even for Owner.

Role CRUD uses immutable keys, protected system roles and logical deletion. Membership checks cover active and suspended references. RolePermission changes are additive or remove one association, including a disabled grant. Assignment verifies current membership, expectedRole and active target, and rejects ordinary Owner transfers in either direction. Deleted key reservation, uniqueness, transactional integrity and atomic revision checks remain persistence obligations.

## Day 3

The local evaluator and service composition are complete. Invalid role syntax denies before storage. The service reloads current membership, resolves the local role and associations, applies the system ceiling, and rechecks role revision and membership before allowing. A later revocation can still race a subsequent action. Sensitive writes need their own transactional protections.

The runtime still fails closed without required production dependencies. The service-only integration uses real password hashing and token verification with fixture storage. It verifies tenant mismatch, a stale Manager principal, demotion to Member with continued profile access, and suspension. HTTP middleware and real persistence remain unverified in this checkout.

## Changed files

| Path | Purpose |
|---|---|
| backend/src/modules/rbac/role.service.js | Enforce revision zero on creation and distinguish unchanged metadata while still calling the repository for a conditional update. |
| backend/src/modules/rbac/records.js | Reject conflicting permission keys and resource/action pairs during evaluation and assignment. |
| backend/src/modules/rbac/repositories.js | Avoid reading tenant and error-code accessors, sanitize receipt validation errors and check for shutdown between asynchronous factory calls. |
| backend/src/modules/rbac/permission.service.js | Require a well-formed role key on the authenticated principal. |
| backend/tests/fixtures/rbac.js | Model unchanged metadata without consuming a revision. |
| backend/tests/rbac-policy.test.js | Pin the exact approved permission keys independently of the exported catalogue. |
| backend/tests/rbac.test.js | Cover stale and unchanged writes, disabled grant removal, initial revision, ambiguous permissions, scope and error handling, invalid principals and mid-read changes. |
| backend/tests/rbac-runtime.test.js | Reproduce shutdown during repository construction. |
| backend/integration/rbac-auth.js | Exercise authentication and RBAC together without an Express dependency. |
| docs/RBAC_SERVICE_CONTRACT.md | Record validation, storage and no-op behavior. |
| docs/RBAC_CROSS_BRANCH_HANDOFFS.md | Clarify the conditional metadata update contract. |
| docs/RBAC_WEEK3_VERIFICATION.md | Record results, scope and remaining dependencies. |

## Test evidence

Node 26.13.1, from backend. Counts overlap. All completed suites had zero failures, skips and cancellations. Five of the first eight new regression cases failed against the unmodified implementation before the fixes. They covered metadata no-ops, initial revisions, duplicate permission identities, unsafe accessors and shutdown during repository construction.

| Command | Before | After |
|---|---:|---:|
| `node --test --test-isolation=none tests/rbac*.test.js` | 30/30 | 39/39 |
| `node --test --test-isolation=none tests/auth*.test.js` | 59/59 | 59/59 |
| `node integration/rbac-middleware.js` | Exit 1 before discovery | Exit 1 before discovery |
| `node --test` | 326/326 | 335/335 |
| `node integration/rbac-auth.js` | New script | 1/1 |

No unresolved Siddharth test failures, existing unit regressions or additional environment failures were observed. The middleware script failed to load its dependencies on both runs. This is an integration dependency, not a skipped or passing test. The standalone Node suite does not discover that script.

## Remaining integration work

- **Godson** — backend/integration/rbac-middleware.js:11 first requires the absent backend/src/middleware/auth.middleware.js. The checkout also lacks backend/src/middleware/permission.middleware.js and backend/src/runtime/app-runtime.js. In a combined environment, publish the frozen container and verify authenticated Host matching before calling permissionService.evaluate({ principal: { userId, tenantId, role }, resource, action }). Allow only an explicit boolean true. Require authorization before roleService calls. Verify route registration in backend/src/routes/index.js, then run the middleware and protected HTTP tests.
- **Rojin** — database/src/index.js and the database package are absent here. Supply tenant-local Role, Permission, RolePermission and Membership models via database/src/models/tenant-model-registry.js. The expected database/src/repositories/ files are role.repository.js, permission.repository.js, role-permission.repository.js and membership.repository.js. Export the four factories named in the [handoff](RBAC_CROSS_BRANCH_HANDOFFS.md). Each method must bind the trusted tenantId and return { ok: true, data } or a typed failure. Keep existing authentication projections intact. Verify database isolation, permanent deleted keys, idempotent seeding, per-tenant uniqueness, atomic expectedRevision and expectedRole predicates and assignment/deletion races on real MongoDB. These paths describe integration targets, not findings about unseen code.
- **Shared** — Verify full Member workspace compatibility before changing the empty grant set. Run production startup, real protected endpoint tests and persistence tests once the packages are available. No MongoDB or Express integration success is claimed here.
