# Combined Week 3 + Week 4 Sprint — Day 7 Team Handoff

Date: 2027-01-01  
From: **M3 — Nitesh** (`Nitesh` @ `2a74f43f969ecd045d5fc5525cdd375b36ecba6f`)

## 1. Reviewed Branch Snapshots (Read-Only)
- **M1 — Godson:** `c180d9b98a8493529030f27569f5e044c731c463`
- **M2 — Siddharth:** `e04f935346733b242b7e333ae3109d9034f04a03`
- **M4 — Rojin:** `141c27799d04aecf97ace015e12fec4dc063a2d4`

## 2. Action Items by Owner
### M1 — Godson
1. **Webhook handler (`billing.routes.js`):** Call and await `stripeService.processWebhookEvent(event)` before returning `200 { received: true }` so M2's `backend/integration/billing-http.js` passes.
2. **Missing billing read routes:** Mount `GET /api/v1/billing/subscription` and `GET /api/v1/billing/usage`.
3. **Contract reconciliation:** Use shared `billing.validators.js` schemas (fixing inline `/subscribe` missing `EMAIL_PATTERN`), build `{ principal }` solely from verified `req.auth`, switch `/subscribe`, `/cancel`, `/portal` to empty-body `{}` returning direct M2 projections (`no-cache` on `/portal`), drop unapproved query params on `/invoices` while preserving `hasMore`, and remove client-supplied fields on server-only `POST /usage`.
4. **RBAC route reconciliation:** Align `PATCH /api/v1/tenant/memberships/:userId` (`role` vs `roleKey`, `expectedRevision` string vs number), align `permissionIds` exposure with `GET /permissions`, confirm permission-removal route decision, and expose authoritative current-user granular permissions.
5. **Container wiring:** Compose M4 billing registry/store/master webhook repository and M2 runtime service cleanly; re-verify `auth-live.js` fixes.

### M2 — Siddharth
1. **Update `backend/integration/billing-frontend.js`:** Day 6 `cleanSubscription` and `cleanUsage` preserve **100%** of M2 fields (verified directly in Node); strict `assert.deepEqual` fails only because `cleanSubscription` adds nullable presentation fields (`seats: null`, `canceledAt: null`, uppercases `currency`) and `cleanUsage` attaches `dataQuality`. Assert projected fields or strip UI metadata instead of raw `deepEqual`.
2. **Confirm currency minor-unit contract:** Explicitly list supported currencies and confirm whether provider minor-unit scales ever diverge from CLDR / `Intl.NumberFormat` `maximumFractionDigits` (including unknown ISO codes).
3. **Combined recovery testing:** Run real MongoDB webhook claim/lease/takeover/recovery tests with M4 `141c277` and updated M1 routes.

### M4 — Rojin
1. Confirm combined real MongoDB execution of `billing-store.js`, `master-billing-persistence-provider.js`, and `usage_pending_order` index (`141c277`) against M2 `e04f935` webhook claims/leases/fencing.
2. Confirm any remaining local invoice/payment-history repository scope vs direct Stripe invoice reads.

### M3 — Nitesh (Complete Independently)
- Complete frontend ready at `2a74f43` (`42/42` test files, `453/453` tests, `668,393 B` prod bundle, `114` gallery PNGs, 3-engine Playwright suites all PASS including WebKit scroll motion `29/29 visible`).
- `LIVE_BILLING_ENABLED` remains `false`; live RBAC remains fail closed.
- Once M1/M2/M4 assemble on a live MongoDB replica set, M3's remaining follow-up is: (a) run `check-integrated-auth.mjs` & `check-phase6-multitab.mjs`, (b) run live RBAC & billing acceptance tests against the assembled deployment, and (c) capture genuine NVDA/VoiceOver manual speech evidence for `U19`, `F07`, `F17`.
