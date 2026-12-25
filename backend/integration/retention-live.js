'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { createRequire } = require('node:module');
const mongoose = createRequire(require.resolve('../../database/package.json'))('mongoose');
const { createSessionModel } = require('../../database/src/models/session.model');
const { createSessionRepository } = require('../../database/src/repositories/session.repository');
const { sessionDeadline } = require('../src/modules/auth/retention');

test('MongoDB session rotation, immutable revocation deadline and eventual TTL', async t => {
  const uri = process.env.TENANTOS_TEST_MONGODB_URI;
  assert.equal(uri, 'mongodb://127.0.0.1:27018');
  const hash = () => randomBytes(32).toString('hex');
  const dbName = 'retention_it_' + hash().slice(0, 24);
  const db = mongoose.createConnection(uri, { dbName });
  t.after(async () => {
    try {
      if (db.readyState === 1 && db.name === dbName) await db.dropDatabase();
    } finally { await db.close(); }
  });
  await db.asPromise();
  const Session = createSessionModel(db);
  await Session.init();
  const index = (await Session.listIndexes()).find(i => i.name === 'session_retention_ttl');
  assert.deepEqual(index.key, { retentionUntil: 1 });
  assert.equal(index.expireAfterSeconds, 0);
  const tenantId = 'acme';
  const repo = createSessionRepository({ Session, tenantId });
  const expiresAt = new Date(Date.now() + 86400000);
  const oldTokenHash = hash();
  const create = refreshTokenHash => repo.create({ tenantId, userId: 'u', refreshTokenHash, expiresAt });
  const active = await create(hash());
  const { sessionId } = await create(oldTokenHash);
  const read = () => Session.findOne({ sessionId }).lean();
  await repo.rotate({ tenantId, sessionId, oldTokenHash, newTokenHash: hash(), expiresAt });
  const rotated = await read();
  assert.deepEqual(rotated.retentionUntil, sessionDeadline({ expiresAt, revokedAt: null }));
  const scope = { tenantId, sessionId };
  await repo.revoke(scope);
  const revoked = await read();
  assert.ok(revoked.revokedAt instanceof Date);
  assert.deepEqual(revoked.retentionUntil, sessionDeadline({ expiresAt, revokedAt: revoked.revokedAt }));
  assert.equal(await repo.revoke(scope), null);
  assert.deepEqual((await read()).revokedAt, revoked.revokedAt);
  const past = new Date(Date.now() - 100 * 86400000);
  for (const revokedAt of [null, past]) {
    const row = { expiresAt: new Date(+past + 86400000), revokedAt };
    await Session.create({ ...row, userId: 'old', refreshTokenHash: hash(), retentionUntil: sessionDeadline(row) });
  }
  const end = Date.now() + 125000;
  while (await Session.exists({ userId: 'old' }) && Date.now() < end) await delay(500);
  assert.equal(await Session.countDocuments({ userId: 'old' }), 0);
  assert.ok(await Session.exists({ sessionId: active.sessionId }));
  assert.deepEqual((await read()).retentionUntil, revoked.retentionUntil);
});

test('provider repairs legacy deadlines once and preserves validity on reopen', async t => {
  const uri = process.env.TENANTOS_TEST_MONGODB_URI;
  assert.equal(uri, 'mongodb://127.0.0.1:27018');
  const db = require('../../database/src');
  const name = 'migration_' + randomBytes(10).toString('hex');
  const seed = await mongoose.createConnection(uri, { dbName: name, autoIndex: false }).asPromise();
  t.after(async () => {
    try { if (seed.name === name) await seed.dropDatabase(); }
    finally { await seed.close(); }
  });
  const collection = createSessionModel(seed).collection;
  const day = offset => new Date(Date.now() + offset * 86400000);
  const rows = [
    { expiresAt: day(1), revokedAt: null },
    { expiresAt: day(2), revokedAt: day(-1), retentionUntil: day(29) },
    { expiresAt: day(100), revokedAt: day(-1) },
    { expiresAt: day(2), revokedAt: day(-1), retentionUntil: day(150) },
  ].map((row, i) => ({ ...row, sessionId: String(i), userId: 'u',
    refreshTokenHash: randomBytes(32).toString('hex') }));
  await collection.insertMany(rows);
  const expected = rows.map(row => ({ ...row, retentionUntil: sessionDeadline(row) }));
  for (let pass = 0; pass < 2; pass++) {
    const provider = db.createTenantDatabaseProvider({
      connectionManager: db.createTenantConnectionManager({ uri }),
      modelRegistry: db.createTenantAuthModelRegistry(),
    });
    try {
      await provider.getTenantModels({ id: 'acme', status: 'active', _internal: { database: name } });
      const actual = await collection.find().sort({ sessionId: 1 }).toArray();
      assert.ok(require('node:util').isDeepStrictEqual(actual, expected), 'Unexpected migrated session state');
    } finally { await provider.closeAll(); }
  }
});
