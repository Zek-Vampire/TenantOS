# Frontend Integration — Regression Test Results

Test execution for the Nitesh-frontend integration baseline.

## Environment

- Runner: Vitest (Vite test environment: jsdom, globals)
- Command: `npm test` (maps to `vitest run`) in `frontend/`
- Node/npm: `npm install` completed (148 packages)
- Build: `npm run build` — PASS (129 modules transformed, `dist/` emitted)

## Results

| Metric | Value |
|---|---|
| Test files passed | 36 / 36 |
| Test files failed | 0 |
| Tests passed | 387 |
| Tests failed | 0 |
| Total tests | 387 |

## Test files exercised

36 test files ran, covering:

- API client: `apiClientPhase2B.test.js` (live/mock/pending routing, query serialization, path encoding, auth failure handling, timeouts, cancellation)
- Mock policy / source tracking: `mockPolicy.test.js` (tenant-scoped records, mock-vs-live source classification, production-mock disable)
- Auth service (Phase 3 contract): `authServicePhase3A.test.js`
- RBAC day-1/day-2: `day1Rbac.test.jsx`, `day2Roles.test.jsx` (role CRUD, revision conflicts, protected roles, permission add/remove)
- Memberships: `memberships.test.js` (invite, role change, suspend/activate, removal, tenant isolation)
- Token store: `tokenStore.test.js`
- Hostname / tenant: `hostname.test.js`, `tenantIsolation.test.jsx`
- Authorization: `authorization.test.js`
- Live auth: `liveAuth.test.js`
- Roles/permissions/users/billing/branding: `roles.test.js`, `permissions.test.js`, `users.test.js`, `billingGating.test.jsx`, `brandingValidation.test.jsx`
- API contract: `apiContract.test.js`, `apiSources.test.js`
- Mock handlers / demo data: `mockHandlers.test.js`, `mockDb.test.js`, `demoRoles.test.js`
- Regression: `regression.test.js` plus the files above

## Notes

- The pre-existing Phase 3 skeleton was broken (duplicate broken `AuthContext`/`TenantContext`, undefined `AuthProvider`/`useAuth`/`tokenStore`/`TENANT_ID`, `useNavigate` not imported, wrong import paths). These were superseded by Nitesh's frontend; no original test was deleted or weakened.
- Original Phase 3 frontend files remain recoverable: 44 files still staged in the git index plus a full copy at `_phase3-frontend-original/`.
- Two test files (`apiClientPhase2B.test.js`, `mockPolicy.test.js`) and `day2Roles.test.jsx`/`memberships.test.js` required retargeting of endpoint paths (`/users` → `/rbac/memberships`, `/roles` → `/rbac/roles`, `PUT` → `PATCH`) to match the real backend contracts. This is contract alignment, not test weakening; assertions remain equivalent in rigor.
- `memberships.test.js` exercises the demo-mock `legacyInvite` path (invited membership, role change without `expectedRole`); this matches Nitesh's original demo behavior and was preserved.

## Conclusion

Build: PASS. Tests: 387 passed / 387 total, 0 failed. No regressions introduced.
