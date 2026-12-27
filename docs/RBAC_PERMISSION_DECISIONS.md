# RBAC permission decisions

> Week 3 supersedes the earlier permission proposal below. See the [RBAC service contract](RBAC_SERVICE_CONTRACT.md) for approved seed definitions and evaluator behavior. Existing route restrictions remain until integration.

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

## Approved tenant setting

Only active owner and admin memberships may PATCH /api/v1/tenant/frontend-origin
for their verified Host tenant. Member and unlisted roles are denied. The live
test changes membership with the same access token to check enforcement.

## Approved permissions

| Action | Member | Admin | Owner |
|---|---|---|---|
| Own profile and session | Own only | Own only | Own only |
| Update own tenant frontend origin | Deny | Allow | Allow |
| User and role management, including reads | Deny | Deny | Deny |
| Branding changes and billing access | Deny | Deny | Deny |

No role grants authority to run the internal provisioning worker. Only a
verified creator receives owner on a new tenant. Invitations grant member
only. See [provisioning decisions](REGISTRATION_PROVISIONING_DECISIONS.md).
