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

const dbName = getTestDatabaseName();
assert.equal(
  dbName.startsWith(TEST_DATABASE_PREFIX),
  true,
  'Test database name must start with tenantos_test_ prefix'
);

const RUN_SUFFIX = `${Date.now().toString(36)}-${process.pid}`;
let seq = 0;
function makeTenantId(label) {
  return `tenant-test-isolation-${RUN_SUFFIX}-${label}-${++seq}`;
}

function makeTenant(label) {
  const id = makeTenantId(label);
  return {
    id,
    slug: `iso-${label}`,
    status: 'active',
    _internal: {
      database: `tenantos_test_t${seq}`,
    },
  };
}

let hashSeq = 0;
function makeHash() {
  return (++hashSeq).toString(16).padStart(64, '0');
}

function makeExpiresAt() {
  return new Date(Date.now() + 60 * 60 * 1000);
}

function makeRetentionUntil(expiresAt) {
  return new Date(expiresAt.getTime() + 30 * 24 * 60 * 60 * 1000);
}

let testDbConnection;
let tenantConnectionManager;
let tenantDatabaseProvider;
const cleanupEntries = [];

test.before(async () => {
  const ctx = await setupTestDatabase();
  testDbConnection = ctx.mongooseConnection;
  tenantConnectionManager = ctx.tenantConnectionManager;
  tenantDatabaseProvider = ctx.tenantDatabaseProvider;
});

test.after(async () => {
  for (const entry of cleanupEntries) {
    try {
      await entry.sessionModel.deleteMany({ sessionId: entry.sessionId });
    } catch {
    }
  }

  await teardownTestDatabase();

  if (!isCleanupComplete()) {
    throw new Error(`Test cleanup incomplete: ${getCleanupError() || 'unknown error'}`);
  }
});

async function setupTenant(tenant) {
  const models = await tenantDatabaseProvider.getTenantModels(tenant);
  const sessionModel = models.Session;
  const repo = createSessionRepository({ Session: sessionModel, tenantId: tenant.id });
  const cleanup = async () => {
    await tenantDatabaseProvider.closeTenant(tenant.id);
  };
  return { tenant, sessionModel, repo, cleanup };
}

async function createSessionViaModel(sessionModel, { sessionId, userId, refreshTokenHash, expiresAt }) {
  const session = await sessionModel.create({
    sessionId,
    userId,
    refreshTokenHash,
    expiresAt,
    revokedAt: null,
    retentionUntil: makeRetentionUntil(expiresAt),
  });
  cleanupEntries.push({ sessionModel, sessionId });
  return session;
}

test('different tenants resolve to different database connections', async () => {
  const tenantA = makeTenant('conn-a');
  const tenantB = makeTenant('conn-b');

  const modelsA = await tenantDatabaseProvider.getTenantModels(tenantA);
  const modelsB = await tenantDatabaseProvider.getTenantModels(tenantB);

  assert.notEqual(modelsA.Session.db.name, modelsB.Session.db.name);
  assert.equal(modelsA.Session.db.name, tenantA._internal.database);
  assert.equal(modelsB.Session.db.name, tenantB._internal.database);
});

test('repeated access to same tenant uses cached connection', async () => {
  const tenantA = makeTenant('cache-a');

  const modelsA1 = await tenantDatabaseProvider.getTenantModels(tenantA);
  const modelsA2 = await tenantDatabaseProvider.getTenantModels(tenantA);

  assert.equal(modelsA1.Session.db.name, modelsA2.Session.db.name);
  assert.equal(modelsA1.Session, modelsA2.Session);
});

test('concurrent connection requests for same tenant share one connection', async () => {
  const tenantA = makeTenant('concurrent-a');

  const [modelsA1, modelsA2] = await Promise.all([
    tenantDatabaseProvider.getTenantModels(tenantA),
    tenantDatabaseProvider.getTenantModels(tenantA),
  ]);

  assert.equal(modelsA1.Session.db.name, modelsA2.Session.db.name);
});

test('tenant connection cleanup closes and allows reconnection', async () => {
  const tenantA = makeTenant('cleanup-a');
  const { cleanup } = await setupTenant(tenantA);

  const modelsA1 = await tenantDatabaseProvider.getTenantModels(tenantA);
  const dbNameValue = modelsA1.Session.db.name;

  await tenantDatabaseProvider.closeTenant(tenantA.id);

  const modelsA2 = await tenantDatabaseProvider.getTenantModels(tenantA);
  assert.equal(modelsA2.Session.db.name, dbNameValue);

  await cleanup();
});

test('identical session identifiers are isolated across tenants', async () => {
  const tenantA = makeTenant('ident-a');
  const tenantB = makeTenant('ident-b');
  const { sessionModel: modelA, repo: repoA, cleanup: cleanupA } = await setupTenant(tenantA);
  const { sessionModel: modelB, repo: repoB, cleanup: cleanupB } = await setupTenant(tenantB);

  try {
    const expiresAt = makeExpiresAt();
    const sharedUserId = 'shared-user-123';
    const sharedSessionId = 'shared-session-123';
    const hashA = makeHash();
    const hashB = makeHash();

    await createSessionViaModel(modelA, {
      sessionId: sharedSessionId,
      userId: sharedUserId,
      refreshTokenHash: hashA,
      expiresAt,
    });

    await createSessionViaModel(modelB, {
      sessionId: sharedSessionId,
      userId: sharedUserId,
      refreshTokenHash: hashB,
      expiresAt,
    });

    const foundA = await repoA.findById({ tenantId: tenantA.id, sessionId: sharedSessionId });
    assert.equal(foundA.sessionId, sharedSessionId);
    assert.equal(foundA.userId, sharedUserId);

    const foundB = await repoB.findById({ tenantId: tenantB.id, sessionId: sharedSessionId });
    assert.equal(foundB.sessionId, sharedSessionId);
    assert.equal(foundB.userId, sharedUserId);
  } finally {
    await cleanupA();
    await cleanupB();
  }
});

test('tenant cannot retrieve other tenant session by id', async () => {
  const tenantA = makeTenant('retrieve-a');
  const tenantB = makeTenant('retrieve-b');
  const { sessionModel: modelA, repo: repoA, cleanup: cleanupA } = await setupTenant(tenantA);
  const { sessionModel: modelB, repo: repoB, cleanup: cleanupB } = await setupTenant(tenantB);

  try {
    const expiresAt = makeExpiresAt();

    await createSessionViaModel(modelA, {
      sessionId: 'session-a-only',
      userId: 'user-a',
      refreshTokenHash: makeHash(),
      expiresAt,
    });

    await createSessionViaModel(modelB, {
      sessionId: 'session-b-only',
      userId: 'user-b',
      refreshTokenHash: makeHash(),
      expiresAt,
    });

    const crossA = await repoA.findById({ tenantId: tenantA.id, sessionId: 'session-b-only' });
    assert.equal(crossA, null);

    const crossB = await repoB.findById({ tenantId: tenantB.id, sessionId: 'session-a-only' });
    assert.equal(crossB, null);

    const ownA = await repoA.findById({ tenantId: tenantA.id, sessionId: 'session-a-only' });
    assert.equal(ownA.sessionId, 'session-a-only');

    const ownB = await repoB.findById({ tenantId: tenantB.id, sessionId: 'session-b-only' });
    assert.equal(ownB.sessionId, 'session-b-only');
  } finally {
    await cleanupA();
    await cleanupB();
  }
});

test('cross-tenant revocation isolation', async () => {
  const tenantA = makeTenant('revoke-a');
  const tenantB = makeTenant('revoke-b');
  const { sessionModel: modelA, repo: repoA, cleanup: cleanupA } = await setupTenant(tenantA);
  const { sessionModel: modelB, repo: repoB, cleanup: cleanupB } = await setupTenant(tenantB);

  try {
    const expiresAt = makeExpiresAt();

    await createSessionViaModel(modelA, {
      sessionId: 'session-a-revoke',
      userId: 'user-revoke-a',
      refreshTokenHash: makeHash(),
      expiresAt,
    });

    await createSessionViaModel(modelB, {
      sessionId: 'session-b-revoke',
      userId: 'user-revoke-b',
      refreshTokenHash: makeHash(),
      expiresAt,
    });

    const revokedA = await repoA.revoke({ tenantId: tenantA.id, sessionId: 'session-a-revoke' });
    assert.equal(revokedA.sessionId, 'session-a-revoke');
    assert.equal(revokedA.revokedAt !== null, true);

    const ownB = await repoB.findById({ tenantId: tenantB.id, sessionId: 'session-b-revoke' });
    assert.equal(ownB.revokedAt, null);

    await repoA.revokeAllForUser({ tenantId: tenantA.id, userId: 'user-revoke-a' });

    const ownB2 = await repoB.findById({ tenantId: tenantB.id, sessionId: 'session-b-revoke' });
    assert.equal(ownB2.revokedAt, null);
  } finally {
    await cleanupA();
    await cleanupB();
  }
});

test('cross-tenant rotate does not affect other tenant', async () => {
  const tenantA = makeTenant('rotate-a');
  const tenantB = makeTenant('rotate-b');
  const { sessionModel: modelA, repo: repoA, cleanup: cleanupA } = await setupTenant(tenantA);
  const { sessionModel: modelB, repo: repoB, cleanup: cleanupB } = await setupTenant(tenantB);

  try {
    const expiresAt = makeExpiresAt();

    const sessionA = await createSessionViaModel(modelA, {
      sessionId: 'session-a-rotate',
      userId: 'user-rotate-a',
      refreshTokenHash: makeHash(),
      expiresAt,
    });

    const sessionB = await createSessionViaModel(modelB, {
      sessionId: 'session-b-rotate',
      userId: 'user-rotate-b',
      refreshTokenHash: makeHash(),
      expiresAt,
    });

    const newHash = makeHash();

    const rotated = await repoA.rotate({
      tenantId: tenantA.id,
      sessionId: 'session-a-rotate',
      expiresAt,
      oldTokenHash: sessionA.refreshTokenHash,
      newTokenHash: newHash,
    });

    assert.equal(rotated.sessionId, 'session-a-rotate');

    const rawB = await modelB.findOne({ sessionId: 'session-b-rotate' }).lean();
    assert.equal(rawB.refreshTokenHash, sessionB.refreshTokenHash);
  } finally {
    await cleanupA();
    await cleanupB();
  }
});

test('cross-tenant delete does not affect other tenant', async () => {
  const tenantA = makeTenant('delete-a');
  const tenantB = makeTenant('delete-b');
  const { sessionModel: modelA, cleanup: cleanupA } = await setupTenant(tenantA);
  const { sessionModel: modelB, cleanup: cleanupB } = await setupTenant(tenantB);

  try {
    const expiresAt = makeExpiresAt();

    await createSessionViaModel(modelA, {
      sessionId: 'session-a-delete',
      userId: 'user-delete-a',
      refreshTokenHash: makeHash(),
      expiresAt,
    });

    await createSessionViaModel(modelB, {
      sessionId: 'session-b-delete',
      userId: 'user-delete-b',
      refreshTokenHash: makeHash(),
      expiresAt,
    });

    await modelA.deleteMany({ sessionId: 'session-a-delete' });

    const rawB = await modelB.findOne({ sessionId: 'session-b-delete' }).lean();
    assert.equal(rawB !== null, true);
    assert.equal(rawB.sessionId, 'session-b-delete');
  } finally {
    await cleanupA();
    await cleanupB();
  }
});

test('unknown or invalid tenant ID is rejected by provider', async () => {
  await assert.rejects(
    tenantDatabaseProvider.getTenantModels({
      id: '',
      slug: 'bad',
      status: 'active',
      _internal: { database: 'tenantos_test_bad' },
    }),
    /A valid tenant ID is required/
  );
});

test('close all tenant connections shuts down all tenants', async () => {
  const tenantA = makeTenant('closeall-a');
  const tenantB = makeTenant('closeall-b');
  const { cleanup: cleanupA } = await setupTenant(tenantA);
  const { cleanup: cleanupB } = await setupTenant(tenantB);

  try {
    await tenantDatabaseProvider.closeAll();
  } finally {
    try {
      await cleanupA();
    } catch {
    }
    try {
      await cleanupB();
    } catch {
    }
  }
});
