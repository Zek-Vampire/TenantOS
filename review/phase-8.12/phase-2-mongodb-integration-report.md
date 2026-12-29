# TENANTOS — PHASE 8.12 / PHASE 2: MONGODB INTEGRATION REPORT

## Overall verdict: BLOCKED

Real MongoDB replica-set integration testing **could not be performed**. The required test database is not available in this environment, and the repository rules prohibit installing MongoDB or Docker without explicit approval. No real MongoDB integration test was executed. No test result is reported as passed unless it was actually executed against a confirmed isolated MongoDB replica set.

---

## Repository and Git state

| Field | Value |
|---|---|
| Branch | `main` |
| HEAD SHA | `d9517a36024e0bde055630bac4707aa802ba2e6f` |
| `origin/main` SHA | `d9517a36024e0bde055630bac4707aa802ba2e6f` |
| Ahead/Behind | 0 / 0 (local == remote) |
| Working tree | Clean except 2 Phase 1 report files |
| Existing stash | `stash@{0}: On Godson: !!GitHub_Desktop<Godson>` — preserved, not touched |
| Node.js | v24.21.0 |
| npm | 11.19.0 |
| mongoose | ^9.13.4 (declared dependency) |

---

## MongoDB environment verification

### Test environment variable

The live integration tests under `backend/integration/` use the env var:

**`TENANTOS_TEST_MONGODB_URI`**

This was confirmed by reading the source (not assumed):

| File | Line | Usage |
|---|---|---|
| `backend/integration/retention-live.js` | 14, 61 | `process.env.TENANTOS_TEST_MONGODB_URI` |
| `backend/integration/browser-live.js` | 12, 21 | `process.env.TENANTOS_TEST_MONGODB_URI` |
| `backend/integration/provisioning-live.js` | 14, 69, 132 | `process.env.TENANTOS_TEST_MONGODB_URI` |
| `backend/integration/auth-live.js` | 13, 20 | `process.env.TENANTOS_TEST_MONGODB_URI` |
| `backend/integration/assignment-contract.js` | 10 | `process.env.TENANTOS_TEST_MONGODB_URI` |
| `backend/integration/frontend-origin-live.js` | 12 | `process.env.TENANTOS_TEST_MONGODB_URI` |

### Environment value observed

```
TENANTOS_TEST_MONGODB_URI=''   (empty / not set)
MONGO_URI=''                   (empty / not set)
TENANTOS_TEST_MONGO_URI=''     (not set)
```

The live integration tests contain a hard-coded assertion:

```js
// backend/integration/provisioning-live.js:15
assert.equal(uri, 'mongodb://127.0.0.1:27018');
// backend/integration/auth-live.js:14
assert.equal(uri === 'mongodb://127.0.0.1:27018', true, '...');
```

So the required configuration is:
- `TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018`
- A real MongoDB instance listening on `127.0.0.1:27018`
- That instance must be a **replica set** (transaction-capable: `hello.setName` or `isdbgrid`, plus `logicalSessionTimeoutMinutes != null`)
- The URI must point to a **dedicated test database**, not production

### MongoDB availability

| Tool | Status |
|---|---|
| `mongod` | Not installed (command not recognized) |
| `mongosh` | Not installed |
| `mongo` | Not installed |

MongoDB is not installed on this system. Per the Phase 2 rules: "Do not install MongoDB, Docker, or new system dependencies without explicit approval." MongoDB was not installed.

### Conclusion (PART 2)

**STOP.** The test URI is missing/invalid and cannot be confirmed as isolated. Database execution is blocked. Per the instructions:

> If the test URI is missing, invalid, or cannot be confirmed as isolated: STOP database execution and report exactly what configuration is needed. Do not invent a MongoDB URI or pretend integration tests passed.

Required configuration to unblock Phase 2:
1. Install MongoDB (or obtain explicit approval to do so).
2. Start a MongoDB replica set on `127.0.0.1:27018`.
3. Set `TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018` in the test environment.
4. Confirm the database is a dedicated test database (not production).
5. Run the live integration tests under `backend/integration/`.

---

## PART 1 — Database architecture audit (read-only source inspection)

### MongoDB connection initialization

**`database/src/database/master-connection.js`**
- `connectMasterDatabase({uri, dbName})` — `mongoose.createConnection(uri, {dbName, serverSelectionTimeoutMS: 10000, maxPoolSize: 10})`
- Singleton pattern guarded by `connectionPromise`; returns existing connection if `readyState === 1`
- `getMasterConnection()` — throws if not connected (`readyState !== 1`)
- `closeMasterDatabase()` — single close promise, sets `isClosing = true`, closes and nulls `masterConnection`

### Master database connection

The master connection is a single Mongoose connection to the master DB (uri + dbName). It is shared via `getMasterConnection()` across modules (`rbac-storage.js` calls `getMasterConnection()` when `masterConnection` is not passed).

### Tenant database connection management

- `database/src/database/tenant-connection-manager.js` — creates per-tenant connections
- `database/src/database/tenant-database-provider.js` — `createTenantDatabaseProvider` resolves tenant connections/models
- `database/src/models/tenant-auth-model-registry.js` — auth model registry (`Membership`, `Session`, `Role`, `Permission`, `RolePermission`)
- Tenant connections are isolated per tenant (separate database per tenant via `_internal.database`)

### Mongoose configuration

Declared dependency `mongoose: ^9.13.4`. Connections use `serverSelectionTimeoutMS: 10000`, `maxPoolSize: 10`, `autoIndex: false` in some paths.

### Tenant model and repository

Models: `tenant.model.js`, `user.model.js`, `identity.model.js`, `membership.model.js`, `session.model.js`, `role.model.js`, `permission.model.js`, `role-permission.model.js`, `provisioning-operation.model.js`, `provisioning-idempotency.model.js`, `tenant-branding.model.js`, `recovery-credential.model.js`, `security-audit-event.model.js`.

Repositories mirror these under `database/src/repositories/`.

### Tenant provisioning workflow

**`database/src/database/registration.js`** — Saga-style step-based provisioning with leases:

New tenant steps: `create_identity` → `create_tenant` → `assign_database` → `create_membership` → [`initialize_rbac`] → `activate_tenant`

Existing tenant steps: `create_identity` → `verify_tenant` → `create_membership`

Each step:
1. `renewLease(operation)` — asserts lease not lost
2. `markStepInProgress` — marks step as in-progress
3. `action()` — performs the actual write (identity, tenant, membership, RBAC seed)
4. `markStepCompleted` — marks step completed

On failure: `markStepFailed` records the error, then rethrows; lease is released in the catch block.

`recoverPendingRegistrations({resolveRequest, limit})` — finds recoverable operations via `findRecoverable`, validates idempotency key + fingerprint match, re-runs registration. Idempotent: `createOrGet` by idempotency key, completed operations return immediately, `isStepCompleted` skips already-completed steps.

**Important:** `withRegistration()` is **disabled** — throws `AUTH_CONFIGURATION_ERROR` ("Public registration is disabled until the recoverable provisioning workflow is tested and approved").

### Transaction/session handling

**`database/src/database/master-transaction.js`** — `createMasterTransactionRunner({masterConnection})`:
- Validates `masterConnection.getClient` is a function
- `run(work)`:
  - Checks `masterConnection.readyState === 1` and `masterConnection.db`
  - Gets `client = masterConnection.getClient()`
  - Runs `masterConnection.db.admin().command({hello: 1})`
  - **Transaction-capability guard**: throws `TRANSACTIONS_REQUIRED` if `(!hello.setName && hello.msg !== 'isdbgrid')` OR `hello.logicalSessionTimeoutMinutes == null`
  - `const session = client.startSession()`
  - `session.withTransaction(() => work({client, masterDb, session}), {readPreference: 'primary', readConcern: {level: 'snapshot'}, writeConcern: {w: 'majority'}})`
  - `session.endSession()` in `finally`

**`database/src/repositories/rbac-storage.js`**:
- `runFenced(current, work)` — creates a `MasterTransactionRunner`, inside the transaction:
  - `verifyBinding(masterDb, session)` — queries master `tenants` collection for `_id: tenantId`, `status: active` (or provisioning if allowed), `_internal.database: databaseName`; rejects `TENANT_SCOPE_VIOLATION` if not found
  - `masterDb.collection('tenants').updateOne(filter, {$set: {_rbacWriteFence: randomUUID()}}, {session})` — write fence inside the transaction
  - `work({...collections(client.db(databaseName)), session})` — the actual RBAC work receives the same session
- `seed()` — `verifyBinding` (no session) + `ensureIndexes` + `runFenced(seedDefaults)` — seeding runs inside a transaction
- `read(input, work)` / `write(input, work)` — `verifyBinding` then (if `autoSeed`) `ensureSeed`, then `runFenced(current, work)` for writes
- `protect(work)` — wraps work; maps unknown errors to `DATABASE_OPERATION_FAILED`, error code `11000` to `DUPLICATE_RECORD`, preserves known `ERROR_CODES`

### Cross-DB transaction atomicity

**Critical architectural finding:** The registration/Saga workflow (`registration.js`) is **NOT** a single MongoDB transaction spanning master and tenant databases. It is a lease-based multi-step saga with per-step idempotency and recovery. MongoDB transactions (via `master-transaction.js`) operate on a single client/database context. The master and tenant are separate databases, so **atomic cross-database commits are not guaranteed by MongoDB**; consistency is provided by the saga's idempotent step recovery (`recoverPendingRegistrations`) rather than a single atomic transaction.

### Where transactions begin, commit, abort

- **Begin:** `client.startSession()` + `session.withTransaction(...)` in `master-transaction.js:50-64`
- **Commit:** automatic on successful completion of the `work` callback in `withTransaction`
- **Abort:** automatic if `work` throws; `session.endSession()` in `finally` always runs
- **Fence:** `_rbacWriteFence` update inside the transaction in `rbac-storage.js:runFenced`

### Whether every operation in a transaction receives the same session

Yes — in `rbac-storage.js:runFenced`, the `work` callback receives `{...collections(...), session}` where `session` is the same `client.startSession()` session passed to `withTransaction`. Collections are obtained from `client.db(databaseName)` (same client).

### Whether transaction options are configured correctly

Options: `{readPreference: 'primary', readConcern: {level: 'snapshot'}, writeConcern: {w: 'majority'}}` — appropriate for a replica set primary.

### Whether transactions are used only where supported

Yes — `master-transaction.js` explicitly checks `hello.setName || hello.msg === 'isdbgrid'` and `logicalSessionTimeoutMinutes != null`, throwing `TRANSACTIONS_REQUIRED` otherwise.

### Whether tenant connections are isolated

Yes — each tenant has its own database (`_internal.database`) and its own connection via the tenant connection manager. RBAC storage validates `databaseName` is not `admin`/`local`/`config`/master and matches `_internal.database`.

### Whether connection reuse and cleanup are correct

- Master connection is a singleton; `closeMasterDatabase()` closes it once
- Tenant provider `closeAll()` closes tenant connections
- `session.endSession()` in `finally` after each transaction

### Whether failures leave partially provisioned tenants

The saga design mitigates this: each step records in-progress/completed/failed status in the `provisioning_operations` collection, and `recoverPendingRegistrations` can re-run recoverable operations. Completed steps are skipped on retry (`isStepCompleted`). However, **without a real MongoDB test, this recovery behavior cannot be empirically verified**.

### Whether retries can produce duplicate records

Idempotency is handled by `createOrGet` (idempotency key) and `isStepCompleted` checks. `saveResourceIds` saves identity/tenant IDs to the operation record so a retry reuses existing resources. **Unverified without a real MongoDB test.**

### Whether shutdown closes all relevant connections

`closeMasterDatabase()` closes master. Tenant provider `closeAll()` closes tenants. `session.endSession()` ends transaction sessions. **Unverified without a real MongoDB test.**

---

## PART 3 — Real replica set verification

**BLOCKED.** Not performed. No MongoDB instance is available, and `TENANTOS_TEST_MONGODB_URI` is not set.

The following could not be verified against a real database:
1. MongoDB connection succeeds
2. Replica-set status is available (`hello.setName` / `isdbgrid`)
3. Database supports transactions (`logicalSessionTimeoutMinutes`)
4. A real MongoDB session can be created
5. A transaction can begin
6. Writes inside a transaction are visible within that transaction
7. A successful transaction commits
8. Committed data is visible after the transaction ends
9. An aborted transaction does not persist its writes
10. Transaction cleanup happens correctly

No replica-set verification evidence exists because no test was executed.

---

## PART 4 — Tenant provisioning transactions

**BLOCKED.** Not performed against a real database.

The provisioning workflow is a lease-based saga (not a single atomic MongoDB transaction across master+tenant DBs). Without a real MongoDB instance, the following cannot be empirically verified:
- Successful tenant provisioning with real persistence
- Cross-database consistency between master and tenant DBs
- Failure during provisioning and step-level failure recording
- Transaction/saga rollback behavior
- Retry after failed provisioning (idempotency)
- Connection cleanup after failures

The architecture uses saga recovery (`recoverPendingRegistrations`) rather than atomic cross-DB transactions. Atomicity across master and tenant databases **cannot be claimed** and is not guaranteed by the architecture; recovery/compensation is the strategy.

---

## PART 5 — Tenant isolation

**BLOCKED.** Not performed against a real database.

Tenant isolation relies on:
- Separate `_internal.database` per tenant
- Tenant connection manager creating per-tenant connections
- RBAC storage validating `databaseName` against `_internal.database` and rejecting `admin`/`local`/`config`/master
- `verifyBinding` checking `_internal.database: databaseName` in master `tenants`

**Unverified without a real MongoDB test.**

---

## PART 6 — RBAC and membership persistence

**BLOCKED.** Not performed against a real database.

RBAC persistence path:
- `createRbacStorage({tenantId, models, masterConnection, allowProvisioning, autoSeed})`
- `initialize()` → `ensureSeed` → `runFenced(seedDefaults)` inside a transaction
- `seedDefaults` — inserts permissions, roles (system seeds), grants inside the transaction
- `read`/`write` — `verifyBinding` + optional `ensureSeed` + `runFenced`
- `mutableRole` — revision-conflict checked updates with `{session}`
- `revokeMembershipSessions` (in `rojin-storage-adapter.js`) — `sessions.updateMany({userId, revokedAt: null}, {$set: {revokedAt}}, {session})` inside a transaction

**Unverified without a real MongoDB test.**

---

## PART 7 — Transaction failure and concurrency tests

**BLOCKED.** Not performed against a real database.

Failure scenarios that could not be tested:
- Database connection interruption
- Transaction abort and rollback
- Duplicate-key errors (code 11000 → `DUPLICATE_RECORD`)
- Concurrent provisioning attempts (lease-based `acquireLease` returns null if busy)
- Concurrent membership updates (revision conflict → `ROLE_REVISION_CONFLICT`)
- Retry behavior and idempotency
- Session cleanup after exceptions (`session.endSession()` in finally)
- Connection shutdown during pending work

**Unverified without a real MongoDB test.**

---

## PART 8 — Complete regression

| Suite | Baseline | Status |
|---|---|---|
| Full backend suite (`node --test`) | 1,104 passing | PASS (Phase 1, verified twice) |
| Database unit suite | 550 passing | PASS (Phase 1, verified) |
| Frontend tests | 387 passing | PASS (Phase 1, verified) |
| Frontend production build | passing | PASS (Phase 1, verified) |
| `git diff --check` | clean | PASS (Phase 1, verified) |
| Live MongoDB integration (`backend/integration/*-live.js`) | — | **BLOCKED** (no MongoDB, no URI) |
| Real replica-set transaction tests | — | **BLOCKED** (no MongoDB, no URI) |

**Unit tests (mock-based):** All pass. These exercise validation, error handling, auth logic, and RBAC logic with in-memory doubles — they do NOT exercise the real MongoDB persistence layer or transactions.

**Real MongoDB integration results:** None — blocked by missing infrastructure.

---

## Files inspected

- `database/src/database/master-connection.js`
- `database/src/database/master-transaction.js`
- `database/src/database/registration.js`
- `database/src/database/tenant-connection-manager.js`
- `database/src/database/tenant-database-provider.js`
- `database/src/repositories/rbac-storage.js`
- `database/src/repositories/*.js` (all repository files)
- `database/src/models/*.js` (all model files)
- `backend/src/modules/rbac/rojin-storage-adapter.js`
- `backend/src/provision-worker.js`
- `backend/integration/provisioning-live.js`
- `backend/integration/auth-live.js`
- `backend/package.json`, `database/package.json`

**No files were modified.** No application code or test changes were made.

---

## Defects discovered and corrections made

No code defects were discovered during this read-only audit. No corrections were made.

**Infrastructure blocker (not a code defect):** Real MongoDB replica-set integration testing cannot proceed without:
1. MongoDB installed (approval required per rules)
2. A replica set running on `127.0.0.1:27018`
3. `TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018` set
4. Confirmation the database is a dedicated test database

---

## Remaining limitations

1. **No real MongoDB available** — cannot verify connection, replica-set status, transaction support, commit/rollback, tenant isolation, or provisioning persistence against a real database.
2. **No replica-set verification evidence** — no `hello` command result, no `logicalSessionTimeoutMinutes`, no `session.withTransaction` execution.
3. **Cross-DB atomicity not guaranteed** — the saga architecture uses recovery/compensation rather than atomic cross-database transactions; this cannot be empirically confirmed without a real MongoDB test.
4. **`withRegistration` is disabled** — public registration cannot be tested end-to-end until the provisioning workflow is tested and approved (per the code comment).

---

## Recommendations

1. **Do not mark Phase 2 as ACCEPTED** until real MongoDB replica-set tests are executed against an isolated test database.
2. Obtain approval to install MongoDB or provide access to an existing isolated MongoDB replica set.
3. Set `TENANTOS_TEST_MONGODB_URI=mongodb://127.0.0.1:27018` and confirm the target is a dedicated test database.
4. Run the live integration tests under `backend/integration/` and the database unit/integration suites.
5. Verify saga recovery behavior (`recoverPendingRegistrations`) and idempotency under real failure conditions.
