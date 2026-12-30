# Combined Week 3 + Week 4 Sprint — Day 4 Billing & Usage DTO Contracts

Date: 2026-12-30  
Status: **Provisional frontend allowlist contracts; live execution gated (`LIVE_BILLING_ENABLED = false`).**

## 1. Subscription DTO (Normalized by `billingContract.js` & `metrics.js`)
| Field | Type | Rule |
|---|---|---|
| `id` | `string` (optional) | Trimmed non-empty string if supplied |
| `tier` | `string` (optional) | Trimmed non-empty string if supplied |
| `planName` | `string` (required) | Non-empty string; invalid/missing returns `null` (never coerced) |
| `status` | `string` | Normalized to `active`, `trialing`, `past_due`, `canceled`, `unavailable`, or `unknown` (`cancelled` maps to `canceled`) |
| `priceCents` | `integer \| null` | Non-negative safe integer; missing/invalid stays `null` (never `0`) |
| `currency` | `string \| null` | 3-letter uppercase ISO code only |
| `interval` | `string \| null` | `month`, `year`, `week`, or `day` |
| `seats` | `integer \| null` | Non-negative safe integer or `null` |
| `renewsOn` / `periodEnd` / `canceledAt` | `ISO string \| null` | Valid parseable date string only; never inferred |
| `paymentMethod` | `{ brand, last4 } \| null` | Strictly allowlisted; strips any extra keys (card number, CVC, raw Stripe objects) |

## 2. Usage DTO (`cleanUsage` in `metrics.js`)
- `cleanUsage` validates `usedRequests` and `includedRequests` using `Number.isSafeInteger(value) && value >= 0`:
  - **Zero quota (`0`):** preserved as `0` by `cleanUsage`; `percent(used, 0)` (`src/utils/format.js:42`) requires `limit > 0` and returns `null`, so `UsageMetrics.jsx` renders `"<used> requests. Quota unavailable."` and badge `"Quota unknown"`.
  - **Missing quota (`undefined` / `null`):** normalized to `undefined` by `cleanUsage`; renders `"Quota unavailable."` / `"Quota unknown"`.
  - **Invalid quota (negative, fractional, `NaN`, non-number strings):** normalized to `undefined` by `cleanUsage`; renders `"Quota unavailable."` / `"Quota unknown"`.
  - **Unsupported unlimited quota (`Infinity`):** fails `Number.isSafeInteger(Infinity)`, so `cleanUsage` normalizes it to `undefined` and the full `BillingPage → cleanUsage → UsageMetrics` pipeline renders `"Quota unavailable."` / `"Quota unknown"` (`tests/billingGating.test.jsx:106`). `UsageMetrics.jsx:7-9,112-113` contains a `limit === Infinity` branch (`"Unlimited quota"` / `"No limit is set for this resource."`) reachable only when called directly bypassing `cleanUsage` (`tests/day4Billing.test.jsx:229`). JSON cannot serialize `Infinity`, and no backend unlimited-quota representation exists; none was invented.
- Validates `seatsUsed`, `seatsIncluded`, `periodStart`, `periodEnd`, `lastSyncedAt` (flags stale sync note when older than 24 hours), `daily`, and `endpoints`.
- Never estimates actual dollar charges without an approved pricing contract.

## 3. Provisional Invoice DTO (`normalizeInvoiceDto`)
| Field | Type | Rule |
|---|---|---|
| `id` | `string` | Required non-empty identifier |
| `reference` | `string` | Display reference (defaults to `id`) |
| `date` | `ISO string \| null` | Parseable date string only |
| `periodStart` / `periodEnd` | `ISO string \| null` | Parseable date string only |
| `amountCents` | `integer \| null` | Non-negative safe integer; missing displays `"Unavailable"` |
| `currency` | `string \| null` | 3-letter uppercase ISO code |
| `status` | `string` | `paid`, `open`, `draft`, `void`, `uncollectible`, `pending`, or `unknown` |

Explicitly stripped / disallowed until approved: `hostedInvoiceUrl`, `invoicePdf`, and raw Stripe invoice objects.

## 4. Redirect & Request Safety
- `validateRedirectUrl` enforces `https:`, forbids embedded credentials, and requires explicit allowlisted host match (`billing.stripe.com`, `checkout.stripe.com` default).
- `buildSubscribePayload` and `buildPortalPayload` forbid client-supplied `tenantId` and raw payment fields.
