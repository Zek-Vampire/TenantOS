# Cross-branch handoffs

## Godson

Use the canonical start.js composition. Keep one tenant PATCH route. Derive the slug from raw Host, ignore X-Forwarded-Host, resolve active registry identity, preserve its frontendOrigin in both wrappers, and match the Bearer principal tenant. Never resolve using request data. Replace the global CLIENT_URL grant on tenant paths with tenant-aware preflight including GET, POST and PATCH as applicable. Vary on Origin. Require the exact serialized registered origin on browser mutations before credentials or writes. Reject missing, null and noncanonical values. Require independent agreed CSRF proof and rate limits. No alternate client header exemption.

Under /api/v1, successful JSON uses { success: true, data } and failures use { success: false, error: { code, message } }. Use 400 for malformed input, 401 for bad authentication, 403 for origin or permission denial and 503 for unavailable dependencies. Preserve generic public errors.

| Operation | Contract |
|---|---|
| GET tenant and tenant/config | Public slug, name and status. Config adds approved branding and configured origin. |
| PATCH tenant/frontend-origin | Registry, authenticate, matchAuthenticatedTenant, requireRole(owner, admin). Accept exactly { frontendOrigin } and no targeting query. No clearing. Pass verified ID to createTenantIntegration. Prefer also passing verified slug. Return 200 data.tenant with slug, name, status, frontendOrigin. |
| POST auth/login | Only email and password. Return 200 data with user, accessToken, tokenType Bearer and numeric expiresIn. |
| GET auth/me | Bearer and current membership. Return 200 data with id, email and role. |
| POST auth/refresh | Empty JSON object with refresh cookie. Return 200 accessToken, tokenType and expiresIn. Never clear a winning cookie on a losing rotation. |
| POST auth/logout | Bearer, no target or body. Revoke current session and clear cookie on success. Return 200 data { loggedOut: true }. |
| POST auth/logout-all (implemented, fixes pending) | Authenticate and match tenant. Reject targeting fields and query. Call handoff.logoutAll(req.tenant.id, req.auth) using only trusted principal fields. Same success envelope. Never fall back to single logout. Handle cookieCleared false internally without retrying revocation. |
| POST auth/register | Keep public provisioning disabled. No role or invitation grants here. |

Proposed only, pending approval and persistence. POST auth/password-reset/request and auth/email-verification/request take { email } and return 202 data { accepted: true }. POST auth/password-reset/confirm takes { token, password } and returns 200 data { passwordReset: true }. POST auth/email-verification/confirm takes { token } and returns 200 data { emailVerified: true }. Invalid or replayed completions return 400 AUTH_RECOVERY_INVALID. No implicit login. Do not mount yet.

Update the alternate registry adapter and tests. The auth runtime fixture generates a new expiry on each read, violating the immutable session deadline. Assert a stable fixture date. The method-list test now includes logoutAllSessions. PATCH fixtures must provide verified ID/slug resolution and the current normalizer. Resolve obsolete clearing expectations before adding grants.

At fab8c54, routes/auth.routes.js uses the principal correctly but ignores a targeting query and calls clearRefreshCookie directly. Route through createSessionHandoff with req.tenant.id and req.auth. Reject query keys before mutation. PATCH body rejection now passes. Add the same query guard there. In app.js exclude tenant paths from the global CORS grant. In routes/auth.routes.js reject noncanonical raw Origin before normalized comparison. The live test observed both a trailing slash and explicit default port reaching credential checks. No independent CSRF proof was required. integration/tenant-registry.adapter.js still drops frontendOrigin. Keep src/start.js as the sole production entry point.

## Nitesh

Use credentials on cookie POSTs. The host-only tenantos_refresh cookie is HttpOnly, Secure in production, SameSite Lax, Path /api/v1/auth and bounded by absolute session expiry. Clear at matching scope. Keep Bearer tokens in memory. Scope work to the current tenant generation, discard stale responses and coordinate refresh across tabs without broadcasting credentials. Retry eligible me once after renewal. Never loop on 403 or automatically replay mutations. On logout broadcast sign-out and distinguish local clearance from server confirmation.

At 9aa71ea src/services/apiClient.js shares renewal within a runtime and src/contexts/AuthContext.jsx tracks local logout flights. Cross-tab locking and logout propagation remain unverified and require implementation and a two-tab test. Keep registration, logout-all and recovery UI disabled until approved. Use only the contracts above. Use a trusted link origin, keep tokens out of query logs and persistent storage, remove link credentials immediately, show generic request and expiry states and require fresh login after reset. Test two tabs, tenant changes, lost responses, cookie clearance and the agreed CSRF proof.

## Rojin

Follow [persistence contracts](PERSISTENCE_CONTRACTS.md) for legacy index upgrades, rollout protection for active TTL monitors, bulk cutoff semantics and the active tenant write guard. [Recovery integration](AUTH_RECOVERY_INTEGRATION.md) specifies atomic commit receipts and global invalidation.
