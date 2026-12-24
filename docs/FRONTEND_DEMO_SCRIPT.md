## Current frontend verification · Nitesh

Use the local mock build only. Start at the launcher and compare Acme and Globex. Sign in with the displayed demo identity. Open dashboard data with Enter, compare the chart and rows, then use the command palette to find members. Filter to no results, clear one chip and cancel a suspension with Escape. Open Roles, start a custom role, toggle the Users group and expand Review unsaved access changes. Undo the group to clear the preview. In Settings, preview a long bilingual name and reset it. Check Billing and switch themes. Sign out before opening the other workspace. For a delayed page or missing JS chunk, use the offline gallery’s Loading members and Page recovery cards. No backend writes are needed.

## Earlier project records

# TenantOS — Frontend Demo Script (Trainer Review)

Use only synthetic accounts and passwords. This walkthrough exercises the
local demo. The 21 December handoff confirms login and current-user routes.
Their live adapters require explicit configuration. The integrated runtime
has not been verified. Permissions, membership, settings, analytics and
billing remain demo features. Only GET /tenant establishes workspace identity.

## 1. Before you start

```bash
cd frontend
npm ci              # for a fresh installation
npm run dev          # http://localhost:3000
```

No hosts file is needed for the local demo. Open the dev URLs directly:

```
http://localhost:3000/
http://acme.localhost:3000/
http://globex.localhost:3000/
http://localhost:3000/?tenant=acme
http://localhost:3000/?tenant=globex
```

Production-style hosts such as `acme.tenantos.local` still work when hosts
entries or wildcard DNS exist. A `?tenant=` value never overrides a real tenant
hostname and is off in production builds.

For the demo, use these development settings in the current shell:

```
VITE_USE_MOCKS=true
VITE_API_BASE_URL=/api/v1
VITE_APP_BASE_DOMAIN=tenantos.local
```

The production/live default in `frontend/.env.example` is:

```
VITE_USE_MOCKS=false
VITE_API_BASE_URL=http://{tenant}.tenantos.local:5000/api/v1
VITE_APP_BASE_DOMAIN=tenantos.local
```

In development, `?tenant=<slug>` works on localhost only as a routing hint.
The workspace still verifies identity before any workspace route renders.

## 2. Multi-tenant subdomain routing (3 min)

1. Start at the localhost launcher and choose Acme.
2. Sign in as `admin@acme.tenantos.local` with a synthetic demo password.
   Switch accounts using **View as**. The seeded accounts use their saved
   membership roles. A new email starts as Viewer.
3. Open `http://unknown.localhost:3000/` to show the missing workspace screen.
4. Visit the Globex host. Its session and palette are independent.

## 3. Dynamic theming and live branding (4 min)

1. In Acme, open **Branding** and edit the name and colors. Check the live
   preview while the sidebar retains its saved appearance.
2. Choose **Reset draft** to discard changes. Edit again and save.
3. Reload to see the locally saved values. Compare Globex's teal palette.
4. Toggle a feature and verify its state after reload. Leave custom roles
   enabled for the role walkthrough.
5. Validation to show: clear the workspace name, or type `red` as a colour.
   Field errors appear and no request is sent. The rules match
   `branding.validator.js` (required `displayName`, 6-digit hex, `https://`
   logo URL).

## 4. Cross-tenant isolation (3 min)

1. Sign in to Acme and reload. The demo resolves the saved email against
   Acme's mock accounts after tenant verification.
2. Open Globex in the same browser. Check that Acme's identity is absent.
   Sign in to Globex, sign out there, then reload Acme.
3. Show that Acme remains signed in. The demo stores an email reference under
   `tenantos.demo.account.<slug>` for each workspace.

This demonstrates frontend session separation. Server enforcement still needs
a live cross-tenant rejection test.

## 5. RBAC (4 min)

1. Sign in as `admin@acme.tenantos.local`. Show **Users**, **Roles**,
   **Branding**, **Billing** in the sidebar.
2. Go to **Roles**. Open **Viewer**: only `users.read` and `roles.read`.
   Open **Manager**: no `billing.read`, no `roles.manage`. **Billing Manager**
   is a custom role with `billing.read`.
3. Create a role: name `Auditor`, tick `users.read` and `roles.read`. Save.
   It appears with 0 members.
4. Sign out. Sign in as `manager@acme.tenantos.local`. Billing is gone from the
   sidebar. Open `/billing` directly: the page shows "You do not have access
   to this page" and requests no data.
5. Sign in as `viewer@acme.tenantos.local`. Users and Roles are read-only;
   the invite button and Branding are gone.
6. Back in Settings as admin, toggle **API webhooks** and **Audit logs**. Each
   switch saves on change and shows a pending state.

Permission keys in use: `users.read`, `users.invite`, `users.update`,
`users.remove`, `roles.read`, `roles.assign`, `roles.manage`,
`branding.update`, `billing.read`.

As admin, open **Users**. Record a demo invitation using a synthetic
address. No email is sent. Filter by Invited, then clear the filter.
Suspend and reactivate a different active demo member. A removal applies
only to that workspace membership. Use **View as** to select Viewer and
open `/billing` directly to demonstrate access denial.

## 6. Billing and usage (3 min)

1. As admin, open **Billing**.
2. Show the subscription card: plan, price, seats, renewal date, card ending.
3. Show the metered usage card: period dates, last sync time, quota meter,
   per-day bars and top routes. Usage shows 57% of 250,000 requests.
4. Point at the **Synced** badge and the sidebar **Mocked endpoints** badge.
   The badge lists exactly which calls came from a mock.

On the dashboard focus the API chart and press the arrow keys to inspect
daily totals. All prices, usage and payment details are synthetic.

## 7. Closing slide (1 min)

- Check the endpoint source badge. In demo mode the workspace identity is
  local too. The application does not send invitations or collect payments.
- Confirm HTTP payloads, authorization, session transport and membership
  persistence with the service owners before scheduling a live demonstration.

## 8. If something goes wrong

| Symptom | Cause | Fix |
|---|---|---|
| Launcher shows on a subdomain | hosts entry missing | add it, flush DNS |
| Blank page on `acme.tenantos.local` | Vite `allowedHosts` | keep `.tenantos.local` in `vite.config.js` |
| Every page shows "Mocked endpoint" | explicit demo mode enabled | expected; check the badge tooltip |
| Login says the address is not a workspace | no `?tenant=` and no subdomain | open a subdomain or add `?tenant=acme` |
| Live mode 400 `TENANT_NOT_RESOLVED` | mock mode off on a bare host | use a tenant host |

## 9. Phase 8B authentication walkthrough

Keep the regular demo offline. In frontend run `node scripts/check-auth-contract.mjs` for intercepted login, denial, rate limiting, expiry and workspace errors. Then run `node scripts/check-cookie-session.mjs` with local port 3197 available. This launches Vite and Chromium against a temporary HTTP server with synthetic accounts. Neither check requires shared credentials.

1. Follow the [opt-in setup](FRONTEND_INTEGRATION.md#16-phase-8a) only in an approved environment. Use distinct tenant hostnames. The query override is for demos.
2. Sign in to Acme and choose **Verify profile**. The account page shows the public role without granting additional permissions.
3. Reload. The workspace waits for tenant verification, cookie rotation and profile confirmation. Open Globex separately and verify that Acme access does not transfer.
4. Sign out and reload. Explain the difference between confirmed server sign-out and local-only feedback. A failed request may leave a server session active in another tab. Do not display network credentials.
5. For the automated demonstration, the HTTP fixture also overlaps expiry with profile verification, simulates a failed logout and checks successful cookie clearance in a fresh tab.

These are frontend fixture results. Shared backend compatibility is pending. Registration stays disabled.
