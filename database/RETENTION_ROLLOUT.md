# TenantOS Retention Rollout

## Retention policies

- Expired sessions: expiry plus 30 days.
- Revoked sessions: revocation plus 90 days.
- Sessions preserve the latest applicable deadline and any longer valid existing deadline.
- Recovery credentials: expiry, consumption or invalidation plus 90 days, according to state.
- Security audit events: original creation timestamp plus 90 days.
- Terminal provisioning operations: terminal timestamp plus 90 days.
- Permanent provisioning idempotency reservations never expire.

## Maintenance procedure

The maintenance-only implementation is located at:

src/database/retention-rollout.js

It exports rolloutRetention.

Before deployment:

1. Verify a recoverable backup.
2. Stop application writers and automatic initialization.
3. Confirm the complete master and tenant inventory.
4. Coordinate TTL protection with the deployment operator and MongoDB support where applicable.
5. Confirm the supported topology and paused TTL monitor.
6. Run rolloutRetention with apply=false and review the inventory.
7. Resolve malformed records and incompatible indexes before applying.
8. Apply repairs and verify the resulting retention indexes.
9. Repeat verification before authorizing normal operation.

The maintenance function requires explicit confirmations
for stopped writers, backup and complete inventory.

The migration is sequential, not a deployment-wide atomic
transaction. If interrupted, keep the deployment in
maintenance and reconcile before resuming. It does not
automatically restore the TTL monitor or delete ambiguous
historical records.

Multi-member and sharded deployments require a separately
coordinated rollout. The implementation does not recover
records previously removed by an incorrect TTL policy.

## Verification

Real MongoDB integration covers:

- Existing TTL indexes.
- Historical retention repair.
- Dry-run safety.
- Invalid record and index rejection.
- Tenant inventory validation.
- Preservation of longer retention deadlines.
- Repeatable migration.
- Actual TTL removal of eligible records.
- Preservation of protected records.

Full database regression: 537 passed, 0 failed, 0 skipped.

Production TTL activation has not been performed.
Global password reset remains gated pending backend
session-generation enforcement integration.
