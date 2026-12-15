# Authentication and authorization service proposal

**Documentation only.** These factories and repositories are future interfaces. They are absent from `createServices()`. No request principal, routes, tokens, sessions, password storage, or database schemas are implemented here.

## Trust boundary

Godson resolves the hostname, then obtains `verifiedTenant` from `tenantService.getActiveTenant(slug)`. Use the trusted result internally. A candidate hostname, a public tenant response or a structurally similar client object cannot establish authority. Keep its database assignment private. Derive tenantId from verifiedTenant.id. Resolve userId for principal refresh from authenticated server state and confirm it belongs to that same tenant. Ignore IDs, roles and permission arrays supplied by the browser.

Both services use plain data and injected dependencies. They receive no HTTP objects, models or database handles. Missing or malformed dependencies fail at composition with `SERVICE_CONFIGURATION_ERROR` (500).

## Authentication

```js
const authService = createAuthService({ userRepository, passwordVerifier });
const principal = await authService.authenticate({ verifiedTenant, email, password });
const current = await authService.getPrincipal({ verifiedTenant, userId });
```

Both operations require a previously verified active tenant and nonempty string IDs. Reject missing or inconsistent tenant context before accessing user data. Use the same tenant-scoped email normalization as the repository. Require string email and password, reject empty values and never trim or transform the password.

| Proposed dependency | Result |
|---|---|
| `await userRepository.findByEmail({ tenantId, email })` | Private authentication record or null. Includes a verifier-compatible password hash. |
| `await userRepository.findById({ tenantId, userId })` | Private identity record or null for refresh. No hash required. |
| `await passwordVerifier.verify({ password, passwordHash })` | Boolean. Only true verifies the supplied credentials. |

A private record must identify the tenant and user and supply email, name and status. These are repository projections, independent of storage schema. Validate the returned tenant ID and any requested user ID. Reject missing or malformed records safely. Check credentials before revealing inactive status. Unknown email and wrong password have identical status, code and response text. For refresh, a missing user invalidates the principal. Never authenticate an inactive user or retain a stale principal after a failed refresh.

### Server-only principal

```json
{
  "userId": "internal-user-id",
  "tenantId": "internal-tenant-id",
  "email": "user@example.com",
  "name": "Example User",
  "status": "active",
  "roles": ["admin"],
  "permissions": ["users.read", "users.invite", "roles.read"]
}
```

Return a fresh allowlisted object. Exclude password hashes, raw repository documents, credentials and tenant database metadata. The principal stays server-side. Never embed it in a public identity or branding response.

For the two-dependency authentication factory above, the proposed user repository projection includes server-resolved active role names and effective permissions. Composition should supply that projection through the authorization service and its scoped role lookup below, reusing one role result per refresh. Never persist or accept a client-computed grant list as the authority. Both authentication operations must refresh grants. Empty grants grant nothing. Lookup failures abort principal construction. Confirm this projection with Rojin before implementation.

## Authorization

```js
const authorizationService = createAuthorizationService({ roleRepository, permissionRepository });
const grants = await authorizationService.getEffectivePermissions({ tenantId, userId });
const allowed = authorizationService.hasPermission({ principal, permission });
authorizationService.assertPermission({ principal, permission });
```

- `getEffectivePermissions` accepts IDs derived from the trusted active tenant and authenticated user. Call `await roleRepository.findActiveRolesForUser({ tenantId, userId })` for active assignments only. Proposed projection is an array of records with tenantId, roleId and role name. Deduplicate validated role IDs. Return an empty array if none apply.
- Call `await permissionRepository.findPermissionsForRoles({ tenantId, roleIds })` only for those role IDs. Proposed projection is an array of tenantId, roleId and permission name records. Reject inconsistent scopes, unrequested role IDs and malformed grants. Compute the sorted unique union of recognized dotted permission names server-side. Unknown names grant nothing. The server owns the permission catalog, including `users.read`, `users.invite` and `roles.read`.
- The caller checks principal.tenantId against the verified request tenant before permission checks. The required permission comes from server policy. `hasPermission` returns a boolean using exact membership. Missing, inactive, malformed or untrusted principals and unknown permissions yield false. No wildcard or role-name bypass.
- `assertPermission` returns normally on success and throws `AUTHORIZATION_FORBIDDEN` on denial. Never authorize from a role or permission sent in a header, query, body or frontend state.

## Failure contract

Use branded `ServiceError` instances. Supply fixed publicMessage text. Error.message stays public-safe. Keep internalMessage and cause private. Godson maps statusCode and serializes only the safe error body. Do not log passwords, hashes, raw records, connection details or causes.

| Code | HTTP | Public message | Trigger |
|---|---:|---|---|
| AUTH_INVALID_CREDENTIALS | 401 | Invalid credentials | Unknown email, invalid password or missing refresh identity |
| AUTH_USER_INACTIVE | 403 | Account inactive | Verified credentials or trusted refresh resolve an inactive user |
| AUTH_TENANT_MISMATCH | 403 | Access denied | Tenant or subject binding cannot be established |
| AUTH_REPOSITORY_FAILURE | 503 | Authentication unavailable | User lookup or verification dependency fails |
| AUTHORIZATION_FORBIDDEN | 403 | Permission denied | Missing principal, invalid scope or absent or unknown permission |
| AUTHORIZATION_REPOSITORY_FAILURE | 503 | Authorization unavailable | Proposed failure for unavailable role or permission data |

Tenant lookup errors precede authentication and follow the [tenant contract](NODE_SERVICE_CONTRACTS.md). A dependency outage never produces an authorized result. Godson and Rojin must confirm principal refresh, repository projections and the permission catalog before implementation.
