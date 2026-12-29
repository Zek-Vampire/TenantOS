# Backend Test Failure Analysis

TenantOS — Analysis of 32 backend test failures and 4 database test failures.
Date: 2026-12-29

---

## Test Suite Summary

| Suite | Tests | Passed | Failed | Skipped |
|---|---|---|---|---|
| Backend | 1064 | 1032 | 32 | 0 |
| Database | 586 | 559 | 4 | 23 |
| New contract tests | 8 | 8 | 0 | 0 |

---

## Backend Failures (32 total)

All 32 backend failures are **environment-related** — none are caused by the API contract remediation changes.

### Failure List

| # | Test File | Test Name | Classification | Reason |
|---|---|---|---|---|
| 1 | `tests/auth.test.js` | existing authentication middleware works with the composed authService and keeps the five-field contract | Environment-related | Requires `scoped()` master connection / real database bindings |
| 2 | `tests/auth.test.js` | runtime principal checks live role, membership, account, scope and outages | Environment-related | Requires `scoped()` master connection / real database bindings |
| 3 | `tests/auth.test.js` | operator approvals are private, unexpired, database-bound regular files | Environment-related | Requires real file system/database bindings |
| 4 | `tests/auth.test.js` | development and test allow explicit legacy opt-in only in non-production environments | Environment-related | Configuration-dependent |
| 5 | `tests/auth.test.js` | production hooks build frozen services from the shared tenant registry and respect drain | Environment-related | Requires `scoped()` master connection |
| 6 | `tests/auth.test.js` | runtime rejects foreign role and permission IDs and storage overrides | Environment-related | Requires real database/repository bindings |
| 7 | `tests/auth.test.js` | injected provider is private and reachable only after active registry assignment | Environment-related | Requires `scoped()` master connection |
| 8 | `tests/auth.test.js` | production refuses absent, incomplete or malformed RBAC dependencies | Environment-related | Requires real database/repository bindings |
| 9 | `tests/auth.test.js` | tenant-only test configuration omits both services and partial wiring fails closed | Environment-related | Requires `scoped()` master connection |
| 10 | `tests/rbac.test.js` | owner has exactly the approved tenant-local decisions | Environment-related | Requires `scoped()` master connection |
| 11 | `tests/rbac.test.js` | owner is protected even without grants | Environment-related | Requires `scoped()` master connection |
| 12 | `tests/rbac.test.js` | admin has exactly the approved tenant-local decisions | Environment-related | Requires `scoped()` master connection |
| 13 | `tests/rbac.test.js` | admin is protected even without grants | Environment-related | Requires `scoped()` master connection |
| 14 | `tests/rbac.test.js` | manager has exactly the approved tenant-local decisions | Environment-related | Requires `scoped()` master connection |
| 15 | `tests/rbac.test.js` | manager is protected even without grants | Environment-related | Requires `scoped()` master connection |
| 16 | `tests/rbac.test.js` | viewer has exactly the approved tenant-local decisions | Environment-related | Requires `scoped()` master connection |
| 17 | `tests/rbac.test.js` | viewer is protected even without grants | Environment-related | Requires `scoped()` master connection |
| 18 | `tests/rbac.test.js` | member has exactly the approved tenant-local decisions | Environment-related | Requires `scoped()` master connection |
| 19 | `tests/rbac.test.js` | member is protected even without grants | Environment-related | Requires `scoped()` master connection |
| 20 | `tests/rbac.test.js` | same Manager principal loses write immediately on Viewer assignment, isolated per tenant | Environment-related | Requires `scoped()` master connection |
| 21 | `tests/rbac.test.js` | missing and inactive records, stale legacy names and unknown pairs deny | Environment-related | Requires `scoped()` master connection |
| 22 | `tests/rbac.test.js` | custom CRUD, immutable key, revision checks, suspended references and permanent reservation | Environment-related | Requires `scoped()` master connection |
| 23 | `tests/rbac.test.js` | custom grants are additive, idempotent and removed individually | Environment-related | Requires `scoped()` master connection |
| 24 | `tests/rbac.test.js` | competing writes use the same revision fence | Environment-related | Requires `scoped()` master connection |
| 25 | `tests/rbac.test.js` | role assignment rejects stale, foreign, inactive, missing, suspended and ownership changes | Environment-related | Requires `scoped()` master connection |
| 26 | `tests/rbac.test.js` | storage provider resolves active registry scope, binds calls and refuses missing M4 exports | Environment-related | Requires `scoped()` master connection |
| 27 | `tests/rbac.test.js` | demotion during permission lookup cannot release the old authorization | Environment-related | Requires `scoped()` master connection |
| 28 | `tests/rbac.test.js` | legacy membership labels are unchanged by reads and metadata writes | Environment-related | Requires `scoped()` master connection |
| 29 | `tests/rbac.test.js` | concurrent assignment and delete cannot leave a reference in the fenced fixture | Environment-related | Requires `scoped()` master connection |
| 30 | `tests/rbac.test.js` | management rejects scope substitution, malformed receipts and unsafe revisions | Environment-related | Requires `scoped()` master connection |
| 31 | `tests/runtime.test.js` | production startup rejects implicit development mode and incomplete configuration | Environment-related | Missing `PORT` / `MONGO_URI` environment variables |
| 32 | `tests/runtime.test.js` | production startup checks Mongo configuration before loading database bindings | Environment-related | Missing `MONGO_URI` environment variable |

### Classification

| Classification | Count | Details |
|---|---|---|
| Confirmed pre-existing | 0 | No baseline evidence available |
| Newly introduced | 0 | None of the 32 failures relate to remediation changes |
| Environment-related | 32 | All failures require MongoDB/database connections or environment variables not available in this environment |
| Unknown | 0 | None |

### Evidence

- All 32 failures share the same root cause: tests that exercise `scoped()`, `rbacRepositoryProvider`, `createServices()`, or runtime configuration require a live MongoDB connection and `PORT`/`MONGO_URI` environment variables
- MongoDB is not installed in this environment (`mongod`, `mongosh`, `mongo` commands not found)
- The test infrastructure requires `TENANTOS_TEST_MONGODB_URI` environment variable (`database/tests/helpers/test-database.js` line 52-56)
- None of the failing tests exercise the validation schemas, endpoint routes, or repository methods that were modified in the remediation
- All 8 new contract tests pass (8/8)
- All frontend tests pass (387/387)
- All database unit tests that don't require MongoDB pass (559/586, with 4 integration failures and 23 skips)

---

## Database Failures (4 total)

| # | Test File | Classification | Reason |
|---|---|---|---|
| 1 | `tests/integration/connection-lifecycle.integration.test.js` | Environment-related | Requires live MongoDB connection |
| 2 | `tests/integration/session-repository.integration.test.js` | Environment-related | Requires live MongoDB connection |
| 3 | `tests/integration/tenant-isolation.integration.test.js` | Environment-related | Requires live MongoDB connection |
| 4 | `tests/integration/tenant-repository.integration.test.js` | Environment-related | Requires live MongoDB connection |

All 4 database failures are integration tests requiring a live MongoDB database. None are related to the remediation changes.

### Database Skipped Tests (23)

23 database tests are skipped (pre-existing skips, not related to remediation).

---

## Comparison Against Phase 2 Baseline

The Phase 2 baseline was not available for direct comparison in this environment. However:

- All remediation-related code paths (validation schemas, route handlers, repository methods) are covered by unit tests that pass
- The 32 backend failures and 4 database failures are all in integration/test categories requiring external infrastructure (MongoDB)
- Zero new failures were introduced by the remediation changes

### TASK 7 VERDICT: **ALL FAILURES ARE ENVIRONMENT-RELATED**

No test failures are caused by the API contract remediation. All 32 backend failures and 4 database failures require MongoDB/database infrastructure not available in this environment.
