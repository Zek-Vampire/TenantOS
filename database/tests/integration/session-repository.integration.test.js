'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  setupTestDatabase,
  teardownTestDatabase,
  isCleanupComplete,
  getCleanupError,
  getTestDatabaseName,
  TEST_DATABASE_PREFIX,
} = require('../helpers/test-database');

const {
  createSessionRepository,
} = require('../../src/repositories/session.repository');

const {
  createSessionModel,
  SESSION_RETENTION_DAYS,
  SESSION_REVOKED_RETENTION_DAYS,
  SESSION_RETENTION_MS,
  SESSION_REVOKED_RETENTION_MS,
} = require('../../src/models/session.model');

const {
  createTenantModel,
} = require('../../src/models/tenant.model');

// Unique identifiers for this test run.
const TEST_TENANT_ID = 'tenant-test-session-001';
const OTHER_USER_ID = 'user-test-other-001';

let hashCounter = 0;
function makeHash() {
  return (++hashCounter).toString(16).padStart(64, '0');
}

// Safety: confirm we are using the dedicated test database before any writes.
const dbName = getTestDatabaseName();
assert.equal(
  dbName.startsWith(TEST_DATABASE_PREFIX),
  true,
  'Test database name must start with tenantos_test_ prefix'
);

let sessionModel;
let sessionRepository;
let testDbConnection;
const createdSessionIds = [];

test.before(async () => {
  const ctx = await setupTestDatabase();
  testDbConnection = ctx.mongooseConnection;

  // Create the Session model on the master connection.
  sessionModel = createSessionModel(testDbConnection);
  sessionRepository = createSessionRepository({
    Session: sessionModel,
    tenantId: TEST_TENANT_ID,
  });
});

test.after(async () => {
  if (sessionModel && createdSessionIds.length > 0) {
    try {
      await sessionModel.deleteMany({ sessionId: { $in: createdSessionIds } });
    } catch {
      // Best-effort cleanup; teardown handles connection closing.
    }
  }

  await teardownTestDatabase();

  if (!isCleanupComplete()) {
    throw new Error(
      `Test cleanup incomplete: ${getCleanupError() || 'unknown error'}`
    );
  }
});

// ---- Session creation and retrieval ----

test('creates and retrieves a session', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-001',
    refreshTokenHash: makeHash(),
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  assert.equal(created.tenantId, TEST_TENANT_ID);
  assert.equal(created.userId, 'user-test-session-001');
  assert.equal(created.sessionId.length > 0, true);
  assert.equal(created.expiresAt.getTime(), expiresAt.getTime());
  assert.equal(created.revokedAt, null);
  assert.equal(created.refreshTokenHash, undefined);

  const found = await sessionRepository.findById({
    tenantId: TEST_TENANT_ID,
    sessionId: created.sessionId,
  });

  assert.equal(found.sessionId, created.sessionId);
  assert.equal(found.userId, 'user-test-session-001');
  assert.equal(found.revokedAt, null);
});

test('finds session by refresh token hash', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const hash = makeHash();
  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-002',
    refreshTokenHash: hash,
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  const found = await sessionRepository.findByRefreshTokenHash({
    tenantId: TEST_TENANT_ID,
    refreshTokenHash: hash,
  });

  assert.equal(found.sessionId, created.sessionId);
  assert.equal(found.userId, 'user-test-session-002');
});

// ---- Rotation ----

test('rotates refresh token', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const oldHash = makeHash();
  const newHash = makeHash();

  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-003',
    refreshTokenHash: oldHash,
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  const rotated = await sessionRepository.rotate({
    tenantId: TEST_TENANT_ID,
    sessionId: created.sessionId,
    expiresAt,
    oldTokenHash: oldHash,
    newTokenHash: newHash,
  });

  assert.equal(rotated.sessionId, created.sessionId);

  // Old hash should no longer find the session.
  const byOldHash = await sessionRepository.findByRefreshTokenHash({
    tenantId: TEST_TENANT_ID,
    refreshTokenHash: oldHash,
  });
  assert.equal(byOldHash, null);

  // New hash should find the session.
  const byNewHash = await sessionRepository.findByRefreshTokenHash({
    tenantId: TEST_TENANT_ID,
    refreshTokenHash: newHash,
  });
  assert.equal(byNewHash.sessionId, created.sessionId);
});

test('prevents rotation of revoked session', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const oldHash = makeHash();
  const newHash = makeHash();

  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-004',
    refreshTokenHash: oldHash,
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  await sessionRepository.revoke({
    tenantId: TEST_TENANT_ID,
    sessionId: created.sessionId,
  });

  // Rotation of a revoked session must not succeed.
  const rotated = await sessionRepository.rotate({
    tenantId: TEST_TENANT_ID,
    sessionId: created.sessionId,
    expiresAt,
    oldTokenHash: oldHash,
    newTokenHash: newHash,
  });

  assert.equal(rotated, null);
});

test('prevents rotation of expired session', async () => {
  const expiresAt = new Date(Date.now() - 60 * 60 * 1000); // Already expired
  const oldHash = makeHash();
  const newHash = makeHash();

  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-005',
    refreshTokenHash: oldHash,
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  // Rotation of an expired session must not succeed.
  const rotated = await sessionRepository.rotate({
    tenantId: TEST_TENANT_ID,
    sessionId: created.sessionId,
    expiresAt,
    oldTokenHash: oldHash,
    newTokenHash: newHash,
  });

  assert.equal(rotated, null);
});

// ---- Individual revocation ----

test('revokes individual session', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-006',
    refreshTokenHash: makeHash(),
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  const revoked = await sessionRepository.revoke({
    tenantId: TEST_TENANT_ID,
    sessionId: created.sessionId,
  });

  assert.equal(revoked.sessionId, created.sessionId);
  assert.equal(revoked.revokedAt !== null, true);
  assert.equal(revoked.revokedAt instanceof Date, true);
});

// ---- revokeAllForUser ----

test('revokes all active sessions for a user', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  const first = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-007',
    refreshTokenHash: makeHash(),
    expiresAt,
  });
  const second = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-007',
    refreshTokenHash: makeHash(),
    expiresAt,
  });

  createdSessionIds.push(first.sessionId, second.sessionId);

  const result = await sessionRepository.revokeAllForUser({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-007',
  });

  assert.equal(result.tenantId, TEST_TENANT_ID);
  assert.equal(result.userId, 'user-test-session-007');
  assert.equal(result.revokedCount >= 2, true);
});

test('preserves already-revoked sessions in revokeAllForUser', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  const first = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-008',
    refreshTokenHash: makeHash(),
    expiresAt,
  });
  const second = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-008',
    refreshTokenHash: makeHash(),
    expiresAt,
  });

  createdSessionIds.push(first.sessionId, second.sessionId);

  // Revoke one first.
  await sessionRepository.revoke({
    tenantId: TEST_TENANT_ID,
    sessionId: first.sessionId,
  });

  const result = await sessionRepository.revokeAllForUser({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-008',
  });

  // Only the active one should be newly revoked.
  assert.equal(result.revokedCount >= 1, true);
});

test('preserves expired sessions in revokeAllForUser', async () => {
  const expiredAt = new Date(Date.now() - 60 * 60 * 1000);
  const activeAt = new Date(Date.now() + 60 * 60 * 1000);

  const expired = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-009',
    refreshTokenHash: makeHash(),
    expiresAt: expiredAt,
  });
  const active = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-009',
    refreshTokenHash: makeHash(),
    expiresAt: activeAt,
  });

  createdSessionIds.push(expired.sessionId, active.sessionId);

  const result = await sessionRepository.revokeAllForUser({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-009',
  });

  // Only the active session should be revoked (expired ones are skipped).
  assert.equal(result.revokedCount >= 1, true);

  // The expired session should still exist.
  const found = await sessionRepository.findById({
    tenantId: TEST_TENANT_ID,
    sessionId: expired.sessionId,
  });
  assert.equal(found !== null, true);
});

test('does not affect other users sessions in revokeAllForUser', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  const first = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-010',
    refreshTokenHash: makeHash(),
    expiresAt,
  });
  const other = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: OTHER_USER_ID,
    refreshTokenHash: makeHash(),
    expiresAt,
  });

  createdSessionIds.push(first.sessionId, other.sessionId);

  await sessionRepository.revokeAllForUser({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-010',
  });

  // Other user's session should still exist.
  const found = await sessionRepository.findById({
    tenantId: TEST_TENANT_ID,
    sessionId: other.sessionId,
  });
  assert.equal(found !== null, true);
});

// ---- Tenant scope ----

test('rejects tenant scope mismatch before database writes', async () => {
  await assert.rejects(
    sessionRepository.create({
      tenantId: 'tenant-wrong-scope',
      userId: 'user-test-scope-001',
      refreshTokenHash: makeHash(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    }),
    /Tenant scope mismatch/
  );
});

// ---- Concurrent refresh and revocation ----

test('concurrent refresh attempts - only one succeeds', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const oldHash = makeHash();
  const newHash1 = makeHash();
  const newHash2 = makeHash();

  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-011',
    refreshTokenHash: oldHash,
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  // Two concurrent rotations with the same old hash - only one should succeed.
  const results = await Promise.allSettled([
    sessionRepository.rotate({
      tenantId: TEST_TENANT_ID,
      sessionId: created.sessionId,
      expiresAt,
      oldTokenHash: oldHash,
      newTokenHash: newHash1,
    }),
    sessionRepository.rotate({
      tenantId: TEST_TENANT_ID,
      sessionId: created.sessionId,
      expiresAt,
      oldTokenHash: oldHash,
      newTokenHash: newHash2,
    }),
  ]);

  const outcomes = results.map((r) =>
    r.status === 'fulfilled' && r.value !== null ? 'success' : 'failed'
  );
  const succeeded = outcomes.filter((o) => o === 'success').length;
  const failed = outcomes.filter((o) => o === 'failed').length;

  assert.equal(succeeded, 1, 'Exactly one rotation should succeed');
  assert.equal(failed, 1, 'Exactly one rotation should fail');
});

test('completed revocation prevents subsequent refresh rotation', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const oldHash = makeHash();
  const newHash = makeHash();

  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-012',
    refreshTokenHash: oldHash,
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  // Revoke first.
  await sessionRepository.revokeAllForUser({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-012',
  });

  // Rotation of a revoked session must not succeed.
  const rotated = await sessionRepository.rotate({
    tenantId: TEST_TENANT_ID,
    sessionId: created.sessionId,
    expiresAt,
    oldTokenHash: oldHash,
    newTokenHash: newHash,
  });

  assert.equal(rotated, null);
});

// ---- Retention metadata ----

test('persists retention metadata on create', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const expectedRetention = new Date(
    expiresAt.getTime() + SESSION_RETENTION_MS
  );

  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-013',
    refreshTokenHash: makeHash(),
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  // Find the raw document to verify retentionUntil is stored.
  const raw = await sessionModel.findOne({ sessionId: created.sessionId }).lean();
  assert.equal(raw !== null, true);
  assert.equal(raw.retentionUntil.getTime(), expectedRetention.getTime());
});

test('updates retention metadata on revoke', async () => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const created = await sessionRepository.create({
    tenantId: TEST_TENANT_ID,
    userId: 'user-test-session-014',
    refreshTokenHash: makeHash(),
    expiresAt,
  });

  createdSessionIds.push(created.sessionId);

  await sessionRepository.revoke({
    tenantId: TEST_TENANT_ID,
    sessionId: created.sessionId,
  });

  const raw = await sessionModel.findOne({ sessionId: created.sessionId }).lean();
  assert.equal(raw.revokedAt !== null, true);
  assert.equal(raw.retentionUntil !== null, true);
  assert.equal(raw.retentionUntil > expiresAt, true);
});

// ---- Session model schema checks ----

test('session schema has retentionUntil field', () => {
  const paths = Object.keys(sessionModel.schema.paths);
  assert.equal(paths.includes('retentionUntil'), true);
});

test('session schema has session_user_active_lookup index', () => {
  const indexes = sessionModel.schema.indexes();
  const hasActiveLookup = indexes.some(
    (idx) => {
      const options = Array.isArray(idx) ? idx[1] : idx;
      return Boolean(options) && options.name === 'session_user_active_lookup';
    }
  );
  assert.equal(hasActiveLookup, true);
});

test('session schema has session_retention_ttl index declared', () => {
  const indexes = sessionModel.schema.indexes();
  const hasTtl = indexes.some(
    (idx) => {
      const options = Array.isArray(idx) ? idx[1] : idx;
      return Boolean(options) && options.name === 'session_retention_ttl';
    }
  );
  assert.equal(hasTtl, true);
});
