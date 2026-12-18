# Hybrid authentication integration handoff

## Godson — Member 1

Compatibility review (Siddharth baseline cf134a2, Godson 0046b16, Rojin d3d9a9f).

| Boundary | Current support | Member 2 implemented | Required handoff |
|---|---|---|---|
| Access | Bearer middleware, frozen tenant and single role | Exact principal, current state checks | Godson confirms jti mapping and HTTP errors |
| Credentials | Tenant-local reads only | Global credential verification via injection | Rojin supplies master identity |
| Registration | Email/password validator, name required by local schema | Policy-gated creation | Godson decides name, eligibility and duplicates. Rojin provides transaction |
| Membership | No trusted role source | Active membership check | Rojin supplies scoped projection. Confirm member default |
| Sessions | No session model | Rotation and revocation orchestration | Rojin supplies atomic writes. Godson confirms logout and cookie rules |
| Runtime | Independent branches | Combined manifest and private ID resolver | Use start.js and supply hybrid exports |

Keep the injected buildContainer in start.js. The default registry adapter alone
does not compose auth. No middleware or runtime changes are required.

```js
const { authService } = appRuntime.getTenantContainer();
const principal = await authService.authenticateAccessToken({
  accessToken, tenantId: req.tenant.id,
});
// Exactly { userId, sessionId, tenantId, role, tokenId }
```

All five fields are nonblank strings. Use a single current membership role and
exact requireRole checks. The signed jti becomes tokenId. The service checks sid,
sub, tenant and deadline against storage. There is no separate per-jti allowlist.
Confirm whether individual JWT revocation is needed. Today rotation replaces the
refresh digest and logout invalidates all access tokens for that session.

Retain Siddharth's src/utils/service-error.js once in the assembled backend.
The middleware checks both instanceof and Symbol.for('tenantos.ServiceError').
Keep private diagnostics out of JSON. Collapse credential failures to generic
401 UNAUTHORIZED and propagate branded operational errors (500/503). Agree
whether duplicate registration may expose 409. Keep registration closed until
policy approval. Align name sourcing and dotted email validation. Preserve password
whitespace and the 8–128 limit. Handle refresh cookie and CSRF at the HTTP layer.
Return only accessToken, tokenType, expiresIn and login user in JSON. Confirm
access-authenticated logout, handling after expiry and whether repeated logout
should return success. Currently a revoked session fails.

## Rojin — Member 4

The [database contract](AUTH_DATABASE_CONTRACT.md) specifies the package exports,
transaction callback and indexes consumed by storage-adapter.js. The current
tenant User repository cannot fulfill this interface. Repositories must enforce
scope even when a caller bypasses the Node service.

## Siddharth — Member 2

Use the [handoff checklist](MEMBER_2_HANDOFF.md) for assembly and verification.
The package and storage boundary are ready. Registration remains policy-gated.
Live rollback, index enforcement and concurrent conditional writes remain unproven.
