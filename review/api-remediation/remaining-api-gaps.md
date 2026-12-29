# Remaining API Gaps

TenantOS — Backend endpoints required by the integrated Nitesh frontend that have no matching backend implementation.
These are documented as gaps and NOT implemented as fake production APIs.

Date: 2026-12-29

---

## Gap Inventory

### Dashboard

| Frontend Endpoint | Consumer | Method | Frontend Behavior | Backend Status |
|---|---|---|---|---|
| `GET /api/v1/dashboard/stats` | `DashboardPage` | GET | `optionalPanel` — renders "awaiting integration" / "unavailable" | **Missing** |
| `GET /api/v1/dashboard/activity` | `DashboardPage` | GET | `optionalPanel` — renders "awaiting integration" / "unavailable" | **Missing** |

### Metered Billing

| Frontend Endpoint | Consumer | Method | Frontend Behavior | Backend Status |
|---|---|---|---|---|
| `GET /api/v1/billing/subscription` | `BillingPage` | GET | `optionalPanel` — renders "awaiting integration" / "unavailable" | **Missing** |
| `GET /api/v1/billing/usage` | `BillingPage` | GET | `optionalPanel` — renders "awaiting integration" / "unavailable" | **Missing** |

---

## Frontend Degradation Behavior

The Nitesh frontend uses an `optionalPanel` pattern for all backend-dependent data. When a backend endpoint is missing:

1. The panel renders a placeholder state ("awaiting integration" or "unavailable")
2. No fake data is fabricated
3. No mock authentication or mock production privileges are granted
4. The rest of the page remains functional

This means the absence of these backend endpoints does not cause frontend errors or incorrect data display — it simply means those features are not yet available.

---

## Why These Endpoints Are Missing

| Endpoint | Reason |
|---|---|
| Dashboard stats/activity | No backend route exists under `/dashboard/` in the Express router. The backend has routers for `/auth`, `/tenant`, and `/rbac` only. |
| Billing subscription/usage | No backend route exists under `/billing/` in the Express router. |

---

## Implementation Requirements (if backend work is pursued)

For each missing endpoint, the following would be needed:

1. **Route definition** in `backend/src/routes/` (new router or addition to existing)
2. **Validation schema** in `backend/src/validators/validation.js`
3. **Authorization middleware** using `rbac-actor.middleware.js` patterns
4. **Service layer** with tenant-scoped database access
5. **Database model** and repository methods
6. **Tests** covering auth, tenant isolation, and error handling

---

## Frontend Features That Depend on Missing Endpoints

| Feature | Depends On | Current State |
|---|---|---|
| Dashboard metrics | `GET /dashboard/stats`, `GET /dashboard/activity` | Placeholder UI only |
| Billing subscription view | `GET /billing/subscription` | Placeholder UI only |
| Metered usage tracking | `GET /billing/usage` | Placeholder UI only |

All other frontend features (authentication, tenant resolution, RBAC, membership management, branding) are fully backed by real backend endpoints.

---

## Security Note

No mock authentication or mock production data is used to fill these gaps. The frontend cannot silently fall back to mocks in production (`VITE_USE_MOCKS` defaults to `false`; production mocks require explicit `VITE_ENABLE_DEMO_TOOLS=true`). All missing endpoints return "unavailable" states, never fabricated data.
