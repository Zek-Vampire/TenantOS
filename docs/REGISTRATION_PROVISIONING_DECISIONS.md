# Registration and provisioning decisions

> Scope — The combined test assembly included Express and database changes that are excluded from the Siddharth branch.

## Implemented

Public registration remains disabled. The HTTP route cannot grant an invitation
or a role. The public database withRegistration function rejects with
AUTH_CONFIGURATION_ERROR. The internal createRegistrationService in
database/src/database/registration.js is a separate recoverable Saga.
It accepts trusted provisioning inputs including a password hash, role,
idempotency key and request fingerprint. It does not authorize the caller.

- registerNewTenant creates the identity and provisioning tenant, assigns
  a database, creates the membership and activates the tenant. Store a verified
  frontendOrigin before permitting browser authentication.
- registerExistingTenant creates an identity, verifies an active tenant and
  creates its membership. This does not authorize linking by email.
- Provisioning records track resource IDs and step progress. A worker acquires
  and renews a lease with a token. A competing worker receives
  PROVISIONING_OPERATION_BUSY. Completed requests can return existing resources.
  Failed work releases the lease when possible. recoverPendingRegistrations
  needs a trusted resolver and matching fingerprint. Recovery retries steps
  using their persisted state. This is forward recovery across separate clients,
  with no distributed rollback guarantee.

The live database suite exercises both flows, idempotency, lease protection
and explicit recovery. The live HTTP suite checks disabled signup leaves no
new identity or membership. See [verification](AUTH_DAY_1_TEST_PLAN.md).

## Decisions awaiting approval

| Question | Proposed safe boundary |
|---|---|
| Who creates tenants? | Restrict to authenticated platform operators with audited approval. Verify control of the requested frontend origin before activation. |
| Public signup? | Keep closed until eligibility, abuse limits, duplicate disclosure and incident handling are approved. |
| Multiple tenants per identity? | Allow only after explicit invite and verified account ownership. Membership and sessions are tenant-specific. Never link solely by matching email. |
| Initial owner? | A trusted provisioning policy selects a verified creator. Never accept a client role. Protect the last owner and require approval for transfer. |
| Partial failure? | Deny access to incomplete resources, retain the operation, retry with the same fingerprint and reconcile ambiguous writes before replay. Define a protected request resolver and worker schedule. |
| Cancellation? | No public cancellation API. Require authorized operators, an audit trail and lease fencing. Verify resource ownership and other memberships before any compensation. Quarantine ambiguous resources. Never delete a shared account or database blindly. |

Rojin owns persistence and recovery. Siddharth must bind approved eligibility
and role rules before connecting the public service. Godson owns endpoint
authorization and abuse protection. Nitesh should keep public signup hidden.
See [role decisions](RBAC_PERMISSION_DECISIONS.md).
