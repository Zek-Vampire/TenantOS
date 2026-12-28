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

## Protected one-shot worker

Run `npm run provision -- APPROVAL_ID` from the combined backend under a
dedicated POSIX operator account. Supply MONGO_URI, MONGO_DB_NAME and
TENANTOS_APPROVAL_DIR through the trusted service environment. Use an absolute
directory outside the checkout under trusted parents. Only the worker account
may access it (0700). Keep the web server on a separate account. The worker
does not read .env, take passwords on the command line or start an HTTP server.

An authorized operator must verify control of the account and either the
new domain or the invitation to the selected tenant. The worker trusts that
attestation. It does not verify DNS or send invitations itself. Publish
`APPROVAL_ID.json` atomically as a regular file owned by the operator (0600).
Use a unique ID of 1–128 ASCII letters, digits, underscores or hyphens.
Include the fields below plus `database` equal to MONGO_DB_NAME and
`expiresAt` as an integer Unix timestamp in milliseconds. Never include a
role, plaintext password, raw invitation or client-supplied verification flag.

The resolver rejects links, expired or mismatched grants and files over
16 KiB. Delete or withdraw approvals to prevent future runs. This cannot
undo an operation already in progress. The database operation record owns
idempotency. Re-run the same ID for recovery while approval remains valid.
A nonzero exit can indicate cleanup failure after a successful write.

## Internal worker adapter

Use `createProvisioner` from `backend/src/modules/auth/provisioning.js` with
Rojin’s registration service, tenantRepository, normalizeFrontendOrigin and a
trusted resolveApproval function. The returned function accepts only an
approval ID. It is deliberately disconnected from HTTP and startup.

The resolver checks the protected approval on each invocation.
Return an immutable record with approvalId, approved set to true, kind, email,
name and a stable Argon2id passwordHash from the password service. Never pass
client JSON to the resolver as an approval. A verified-creator record includes
slug, tenantName and HTTPS frontendOrigin and creates an owner. An
invited-member record includes tenantId and creates a member. Neither
accepts a role. These are the only approved mappings.

Retry with the same approval ID and unchanged record. The adapter binds the
request fingerprint to the normalized fields and returns only tenantId and
userId. A failed post-write registry check may follow a completed operation.
Reconcile it before granting access. Do not issue a fresh ID for a retry.
Run `node integration/provisioning-live.js` from the combined backend with
TENANTOS_TEST_MONGODB_URI set to mongodb://127.0.0.1:27018 on a disposable
local MongoDB. Both paths, replay and changed-input rejection passed.

## Policy and operational safeguards

| Question | Boundary |
|---|---|
| Who creates tenants? | Restrict to authenticated platform operators with audited approval. Verify control of the requested frontend origin before activation. |
| Public signup? | Disabled. Production startup ignores injected public signup policies. |
| Multiple tenants per identity? | Allow only after explicit invite and verified account ownership. Membership and sessions are tenant-specific. Never link solely by matching email. |
| Initial owner? | A trusted provisioning policy selects a verified creator. Never accept a client role. Protect the last owner and require approval for transfer. |
| Partial failure? | Deny access to incomplete resources, retain the operation, retry with the same fingerprint and reconcile ambiguous writes before replay. Define a protected request resolver and worker schedule. |
| Cancellation? | No public cancellation API. Require authorized operators, an audit trail and lease fencing. Verify resource ownership and other memberships before any compensation. Quarantine ambiguous resources. Never delete a shared account or database blindly. |

Rojin owns persistence and recovery. The worker runs separately from the API. Keep public signup hidden and disabled.
See [role decisions](RBAC_PERMISSION_DECISIONS.md).
