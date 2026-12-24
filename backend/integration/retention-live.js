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
  assert.deepEqual(rotated.retentionUntil, sessionDeadline(rotated));
  const scope = { tenantId, sessionId };
  await repo.revoke(scope);
  const revoked = await read();
  assert.ok(revoked.revokedAt instanceof Date);
  assert.deepEqual(revoked.retentionUntil, sessionDeadline(revoked));
  assert.equal(await repo.revoke(scope), null);
  assert.deepEqual((await read()).revokedAt, revoked.revokedAt);
  const past = new Date(Date.now() - 31 * 86400000);
  for (const revokedAt of [null, past]) {
    const row = { expiresAt: revokedAt ? expiresAt : past, revokedAt };
    await Session.create({ ...row, userId: 'old', refreshTokenHash: hash(), retentionUntil: sessionDeadline(row) });
  }
  const end = Date.now() + 125000;
  while (await Session.exists({ userId: 'old' }) && Date.now() < end) await delay(500);
  assert.equal(await Session.countDocuments({ userId: 'old' }), 0);
  assert.ok(await Session.exists({ sessionId: active.sessionId }));
  assert.deepEqual((await read()).retentionUntil, revoked.retentionUntil);
});
