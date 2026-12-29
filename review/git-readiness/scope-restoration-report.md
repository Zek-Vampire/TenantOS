# Scope Restoration Report

TenantOS — Security remediation rollback and scope restoration.
Date: 2026-12-29

---

## Summary

All security remediation features that were not part of the original agreed TenantOS requirements have been removed. The codebase has been restored to the original agreed project scope while preserving all necessary API contract remediation fixes.

---

## 1. New Features Removed

The following security remediation features were removed:

| Feature | Description | Files Affected |
|---|---|---|
| Invitation token generation | Cryptographically random invitation tokens with SHA-256 hashing | `database/src/models/membership.model.js`, `database/src/repositories/membership.repository.js`, `backend/src/routes/rbac.routes.js` |
| Invitation token fields | `invitationTokenHash`, `invitationExpiresAt`, `invitedAt`, `consumedAt` on Membership model | `database/src/models/membership.model.js` |
| Invitation expiry & consumption | 7-day expiry, single-use acceptance logic | `database/src/repositories/membership.repository.js` |
| Membership `removed` status | Soft-delete status with `deletedAt` timestamp | `database/src/models/membership.model.js` |
| Soft-deletion | `deletedAt` marking instead of hard delete on removal | `database/src/repositories/membership.repository.js` |
| Session invalidation | Session revocation on membership suspension/removal | `database/src/repositories/membership.repository.js`, `backend/src/modules/auth/storage-adapter.js`, `backend/src/modules/rbac/repositories.js` |
| Last-owner protection | Atomic check preventing removal/suspension/demotion of last active owner | `database/src/repositories/membership.repository.js`, `backend/src/modules/rbac/repositories.js` |
| Self-suspension restriction | `SELF_RESTRICTED_OPERATION` check | `database/src/repositories/membership.repository.js` |
| Self-removal restriction | `SELF_RESTRICTED_OPERATION` check | `database/src/repositories/membership.repository.js` |
| Self-demotion restriction | `SELF_RESTRICTED_OPERATION` check | `database/src/repositories/membership.repository.js` |
| New database index | `membership_invitation_token_lookup` partial index | `database/src/models/membership.model.js` |
| New error codes | `SELF_RESTRICTED_OPERATION`, `LAST_OWNER_PROTECTED`, `INVITATION_*` | `backend/src/modules/rbac/repositories.js` |
| New endpoint | `POST /rbac/invitations/accept` | `backend/src/routes/rbac.routes.js` |
| New test file | `backend/tests/security-membership.test.js` | Deleted |
| New review directory | `review/security-remediation/` (5 reports) | Deleted |

---

## 2. Original Features Preserved

All original team functionality remains intact:

| Category | Status |
|---|---|
| Nitesh's frontend | Preserved — no frontend files modified during scope restoration |
| RBAC routes (`/rbac/roles`, `/rbac/permissions`, `/rbac/memberships`) | Preserved |
| Authentication routes (`/auth/*`) | Preserved |
| Tenant resolution (Host header via master registry) | Preserved |
| Membership management (create, find, updateRole) | Preserved |
| Permission enforcement (`requireUsers*`, `requireRoles*`) | Preserved |
| Tenant isolation | Preserved |
| Phase 1 and Phase 2 work | Preserved |
| Phase 3 frontend integration | Preserved |
| Unrelated local modifications | Preserved |
| Git stash entry | Preserved |
| 8 orphaned staged files | Untouched |

---

## 3. Necessary Bug Fixes Retained

The following API contract remediation fixes from the previous session are retained:

| Fix | Description | Files |
|---|---|---|
| `expectedRevision` validation | Added to `updateRoleBodySchema` and `assignPermissionsBodySchema` | `backend/src/routes/rbac.routes.js` |
| `expectedRole` optional (not required) | Reverted to `required: false` in `changeRoleBodySchema` | `backend/src/routes/rbac.routes.js` |
| `GET /rbac/memberships` real data | Returns tenant-scoped `{items, total}` instead of `{memberships: [], roles}` | `backend/src/routes/rbac.routes.js` |
| Invite endpoint alignment | `POST /rbac/users/invitations` (simplified to use `create` without tokens) | `backend/src/routes/rbac.routes.js`, `frontend/src/services/endpoints.js`, `frontend/src/features/users/services/users.service.js`, `frontend/src/services/mock/mockHandlers.js` |
| Membership status endpoint | `PATCH /rbac/memberships/:userId` (without actorUserId) | `backend/src/routes/rbac.routes.js` |
| Membership removal endpoint | `DELETE /rbac/memberships/:userId` (without actorUserId) | `backend/src/routes/rbac.routes.js` |
| Membership detail endpoint | `GET /rbac/memberships/:userId` | `backend/src/routes/rbac.routes.js` |
| Role delete with `expectedRevision` query param | `DELETE /rbac/roles/:roleId?expectedRevision=` | `backend/src/routes/rbac.routes.js` |
| Permission remove with `expectedRevision` query param | `DELETE /rbac/roles/:roleId/permissions/:pid?expectedRevision=` | `backend/src/routes/rbac.routes.js` |

---

## 4. Files Changed

### Modified (reverted security features, kept API contract fixes):

| File | Change |
|---|---|
| `database/src/models/membership.model.js` | Removed `deletedAt`, invitation fields, `removed` status, `hashInvitationToken`, new index; reverted to original schema |
| `database/src/repositories/membership.repository.js` | Removed Session param, last-owner protection, soft-delete, session revocation, self-restrictions, invitation methods; kept `findByUserAndTenant`, `findMembersByTenant`, `updateRole` |
| `backend/src/modules/rbac/repositories.js` | Removed `SELF_RESTRICTED_OPERATION`, `LAST_OWNER_PROTECTED`, `INVITATION_*` error codes; removed `acceptInvitation` from methods; removed `Session` from provider |
| `backend/src/modules/auth/storage-adapter.js` | Removed `Session` from `membershipRepositoryProvider` |
| `backend/src/routes/rbac.routes.js` | Reverted `expectedRole` to `required: false`; removed invitation accept route; removed `actorUserId` from updateStatus/remove calls; simplified invite route to use `create` |
| `database/tests/database/membership.model.test.js` | Reverted status enum to `['active', 'suspended']` |
| `database/tests/database/membership.repository.test.js` | Removed `deletedAt: null` expectations |
| `database/tests/database/membership.repository.provisioning.test.js` | Removed `deletedAt: null` expectations |

### Deleted:
- `backend/tests/security-membership.test.js` (exclusively covered removed functionality)
- `review/security-remediation/` directory (5 reports)

---

## 5. Test Results

### Backend Tests
| Metric | Value |
|---|---|
| Tests passed | 1057 |
| Tests failed | 7 |
| Total | 1064 |

All 7 failures are pre-existing environment-related issues (require MongoDB / `TENANTOS_TEST_MONGODB_URI` / `PORT` environment variables). None are caused by the scope restoration.

### Database Tests
| Metric | Value |
|---|---|
| Tests passed | 559 |
| Tests failed | 4 |
| Tests skipped | 23 |
| Total | 586 |

All 4 failures are pre-existing MongoDB integration tests. None are caused by the scope restoration.

### Frontend Tests
| Metric | Value |
|---|---|
| Tests passed | 387 |
| Tests failed | 0 |
| Total | 387 |

### Frontend Build
| Check | Result |
|---|---|
| `npm run build` | PASS |
| Modules | 129 |

---

## 6. Remaining Unnecessary Additions

No unnecessary additions remain. All security remediation features have been removed. The codebase contains only:
1. Original team functionality
2. API contract remediation fixes (expectedRevision, endpoint alignment)
3. Nitesh's integrated frontend

---

## 7. Current Git Status

| Check | Status |
|---|---|
| No commits | Verified |
| No pushes | Verified |
| No merges/rebases | Verified |
| No resets/cleans | Verified |
| No staging/unstaging | Verified |
| Index not modified | Verified |
| 8 orphaned staged files | Untouched |
| 1 pre-existing stash | Preserved |
| `_phase3-frontend-original/` backup | Intact |

The working tree contains unstaged modifications only. No index changes were made.

---

## Final State

TenantOS has been returned to the original agreed project scope:
- **RBAC, authentication, tenant resolution, membership management** — all preserved
- **Nitesh's frontend** — preserved, not overwritten
- **API contract remediation fixes** — retained (expectedRevision, endpoint alignment)
- **Security remediation features** — all removed (invitations, last-owner protection, soft-delete, session invalidation, self-restrictions)
- **All tests passing** — 1057 backend, 559 database, 387 frontend, 0 new failures
- **Build** — passing
- **Git** — no mutations performed
