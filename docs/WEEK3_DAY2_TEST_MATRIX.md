# M3 Day 2 · Verification matrix

## Automated checks

| Evidence | Coverage | Result |
|---|---|---|
| npm test before edits | Existing Phase 5, Phase 6 and Day 1 suite | 371 passed in 34 files |
| npm test after edits | All previous cases and 13 new cases in tests/day2Roles.test.jsx | 384 passed in 35 files, no failures or skips |
| day1Rbac.test.js | Imports the shared reference, tests exact demo differences, read/write separation, live denial and nine gated operations | Passed |
| day2Roles.test.jsx | Seven canonical groups, protected defaults, literal keys, normalized reserved names, granular actions, disabled controls, indeterminate groups, creation, no duplicate submissions | Passed |
| Local mutation tests | Immutable key, retired keys, invalid revisions, stale no-op, additive batches, foreign or duplicate IDs, explicit removal, protected writes, suspended references, assignment conflicts and partial failure | Passed |
| Editor error tests | INVALID_RBAC_INPUT, PERMISSION_DENIED, ROLE_PROTECTED, ROLE_NOT_FOUND, ROLE_IN_USE, ROLE_REVISION_CONFLICT, DUPLICATE_RECORD and DATABASE_OPERATION_FAILED | Safe messages, draft preservation and explicit review passed |
| scripts/check-workflows.mjs | Acme and Globex. Create empty role, toggle and undo Users grants, confirm four additions, search key, two-tab conflict and review, Escape focus return, in-use deletion denial, protected role inspection | Passed in Chromium |
| reference-lab/check-reflow.mjs | 70 enlarged text, landscape, narrow and wide layouts | Passed |
| reference-lab/audit-app.mjs | Two tenants, five routes, four widths, filters and drafts | Passed |
| reference-lab/check-palette.mjs | Extreme custom colors, both themes, settings and custom role toggles | Passed, minimum sampled contrast 7.00 |
| reference-lab/check-engines.mjs | Chromium, Firefox, WebKit × Acme and Globex × two themes × five routes × eight widths | 480 layout samples passed. Includes keyboard focus, mixed scripts, offline recovery and logout |

## Confirmed regression fixes

1. The initial active-membership restriction broke the existing invited-user fixture in memberships.test.js. Kept the legacy demo roleId-only invitation edit and preserved strict status checks on the expectedRole flow. The original test passes unchanged.
2. A two-tab exercise showed the role list advancing to revision 3 while the editor retained the temporary revision 2 snapshot. The editor now uses the conflict snapshot only while it is newer than the refreshed record. Retested on both hosts. The UI test also supplies a subsequent revision and checks the new heading and draft.
3. The role creation screenshot scrolled after filling the permanent key on phones. The generator now resets scroll before the full-page capture.

## Reproduction

From frontend run npm test and npm run build, then npm run ui:screenshots. Before restoring production, run node scripts/check-workflows.mjs, node scripts/check-gallery.mjs, node reference-lab/check-reflow.mjs, node reference-lab/audit-app.mjs, node reference-lab/check-palette.mjs and node reference-lab/check-engines.mjs. Finish with npm run build, node reference-lab/audit-bundle.mjs, node scripts/check-auth-contract.mjs, node scripts/check-live-boundary.mjs and node scripts/check-cookie-session.mjs.

**NOT TESTED** — live RBAC, MongoDB transactions, simultaneous cross-process commit guarantees, production infrastructure, physical devices or speech output. The new conflict test uses two pages sharing local demo storage. The prior Phase 6 live assembly is historical evidence only.

## Production and gallery results

- npm run build passed. The normal production entry is index-BSnhbbOz.js. The two existing CSS warning types are unchanged, with the generated location shifting from 8605 to 8619. In styles/premium.css the .brand-preview__signin-card rule closes before its background declaration near line 3887. No unrelated brand styles were changed.
- reference-lab/audit-bundle.mjs passed. See [asset inventory](TenantOS-Kit/evidence/application/production.json). Total 597,868 bytes, up 8,661 from 589,207. Entry JS 303,009 bytes (95,235 gzip), up 4,040 (1,624 gzip). CSS 146,965 bytes (25,327 gzip), up 512 (121 gzip).
- scripts/check-auth-contract.mjs, scripts/check-live-boundary.mjs and scripts/check-cookie-session.mjs passed. Local fixtures covered denial, retry, expiry, rotation, reload, logout and tenant isolation. Pending sign-in generated no protected or auth HTTP traffic.
- npm run ui:screenshots and scripts/check-gallery.mjs passed with 114 decoded images across 44 views. Inspected the role listing in both themes, empty creation and proposed grant changes at all three sizes. [Offline gallery](ui-screenshots/index.html) · [desktop list](ui-screenshots/desktop/roles.png) · [tablet dark](ui-screenshots/tablet/roles-dark.png) · [mobile form](ui-screenshots/mobile/role-editor.png) · [grant review](ui-screenshots/desktop/permissions.png).
- Browser output is in [app audit](TenantOS-Kit/evidence/application/run.json), [engines](TenantOS-Kit/evidence/application/engines.json), [reflow](TenantOS-Kit/evidence/application/reflow.json) and [palette](TenantOS-Kit/evidence/application/palette.json).
