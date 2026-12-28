'use strict';

// Rojin's actual factories, schemas and Mongoose queries. Only driver operations are simulated.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { createRequire } = require('node:module');
const database = require('../../database/src');
const mongoose = createRequire(require.resolve('../../database/package.json'))('mongoose');
const { createAuthStorage } = require('../src/modules/auth/storage-adapter');
const { composeAuth } = require('../src/modules/auth');
const { loadAuthConfig } = require('../src/config/runtime');
const { createPasswordService } = require('../src/modules/auth/password');

const key = () => randomBytes(32).toString('base64url');

function setup(t) {
  const master = database.createMasterDatabaseProvider({ masterConnection: mongoose.createConnection() });
  const connection = mongoose.createConnection();
  const registry = database.createTenantAuthModelRegistry();
  const { Session, Membership } = registry.getModels(connection);
  const tenant = { _id: new mongoose.Types.ObjectId(), status: 'active', _internal: { database: 'private_acme' } };
  const tenantId = String(tenant._id);
  const state = { tenant };
  const provider = database.createTenantDatabaseProvider({
    modelRegistry: registry,
    connectionManager: {
      closeTenantConnection() {}, closeAllTenantConnections() {}, stopAcceptingNewConnections() {},
      async getTenantConnection(record) {
        assert.equal(record.id, tenantId);
        assert.equal(record._internal.database, 'private_acme');
        return connection;
      },
    },
  });
  const options = { database, master, provider, masterName: 'registry',
    registrationPolicy: () => ({ allowed: true, name: 'Approved' }) };
  const storage = createAuthStorage(options);
  const auth = composeAuth(storage, loadAuthConfig({ AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key() }));
  const mock = (Model, method, operation) => t.mock.method(Model.collection, method, operation);
  mock(Session, 'updateMany', async () => ({ modifiedCount: 0 }));
  for (const model of [Session, Membership]) mock(model, 'createIndex', async () => 'index');
  mock(master.Tenant, 'findOne', async query => String(query._id) === tenantId ? state.tenant : null);
  for (const [Model, field] of [[master.Identity, 'identity'], [Membership, 'member'], [Session, 'session']]) {
    mock(Model, 'insertOne', async doc => {
      if (state[field]) throw Object.assign(new Error('duplicate'), { code: 11000 });
      state[field] = { ...doc };
      return { insertedId: doc._id };
    });
    mock(Model, 'findOne', async query => {
      if (state.offline) throw new Error('private driver failure');
      const row = state[field];
      return row && Object.entries(query).every(([k, v]) => String(row[k]) === String(v)) ? { ...row } : null;
    });
  }
  mock(Session, 'findOneAndUpdate', async (filter, update, settings) => {
    const row = state.session;
    assert.equal(settings.returnDocument, 'after');
    assert.equal(filter.revokedAt, null);
    assert.equal(filter.sessionId, row.sessionId);
    if (filter.refreshTokenHash) {
      assert.deepEqual(filter.$and[0], { expiresAt: row.expiresAt });
      assert.ok(filter.$and[1].expiresAt.$gt instanceof Date);
      if (state.lose || row.refreshTokenHash !== filter.refreshTokenHash ||
          row.expiresAt <= filter.$and[1].expiresAt.$gt) return null;
    } else {
      assert.ok(filter.expiresAt.$gt instanceof Date);
    }
    if (row.revokedAt !== null) return null;
    if (filter.refreshTokenHash) {
      Object.assign(row, update.$set);
    } else {
      assert.ok(Array.isArray(update));
      assert.deepEqual(update[0].$set.revokedAt, filter.expiresAt.$gt);
      const { buildSessionRetentionExpression } = require('../../database/src/models/session.model');
      assert.deepEqual(update[1].$set.retentionUntil, buildSessionRetentionExpression());
      row.revokedAt = update[0].$set.revokedAt;
      row.retentionUntil = require('../src/modules/auth/retention').sessionDeadline(row);
    }
    return { ...row };
  });
  return { state, storage, options, auth, tenantId };
}

test('real provider and adapter reject incomplete dependencies, missing/suspended tenants and malformed assignments', async t => {
  const { options, storage, state, tenantId } = setup(t);
  assert.throws(() => createAuthStorage({ ...options, master: {} }), { code: 'AUTH_CONFIGURATION_ERROR' });
  assert.throws(() => createAuthStorage({ ...options, database: { ...database, createSessionRepository: null } }),
    { code: 'AUTH_CONFIGURATION_ERROR' });
  const scope = { tenantId };
  await assert.rejects(storage.sessionRepositoryProvider({ tenantId: 'b'.repeat(24) }), { code: 'AUTH_TENANT_MISMATCH' });
  state.tenant.status = 'suspended';
  await assert.rejects(storage.membershipRepositoryProvider(scope), { code: 'AUTH_TENANT_MISMATCH' });
  state.tenant.status = 'active';
  state.tenant._internal.database = 'registry';
  await assert.rejects(storage.membershipRepositoryProvider(scope), { code: 'AUTH_REPOSITORY_FAILURE' });
});

test('real repositories project private credentials only for login, reject duplicates and enforce CAS', async t => {
  const { state, auth, storage, tenantId } = setup(t);
  const credentials = { tenantId, email: 'user@example.org', password: key() };
  await assert.rejects(auth.registerUser(credentials), { code: 'AUTH_CONFIGURATION_ERROR' });
  assert.equal(state.identity, undefined);
  assert.equal(state.member, undefined);
  const passwordHash = await createPasswordService().hash(credentials.password);
  const identity = { email: credentials.email, name: 'Account', passwordHash };
  const { id: userId } = await storage.identityRepository.create(identity);
  await assert.rejects(storage.identityRepository.create(identity), { code: 'DUPLICATE' });
  assert.equal((await storage.identityRepository.findByEmail({ email: identity.email })).passwordHash, passwordHash);
  assert.ok(!Object.hasOwn(await storage.identityRepository.findById({ userId }), 'passwordHash'));
  const members = await storage.membershipRepositoryProvider({ tenantId });
  const member = { tenantId, userId, role: 'member' };
  await members.create(member);
  await assert.rejects(members.create(member), { code: 'DUPLICATE' });
  assert.throws(() => members.findByUserId({ tenantId: 'other', userId }), { code: 'AUTH_TENANT_MISMATCH' });
  const login = await auth.login(credentials);
  assert.deepEqual(login.user, { id: userId, email: identity.email, role: 'member' });
  const { sessionId, expiresAt } = state.session;
  const sessions = await storage.sessionRepositoryProvider({ tenantId });
  assert.deepEqual(await sessions.findById({ tenantId, sessionId }),
    { tenantId, userId, sessionId, expiresAt, revokedAt: null });
  const refresh = () => auth.refreshSession({ tenantId, refreshToken: login.refreshToken });
  state.lose = true;
  await assert.rejects(refresh(), { code: 'AUTH_SESSION_INVALID' });
  state.lose = false;
  const results = await Promise.allSettled([refresh(), refresh()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  await assert.rejects(refresh(), { code: 'AUTH_SESSION_INVALID' });
  const verify = () => auth.authenticateAccessToken({ tenantId, accessToken: login.accessToken });
  state.member.role = 'editor';
  assert.equal((await verify()).role, 'editor');
  state.session.userId = undefined;
  await assert.rejects(verify(), { code: 'AUTH_REPOSITORY_FAILURE' });
  state.session.userId = userId;
  state.offline = true;
  await assert.rejects(verify(), error => error.statusCode === 503 && !JSON.stringify(error).includes('private'));
  state.offline = false;
  await auth.logoutSession({ tenantId, userId, sessionId });
  await assert.rejects(verify(), { code: 'AUTH_SESSION_REVOKED' });
});
