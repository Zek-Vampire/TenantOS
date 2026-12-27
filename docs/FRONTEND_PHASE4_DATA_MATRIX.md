# TenantOS Frontend Phase 4 Data and Permission Matrix

## Classification key

- **LIVE** — confirmed backend route in the operation registry and called by the UI.
- **DEMO** — local mock data with `live: false, mock: true` in `src/services/endpoints.js`; always labelled in the UI.
- **DERIVED** — calculated in the browser from returned records, with the calculation shown.
- **UNAVAILABLE** — no confirmed data; shown as "Unavailable", never as zero.

## Metrics and sources

| Metric | Source | Unit | Coverage / period | Class | Calculation | Missing-data behaviour | Permission / gate | Comparison possible |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Workspace slug / name / status | `GET /tenant` | text / enum | Current request (host-scoped) | LIVE | None | Category shows "Unavailable" | Any verified workspace request | No |
| Workspace hostname | Browser hostname + verified slug | text | Current request | LIVE (derived from verified host) | Host-scoped label | Shown as slug or "Workspace host unavailable" | Any verified workspace | No |
| Active members, invited, total | `GET /dashboard/stats` (`activeUsers`, `pendingInvites`, `totalUsers`) | members | Current snapshot | DEMO | Returned counts | "Member statistics unavailable"; card shows "—" | Dashboard is demo-auth only; `/users` link needs `users.read` | No |
| Suspended members | Derived from `totalUsers - activeUsers - pendingInvites` | members | Current snapshot | DERIVED | Subtraction, floored at 0 | Category "Membership counts unavailable" | Dashboard demo-auth; source labelled "Derived" | No |
| Total / custom / system roles | `GET /dashboard/stats` (`totalRoles`, `customRoles`) | roles | Current snapshot | DEMO | Returned counts; system = total − custom | "Role statistics unavailable"; card shows "—" | Dashboard demo-auth | No |
| Enabled / total feature flags | `GET /dashboard/stats` (`enabledFlags`, `totalFlags`) | flags | Current snapshot | DEMO | Returned counts | "Feature flag counts unavailable" | Dashboard demo-auth | No |
| API requests used / included / remaining / overage | `GET /billing/usage` (`usedRequests`, `includedRequests`) | requests | Current billing period (demo: 2026-12-01 to 2026-12-31) | DEMO used/included; DERIVED quota % | `round(min(100, used/included*100))`; remaining = included − used; overage = max(0, used − included) | Percent null when used/included invalid or included ≤ 0; "Quota unavailable" | `billing.read` for dashboard widget and billing page; omitted for other roles | No period totals for previous billing periods |
| Daily requests | `GET /billing/usage` (`daily[]`) | requests/day | Demo: 14 days, 2026-12-01 to 2026-12-14 | DEMO values; DERIVED summaries | Sum, average, peak; window selection over returned dates | Invalid dates dropped; non-measured days show "Unavailable"; no invented days for 30/90-day views | `billing.read` | Yes, only for equal-length complete windows from returned days; zero/incomplete previous window → unavailable |
| Top routes | `GET /billing/usage` (`endpoints[]`) | requests | Current period | DEMO | Highest recorded request count | Insight omitted when no valid route rows | `billing.read` | No |
| Seat use / remaining | `GET /billing/usage` (`seatsUsed`, `seatsIncluded`); subscription `seats` | seats | Current period | DEMO values; DERIVED utilization | `round(used/included*100)` for included > 0; remaining = included − used | Missing/negative → unavailable; `Infinity` → unlimited; zero limit with use → "over a zero seat limit" | `billing.read` | No |
| Subscription plan, status, interval, price, renewal, payment method | `GET /billing/subscription` (sanitized by `cleanSubscription`) | text / currency | Current subscription | DEMO | Returned values | Category/card "Subscription unavailable" | `billing.read` | No |
| Recent activity items | `GET /dashboard/activity` | events | Demo: 3 events, 2026-12-07 to 2026-12-10 | DEMO | Category/search filter; date grouping; invalid dates → "Unknown date" | "Activity unavailable." | Dashboard demo-auth | No |
| Usage report | `GET /billing/usage` daily rows | rows | Demo: 14 days | DEMO | Local date-range filter and date sort | Empty range state; no export when zero rows | `billing.read` page gate; export only returned date + requests | N/A |
| Health categories | Tenant identity (LIVE) + demo stats/usage/subscription | categories | Current snapshot | LIVE / DEMO / DERIVED per category | Separate category status labels; no overall score | Each category can be "unavailable" | Next-step links require `users.read` or `billing.read` | No |

## Derived rules and thresholds

- Quota percentage: capped at 100% for display; overage is reported separately in requests.
- Seat status markers 80% ("attention") and 100% ("full") and request marker 90% ("near quota") are **local display thresholds only**. They are not backend enforcement, contract terms or billing actions.
- Period comparison: last `N` measured days versus the previous `N` measured days; unavailable when fewer than `2N` measured days exist or the previous total is zero. No estimate is calculated from a zero denominator.
- Insights use only returned records. No AI model, prediction or extrapolation is implemented.

## Permissions and gates

| Area | Gate in code | Notes |
| --- | --- | --- |
| Dashboard route | Authenticated demo session (mock mode) | Live mode renders `AccountOverview` with "awaiting integration" text; no analytics are shown live |
| Usage trend, health quota/subscription categories, billing page, report | `billing.read` (via `usePermission` / `ProtectedRoute`) | Usage widget is filtered out for roles without `billing.read` (e.g. Viewer, Manager) |
| Workspace health next steps | `users.read` for member links, `billing.read` for usage link | Links hidden when permission is missing |
| Member statistics card | Existing dashboard fetch (demo-auth) | `/users` navigation link requires `users.read` |
| Live feature gates | `OPERATIONS` registry unchanged | All new reads are the existing demo endpoints; no new endpoint was added |

## Unavailable or blocked data

- Live dashboard statistics, activity, billing usage and subscription contracts: not confirmed — demo only.
- Live audit retrieval, global tenant directory, granular RBAC: not available; not requested by any new feature.
- History beyond the returned 14 daily records: unavailable; no 30/90-day chart or date query parameter was invented.
- Real-time monitoring, infrastructure availability and incident data: unavailable; workspace health does not infer them from UI state.
- Analytics empty/error screenshots in mock mode: mock handlers always return data; forced-failure evidence was not captured. Component tests cover missing and invalid data states.
