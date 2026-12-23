# RBAC permission decisions

## Implemented boundary

A verified Host determines tenant context. Authentication verifies JWT and
session ownership, reloads the global identity and active tenant membership,
and constructs a single-role principal. No client or JWT grant list is trusted.
The verified user can retrieve their own profile and end their session.
Suspension blocks subsequent authenticated checks. Role changes take effect
without waiting for JWT expiry.

Godson's requireRole matches exact server-configured strings. An unknown or
unlisted role receives no implicit privilege. There is no hierarchy or admin
bypass. A custom role such as the Globex fixture's editor is a membership
label. Only an explicit route allowlist can recognize it. The frontend's demo
permissions are presentation data. Unmapped live permissions stay denied.

## Provisional matrix, no new grants

| Action | Member | Admin | Owner |
|---|---|---|---|
| Own profile and session | Own only | Own only | Own only |
| User management | Deny | Read only | Read only |
| Role management | Deny | Read only | Read only |
| Branding changes | Deny | Deny | Allow |
| Billing | Deny | Deny | Read only |

Only the self-service row describes current authenticated operations.
The other rows reflect proposed users.read, roles.read, branding.update
and billing.read mappings. Enforce tenant and resource ownership on the
server before enabling any action. No write access follows from a read grant.

Approve role names, membership invitations, administrative changes, last-owner
protection, billing writes, permanent revocation on suspension and reinstatement
before activation. Do not infer a grant for an unknown role. Require separate
tests for every allowed and denied action, including a forged client role,
sibling tenant access and a revoked membership. See the
[service contract](AUTH_RBAC_SERVICE_CONTRACT.md) and
[provisioning decisions](REGISTRATION_PROVISIONING_DECISIONS.md).
