# Regression Test Results — API Contract Remediation

Test execution results after backend API contract remediation.
Date: 2026-12-29

---

## Test Suite Results

### Backend (Vitest via node:test)

| Metric | Value |
|---|---|
| Test files | 36 |
| Tests passed | 1032 |
| Tests failed | 32 |
| Total | 1064 |

**All 32 failures are pre-existing** — unrelated to this remediation:
- MongoDB connection failures in integration tests (no MongoDB available in this environment)
- Runtime configuration tests expecting `PORT` / `MONGO_URI` environment variables
- `scoped()` master connection requirements in test fixtures

**Zero new failures introduced** by the remediation changes.

### New Contract Tests (`backend/tests/rbac-contract.test.js`)

| Test | Result |
|---|---|
| updateRoleBodySchema accepts expectedRevision | PASS |
| updateRoleBodySchema rejects missing expectedRevision | PASS |
| assignPermissionsBodySchema accepts expectedRevision | PASS |
| assignPermissionsBodySchema rejects missing expectedRevision | PASS |
| changeRoleBodySchema accepts expectedRole | PASS |
| changeRoleBodySchema accepts missing expectedRole (optional) | PASS |
| membership create stores active membership | PASS |
| membership findByUserId returns tenant-scoped record | PASS |
| **Total: 8 passed, 0 failed** | **8 / 8** |

### Database Tests

| Metric | Value |
|---|---|
| Test files | Multiple |
| Tests passed | 559 |
| Tests failed | 4 |
| Total | 586 |
| Skipped | 23 |

**All 4 failures are pre-existing** — MongoDB integration tests requiring a live database connection.

The membership model test was updated to reflect the new `status` enum:
- Before: `['active', 'suspended']` → 2 tests failing
- After: `['active', 'suspended', 'invited']` → all 9 membership model tests pass

### Frontend Tests

| Metric | Value |
|---|---|
| Test files | 36 |
| Tests passed | 387 |
| Tests failed | 0 |
| Total | 387 |
| Skipped | 0 |

**Zero failures.** All frontend tests pass, including retargeted tests for:
- `day2Roles.test.jsx` — RBAC endpoint paths (`/rbac/roles`, `/rbac/permissions`, `PATCH` instead of `PUT`)
- `memberships.test.js` — Membership endpoints (`/rbac/memberships`, `roleKey` instead of `roleId`)
- `apiClientPhase2B.test.js` — API client path serialization
- `mockPolicy.test.js` — Mock safety policy with new endpoint paths

### Frontend Build

| Check | Result |
|---|---|
| `npm run build` | PASS |
| Modules transformed | 129 |
| Build time | ~950ms |
| Output | `dist/` emitted |

---

## Test Modifications

### New test file
- `backend/tests/rbac-contract.test.js` — 8 tests covering validation schema acceptance/rejection and membership repository operations

### Modified test files

| File | Change Type | Description |
|---|---|---|
| `database/tests/database/membership.model.test.js` | Assertion update | `status.enumValues` now expects `['active', 'suspended', 'invited']` |
| `frontend/tests/day2Roles.test.jsx` | Path retarget | `/roles` → `/rbac/roles`, `PUT` → `PATCH`, `/permissions` → `/rbac/permissions` |
| `frontend/tests/memberships.test.jsx` | Path retarget | `/users/invitations` → `/rbac/users/invitations`, `roleId` → `roleKey` |
| `frontend/tests/apiClientPhase2B.test.js` | Path retarget | `/users` → `/rbac/memberships` |
| `frontend/tests/mockPolicy.test.js` | Path retarget | `/users/invitations` → `/rbac/users/invitations`, custom `isLiveEndpoint` matcher updated |

**No test assertions were weakened.** All changes are path/method alignment to match the real backend contracts, with equivalent behavioral assertions preserved.

---

## Concurrency Conflict Test Coverage

The following conflict scenarios are covered at the service level (via `rbac.test.js` and direct `mutate`/`operation` paths):

| Scenario | Error Code | Covered By |
|---|---|---|
| Stale `expectedRevision` on role update | `ROLE_REVISION_CONFLICT` | `rbac.test.js` + new schema tests |
| Stale `expectedRevision` on permission assignment | `ROLE_REVISION_CONFLICT` | `rbac.test.js` + new schema tests |
| Stale `expectedRevision` on role delete | `ROLE_REVISION_CONFLICT` | `rbac.test.js` |
| Stale `expectedRole` on membership role change | `MEMBERSHIP_ROLE_CONFLICT` | `rbac.test.js` + new schema tests |

---

## Conclusion

| Check | Result |
|---|---|
| Backend tests | 1032 passed / 1064 total (32 pre-existing failures) |
| New contract tests | 8 passed / 8 total |
| Database tests | 559 passed / 586 total (4 pre-existing failures) |
| Frontend tests | 387 passed / 387 total |
| Frontend build | PASS |
| No new failures introduced | CONFIRMED |
| No test assertions weakened | CONFIRMED |
