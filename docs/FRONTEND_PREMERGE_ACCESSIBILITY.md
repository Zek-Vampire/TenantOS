# TenantOS Pre-Merge Accessibility & Screen-Reader Evidence

Date: 2026-12-28
Gates covered: **U19**, **F07**, **F17** — all remain **BLOCKED** pending genuine assistive-technology speech capture.

## 1. Automated Evidence Available (Already Verified — NOT Screen-Reader Speech)

From committed baseline `f8d0a64` (`docs/FRONTEND_THEME_REFINEMENT_AUDIT.md`) and current pass:
- Contrast audit (`contrast-audit.json`, Chromium): **172 token pairs**, **20 page scans** (2,568 text nodes), **16 overlay scans** (3,276 text nodes), **0 failures**. Text minimums: Acme light `4.75`, Globex light `4.66`, Acme dark `5.17`, Globex dark `5.47`; control borders `3.36` light / `3.19` dark.
- Palette audit (`check-palette.mjs`): minimum `7.0047` (8 entries).
- Theme switching (`transitions.json`): instant colour snap (0 mid-transition contrast failures), reduced-motion duration `0s`.
- Forced colors (browser emulation): light and dark pass (`aria-current="page"`, 2px solid focus outline, 0 horizontal overflow).
- Responsive reflow (`check-reflow.mjs`): 70 layouts passed across viewports.
- Unit regression suite: 36 files / 387 tests passed (includes dialog focus, keyboard navigation, accessible names, live-region roles, reduced motion, Day 2 role editor validation & error announcements).

## 2. Host Screen-Reader Availability

Checked on this Windows machine:
- `C:\Program Files (x86)\NVDA\nvda.exe` — **not found**
- `C:\Program Files\NVDA\nvda.exe` — **not found**
- macOS VoiceOver — **unavailable** (Windows host)

**No NVDA or VoiceOver output was recorded or fabricated.**

## 3. Required Manual Screen-Reader Runbook (for Nitesh)

Run with **NVDA (Windows)** in Chrome/Firefox (and optionally **VoiceOver on macOS Safari**) against the local demo build (`npm run ui:screenshots` or `VITE_USE_MOCKS=true VITE_ENABLE_DEMO_TOOLS=true npm run preview`) on `http://acme.localhost:4173` in **both light and dark themes**.

Record NVDA/VoiceOver version, OS version, browser version, and the **verbatim spoken output** for each workflow:

1. **Sign-in error announcement**
   - Visit `/login`. Submit an empty or invalid password form.
   - Verify focus/announcement reads the alert/error message without clearing the email field.
2. **Form validation announcement**
   - Open Users → Invite User (or Roles → New role / Brand Studio). Submit invalid input (e.g. malformed role key `Invalid Key` or blank name).
   - Verify each invalid field announces its label, invalid state, and linked error text (`aria-describedby` / `aria-invalid`).
3. **Confirmation dialog announcement**
   - Trigger a destructive confirmation (`ConfirmDialog`, e.g. Remove member or Delete custom role).
   - Verify dialog role, title, warning description, and initial focus on **Cancel** are announced.
4. **Dialog cancellation**
   - Press `Escape` (and separately click Cancel).
   - Verify the dialog closes cleanly with no destructive mutation.
5. **Focus restoration**
   - Immediately after closing the dialog (cancel or Escape), verify focus returns to the invoking trigger button and the screen reader announces it.
6. **Status update announcement**
   - Save an allowed change (e.g. mark a notification read, update a role draft, or switch theme) and verify the toast/live region announces the outcome without stealing focus.
7. **Navigation and selected-route identification**
   - Tab through the sidebar (`#app-sidebar`), mobile drawer, topbar, command centre (`Ctrl+K`), and preferences.
   - Verify landmarks (`nav`, `main`, `header`), accessible names, and `aria-current="page"` on the active route.

After recording verbatim speech observations and versions in a dated evidence note, update `U19`, `F07`, `F17` (and revisit `F26` once `U35` also closes) in `docs/TenantOS-Kit/progress.json`, rerun `node frontend/reference-lab/audit-records.mjs`, and rerun `node docs/TenantOS-Kit/queue.mjs . --strict`.

## 4. Known Accessibility Limits

- Automated scans and accessibility trees do **not** guarantee screen-reader speech quality.
- `prefers-contrast: more` has no dedicated CSS override rules (user-agent/OS defaults apply).
- Native Windows High Contrast Mode and physical touch devices have not been verified in this pass.
- Contrast scans were executed in Chromium only; Firefox/WebKit checks covered functional theme behavior.
