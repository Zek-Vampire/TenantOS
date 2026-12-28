# TenantOS — Database Implementation Handoff

**Owner:** Rojin
**Branch:** Rojin
**Latest database commit:** 4b60d00
**Status:** Database implementation and regression testing complete. Registration remains intentionally disabled pending an approved provisioning strategy.

## 1. Architecture

Implemented a hybrid multi-tenant authentication database architecture.

- Master database stores globally unique identities, normalized email addresses, password hashes and account status.
- Tenant databases store memberships, tenant-specific roles, sessions and revocation records.
- A global identity can belong to multiple tenants with independent roles.
- Tenant-scoped repositories validate tenant IDs before operations.
- Tenant database assignments enforce unique database ownership.

## 2. Implemented components

### Master database
- Identity model and repository.
- Unique normalized email index.
- Password hash excluded from ordinary projections.
- Identity lookup by email and ID.
- Identity creation.
- Tenant lookup by ID.
- Tenant branding repository.
- Master database provider.

### Tenant database
- Membership model and repository.
- Session model and repository.
- Unique membership index per tenant.
- Unique session ID and refresh-token hash indexes.
- Expiry and revocation handling.
- Tenant authentication model registry.
- Tenant database provider.
- Validation of malformed stored session records.

### Connection management
- Master database connection management.
- Tenant connection manager.
- Configurable connection pool size and cached connection capacity.
- Pending connection deduplication.
- Capacity rejection without evicting existing connections.
- Rejection of new tenant connections during shutdown.
- Graceful connection shutdown.
- Retry of failed connection closures during later shutdown attempts.
- Handling of failed pending tenant connections.

## 3. Authentication database interfaces

The database package exports:

- connectMasterDatabase
- getMasterConnection
- closeMasterDatabase
- createMasterDatabaseProvider
- createTenantConnectionManager
- createTenantDatabaseProvider
- withRegistration
- createTenantModel
- createTenantBrandingModel
- createUserModel
- createIdentityModel
- createMembershipModel
- createSessionModel
- createTenantModelRegistry
- createTenantAuthModelRegistry
- authModelDefinitions
- createTenantRepository
- createTenantBrandingRepository
- createUserRepository
- createIdentityRepository
- createMembershipRepository
- createSessionRepository

The master provider exposes identity, tenant and branding repositories.

Tenant providers resolve Membership and Session models from the verified tenant database.

## 4. Session security

Session repository operations include create, find by ID, find by refresh-token hash, rotate and revoke.

Refresh-token rotation uses a conditional database update checking the session ID, old token hash, revocation state and expiry.

Concurrent rotation and stale-token rejection are covered by integration tests.

Malformed stored session records are rejected rather than accepted as valid sessions.

The expiry index is not a TTL index. Automatic session deletion remains subject to an approved retention policy.

## 5. Tenant isolation

- Tenant IDs are validated by membership and session repositories.
- Authentication storage operations are bound to the verified tenant scope.
- Tenant A's membership and session records must not be accessible through Tenant B's scope.
- Tenant database assignments enforce unique database ownership.

Tenant isolation is covered by real MongoDB integration tests.

## 6. Registration limitation

Public registration is intentionally disabled.

The architecture uses separate master and tenant database connections. Cross-database atomicity has not been established.

The exported withRegistration function rejects with AUTH_CONFIGURATION_ERROR before performing writes.

Registration can be enabled after an approved and tested transaction or recoverable provisioning strategy is implemented.

## 7. Testing

Command:

    $env:TENANTOS_TEST_MONGODB_URI = 'mongodb://127.0.0.1:27018'
    npm --prefix database test

Latest verified result:

- Total tests: 166
- Passed: 166
- Failed: 0
- Skipped: 0

Both real MongoDB integration tests passed:

- Hybrid authentication, memberships, sessions and tenant isolation.
- Master repositories, tenant isolation and connection lifecycle.

## 8. Backend compatibility and integration testing

A temporary review copy was previously assembled using:

- Database package from origin/Rojin.
- Authentication services from origin/Siddharth.
- Backend infrastructure from origin/Godson.

Live authentication integration test command:

    $env:TENANTOS_TEST_MONGODB_URI = 'mongodb://127.0.0.1:27018'
    node --test integration/auth-live.js

Previously verified result:

- Total tests: 6
- Passed: 6
- Failed: 0
- Skipped: 0

The tests covered registration restrictions, invalid credentials, inactive identities, tenant membership, Bearer authentication, concurrent refresh-token rotation, and expired or missing sessions.

The combined integration passed in the temporary review copy. The individual Siddharth branch did not contain all the Express infrastructure files expected by start.js. The successful test used the combined review copy with Godson's infrastructure overlaid.

These results are historical integration verification, not a test currently runnable from the Rojin checkout alone.

## 9. Pending decisions

The following items require team-level decisions:

1. Registration and tenant provisioning strategy.
2. Session retention and cleanup policy.
3. Backend and authentication integration validation in the team's shared development environment.

No registration workflow or automatic session cleanup policy should be introduced without the relevant design decisions.

## 10. Final status

The database implementation and its real MongoDB regression tests are complete against the current database requirements.

The registration limitation is intentional and documented.

The temporary combined authentication integration was previously verified successfully.

The current Rojin checkout contains the database package only. Backend, frontend, services and shared-branch integration validation remain outside this database-only handoff.

The database implementation is ready for review by the team.
