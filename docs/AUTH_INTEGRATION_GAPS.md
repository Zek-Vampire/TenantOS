# Week 2 external acceptance gates

[Run ledger](AUTH_DAY_1_TEST_PLAN.md) · [Revisions](WEEK_2_IMPLEMENTATION_FREEZE.md)

| Owner and file | Decision outside the service boundary | Acceptance |
|---|---|---|
| Godson and Rojin, backend/tests/tenant-connection-manager.test.js and database/src/database/tenant-connection-manager.js | Godson expects the identical rejected promise after failed shutdown. Rojin clears it to permit retry. The test triggers another rejected close. Member 2 caches its own cleanup only. | Agree retry semantics and run both suites. Prove successful closes never repeat and failed handles follow the agreed rule without unhandled rejection. |
| Godson, backend/src/middleware/error.middleware.js and tests/service-error.test.js | Test mode returns raw unknown 500 text. Production masks it. Express owns error rendering. | Mask outside development and verify no driver text or stack in test and production. |
| Godson, backend/tests/error-propagation.test.js | Three development checks assume development mode even under NODE_ENV=test. | Isolate their environment and pass both modes without exposing stacks in test. |
| Godson, backend/package.json and src/server.js | His default adapter exposes a narrower container. Deployment script selection belongs to Express. | Choose one launch path, preserve full runtime services and pass the startup and live suites from that script. |
| Rojin, database/src/models/tenant.model.js and provisioning | Raw uniqueness passed. Trimming aliases and existing data migration need write-side controls. | Run [canonical assignment tests](AUTH_DATABASE_CONTRACT.md#assignment-and-migration-gate), including updates and remaps. Agree legacy session audit, retention and role format. |
| Godson and team, backend/src/routes/auth.routes.js | Cookie, CSRF, expiry and logout transport need approval. | Follow [handoff](AUTH_EXPRESS_INTEGRATION.md), test real browser rotation, cross-origin rejection, writer loss, revocation and stale cookie cleanup. |
| Rojin and team, database/src/database/registration.js | Separate clients and disabled withRegistration require a provisioning decision. Approve eligibility, name, linking and duplicate disclosure. | Pass the chosen [registration gate](MEMBER_2_HANDOFF.md) with failure injection and no usable orphan. |
| Team and Godson, modules/auth/roles.js and authorization.middleware.js | Provisional roles cannot establish policy. | Approve role-only or a versioned mapping. Test live role removal, foreign membership and forged client grants. |
| Nitesh, AuthContext.jsx and auth.service.js | Browser state and transport belong to the frontend. | Normalize flat me, snapshot Bearer before logout, coalesce one eligible 401 retry, preserve 403 and reject stale completions after tenant changes. Verify against live HTTP. |
