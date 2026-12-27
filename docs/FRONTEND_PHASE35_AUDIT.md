# TenantOS Frontend Phase 3.5 Audit

## Scope and baseline

- Branch: `Nitesh`.
- Baseline working tree included uncommitted Phase 3 work. All accumulated work was preserved.
- Baseline tests: 28 files, 317 tests passing.
- Baseline production bundle: 480,009 bytes total; entry JS 301,913 bytes / 94,455 gzip; CSS 125,404 bytes / 21,987 gzip; 108 modules.
- No staging, commit, push, reset, stash, merge or branch switch was done.

## Source files independently reviewed

- `frontend/src/components/QuickJump.jsx`
- `frontend/src/components/Topbar.jsx`
- `frontend/src/contexts/AuthContext.jsx`
- `frontend/src/contexts/TenantContext.jsx`
- `frontend/src/components/ProtectedRoute.jsx`
- `frontend/src/hooks/usePermission.js`
- `frontend/src/hooks/useApiResource.js`
- `frontend/src/features/dashboard/pages/DashboardPage.jsx`
- `frontend/src/features/users/orderMembers.js`
- `frontend/src/features/users/pages/UsersPage.jsx`
- `frontend/src/features/workspaces/pages/WorkspaceLauncherPage.jsx`
- `frontend/src/services/apiClient.js` (refresh coordination area)
- `frontend/src/services/tokenStore.js`
- `frontend/src/utils/authorization.js`
- `frontend/src/utils/hostname.js`
- `frontend/src/styles/premium.css` (Phase 3 section)
- `frontend/tests/phase3Admin.test.js`
- Existing auth, policy, isolation and lifecycle tests were inspected.

Unexpected Phase 3 plan deviations found:

- Phase 3 plan table contains stale extra notes after "COMPLETE - VERIFIED" rows. No functional impact; documentation only.
- Phase 3 CSS used variables that do not exist in the theme (`--text-muted`, `--border`, `--surface-muted`). This is a confirmed defect.
- Phase 3 report claimed cross-tab logout coverage in plan text, but no Phase 3 automated test covered logout propagation or stale logout messages. Confirmed coverage gap.

## Findings

### HIGH

**H1 - Launcher navigation trusted stored and environment workspace slugs**

- File: `frontend/src/features/workspaces/pages/WorkspaceLauncherPage.jsx`
- Status: FIXED - VERIFIED in unit-level component test and browser launcher check.
- Root cause: `readList`, `DEMO_WORKSPACES` and `openWorkspace` accepted arbitrary strings. Saved "recent" and "favorite" values could contain `../`, slashes or other untrusted text. `buildTenantUrl` then built a URL from that text.
- Reproduction: Put a value like `../evil.example` or `bad/slug` in local storage under `tenantos.workspaceRecent` or `tenantos.workspaceFavorites`, then load the launcher. Before the fix, the entry was rendered and could be passed to `window.location.assign`.
- User impact: Unexpected navigation away from the intended workspace.
- Security impact: Possible open redirect or navigation to an unintended origin from poisoned browser storage.
- Proposed fix: Accept only valid, non-reserved slugs in demo lists, stored lists and `openWorkspace`; normalize and de-duplicate stored entries.
- Verification: New test `drops invalid stored launcher entries and keeps only safe slugs`; `check-workflows.mjs` launcher and invalid-workspace checks pass; refreshed launcher screenshots show valid entries only.

### MEDIUM

**M1 - Member detail dialog and Phase 3 controls used missing CSS tokens**

- Files: `frontend/src/styles/premium.css`, `frontend/src/features/users/pages/UsersPage.jsx`
- Status: FIXED - VERIFIED in light-theme screenshot and CSS inspection. Dark-theme dialog was not separately captured.
- Root cause: Phase 3 styles referenced `--text-muted`, `--border` and `--surface-muted`, which are not defined by `variables.css`. `.member-detail` also lacked themed background, border, text colour, shadow and backdrop styling.
- Reproduction: Open the member detail dialog or inspect the bulk toolbar/pagination. Undefined variables make declarations invalid, so borders, backgrounds and muted colours fall back unexpectedly. In dark mode the dialog could use browser-default colours.
- User impact: Missing visual hierarchy and possible low contrast or inconsistent dialog surface in dark theme.
- Security impact: None directly.
- Proposed fix: Use existing semantic tokens (`--color-muted`, `--color-border`, `--color-bg-subtle`, `--color-surface-raised`, `--color-text`, `--color-overlay`, `--shadow-lg`) and add explicit dialog backdrop styling.
- Verification: Refreshed gallery and focused `member-details.png` evidence inspected in light theme.

**M2 - Member selection could become stale after pagination, sorting or data refresh**

- File: `frontend/src/features/users/pages/UsersPage.jsx`
- Status: FIXED - VERIFIED by source review and full regression suite; no dedicated component test for stale selection.
- Root cause: Selection was cleared for filters and identity, but not for page, page size, sort or refreshed data. The toolbar showed `selectedIds.size`, while bulk execution used only the current page's visible rows.
- Reproduction: Select a member, move to another page or refresh data, then compare the toolbar count with the targets used by bulk actions.
- User impact: Misleading selected count and confusing bulk action scope.
- Security impact: A user could believe more members were targeted than were actually sent.
- Proposed fix: Clear selection on pagination/sort changes and prune IDs missing from refreshed data or belonging to the current user.
- Verification: Source review, full test suite and browser workflow checks pass.

**M3 - Bulk actions did not revalidate permission or target status before each mutation**

- File: `frontend/src/features/users/pages/UsersPage.jsx`
- Status: FIXED - VERIFIED by source review and all-success browser workflow. Partial failure and mid-flight permission loss were not browser-tested.
- Root cause: The loop checked tenant slug and actor email, but not current update permission or whether each target still existed with the expected status.
- Reproduction: Start a bulk action, then change permission/account context or target status before the next operation. Before the fix, the stale eligible list could still send the next mutation.
- User impact: Stale targets could be processed after context changed.
- Security impact: A removed permission or changed target could still receive a demo mutation; live mutations remain blocked.
- Proposed fix: Track the latest permission and user list in refs; before each mutation, verify permission, actor, tenant, target identity and expected status. Mark remaining operations as not sent when revalidation fails.
- Verification: Source review, `check-workflows.mjs` demo workflow and bulk result evidence. Live mutation remains gated.

**M4 - Delayed cross-tab logout message could clear a newer session**

- Files: `frontend/src/contexts/AuthContext.jsx`, `frontend/src/services/tokenStore.js`
- Status: FIXED - VERIFIED by unit-level React/AuthProvider simulation with a synthetic `BroadcastChannel`; no real multi-tab browser test.
- Root cause: Receiver validation used only tenant and in-memory generation. A new tab or reload restarts local generation numbering, so an old logout message with a higher number could clear a session started after the message was sent.
- Reproduction: Sign in, receive an older logout message after a new session starts (or after reload), and compare timestamps. Before the fix the message could clear the new session.
- User impact: A delayed logout could unexpectedly sign out a newer session.
- Security impact: Denial of session availability, not credential disclosure.
- Proposed fix: Record local session start time on login, demo session start and rotation. Require valid `tabId` and `at` fields, and ignore logout messages older than the current session start time.
- Verification: New tests verify stale/invalid messages are ignored and a current peer logout still clears the session; token lifecycle test checks rotation keeps start time and new sessions reset it.

### LOW

**L1 - Command search did not ignore accents**

- File: `frontend/src/components/QuickJump.jsx`
- Status: FIXED - VERIFIED by new component test.
- Root cause: Lowercasing alone does not match `elodie` to `Élodie`.
- Reproduction: Search for `elodie`; the accented command did not score a match before the fix.
- User impact: Accented commands were harder to find.
- Security impact: None.
- Proposed fix: Normalize text with Unicode NFD, remove combining marks and then lowercase.
- Verification: New test `matches accented command labels without typing the accent`.

**L2 - Invalid activity timestamps could show an "Invalid Date" group**

- File: `frontend/src/features/dashboard/pages/DashboardPage.jsx`
- Status: FIXED - VERIFIED by source review; existing date formatter tests still pass.
- Root cause: `new Date(item.at).toLocaleDateString(...)` was called without checking validity.
- Reproduction: Feed an activity item with `at: "not-a-date"`. Before the fix, grouping used an invalid date label.
- User impact: Confusing activity grouping text.
- Security impact: None.
- Proposed fix: Parse first and group invalid or missing timestamps under `Unknown date`.
- Verification: Source review and full test suite.

## Suspected or unverified items

- Cross-tab refresh behavior with real multi-tab Playwright pages was not tested. Existing automated coverage uses unit-level client and React simulations.
- Real partial bulk failures, mid-flight permission loss and browser Back/Forward during a pending bulk operation were not browser-automated.
- Screen-reader speech and physical-device tests were not available.
- Large synthetic member datasets (100, 1,000, 5,000 rows) were not benchmarked in this pass.
- Live backend mutation, RBAC and tenant enforcement remain outside frontend verification.
