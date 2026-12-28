'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { createAuthStorage } = require('../src/modules/auth/storage-adapter');
const { createDatabaseHooks } = require('../src/tenant-integration');
const { loadBackendConfig } = require('../src/config/runtime');

const key = () => randomBytes(32).toString('base64url');
const config = loadBackendConfig({
  NODE_ENV: 'production', PORT: '5000', CLIENT_URL: 'https://client.example',
  MONGO_URI: 'mongodb://registry.example', MONGO_DB_NAME: 'registry',
  AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key(),
});
const tenantId = 'a'.repeat(24);
const scope = { tenantId };
const definitions = ['Session', 'Membership'].map(name => ({ name, schema: {} }));

// Public package contract fixture. No database sockets or real transactions.
function fixture() {
  const calls = [];
  const record = { id: tenantId, status: 'active', _internal: { database: 'private_acme' } };
  let account;
  let membership;
  let row;
  let digest;
  const models = { Session: {}, Membership: {} };
  const master = {
    tenantRepository: { findBySlug: () => null, findById(query) {
      assert.deepEqual(query, scope);
      return record;
    } },
    tenantBrandingRepository: { findByTenantId: () => null },
    identityRepository: {
      findByEmail: () => account, findById: () => account,
      create: data => (account = { id: 'u', ...data, status: 'active' }),
    },
  };
  const members = {
    findByUserId: () => membership,
    create: data => (membership = { ...data, status: 'active' }),
  };
  const sessions = {
    create({ refreshTokenHash, ...data }) {
      digest = refreshTokenHash;
      return (row = { ...data, sessionId: 's', revokedAt: null });
    },
    findById: () => row,
    findByRefreshTokenHash: args => digest === args.refreshTokenHash ? row : null,
    rotate({ oldTokenHash, newTokenHash }) {
      if (digest !== oldTokenHash || row.revokedAt || row.expiresAt <= new Date()) return null;
      digest = newTokenHash;
      return row;
    },
    revoke() { digest = null; return (row = { ...row, revokedAt: new Date() }); },
  };
  const provider = {
    getTenantModels(tenant) { assert.equal(tenant, record); calls.push('models'); return models; },
    closeAll() { calls.push('close tenants'); },
  };
  const database = {
    authModelDefinitions: definitions,
    createMasterDatabaseProvider() { calls.push('master'); return master; },
    createTenantModelRegistry({ modelDefinitions }) { assert.deepEqual(modelDefinitions, definitions); return {}; },
    createTenantConnectionManager() { calls.push('manager'); return {}; },
    createTenantDatabaseProvider() { calls.push('provider'); return provider; },
    closeMasterDatabase() { calls.push('close master'); },
    createMembershipRepository(args) {
      assert.deepEqual(args, { ...scope, Membership: models.Membership });
      return members;
    },
    createSessionRepository(args) {
      assert.deepEqual(args, { ...scope, Session: models.Session });
      return sessions;
    },
    withRegistration(args, write) {
      assert.equal(args.identityRepository, master.identityRepository);
      assert.equal(args.Membership, models.Membership);
      return write({ identityRepository: master.identityRepository, membershipRepository: members });
    },
  };
  return { database, master, provider, masterName: 'registry', calls, record, models, sessions };
}

test('default hybrid adapter composes one container and supports the complete service flow with doubles', async () => {
  const { database, calls } = fixture();
  const hooks = createDatabaseHooks(database, config, definitions, undefined, ({ name }) => ({ allowed: true, name }),
    assert.fail); // Auth-only exercise must never consult RBAC storage.
  const container = hooks.buildContainer({ masterConnection: {} });
  assert.throws(() => hooks.buildContainer({ masterConnection: {} }));
  assert.deepEqual(calls, ['master', 'manager', 'provider']);
  const auth = container.authService;
  const credentials = { tenantId, email: 'member@example.org', password: key() };
  const { user } = await auth.registerUser({ ...credentials, name: 'Member' });
  const login = await auth.login(credentials);
  const refreshed = await auth.refreshSession({ tenantId, refreshToken: login.refreshToken });
  const principal = await auth.authenticateAccessToken({ tenantId, accessToken: refreshed.accessToken });
  assert.equal(principal.userId, user.id);
  assert.doesNotMatch(JSON.stringify({ principal, user }), /private_acme|passwordHash|_internal/);
  await auth.logoutSession({ tenantId, userId: user.id, sessionId: principal.sessionId });
  await assert.rejects(auth.authenticateAccessToken({ tenantId, accessToken: login.accessToken }));
  await Promise.all([hooks.closeTenantConnections(), hooks.closeTenantConnections()]);
  await Promise.all([hooks.closeDatabase(), hooks.closeDatabase()]);
  assert.deepEqual(calls.slice(-2), ['close tenants', 'close master']);
});

test('missing hybrid exports or trusted ID lookup stop composition', () => {
  for (const key of ['withRegistration', 'createMembershipRepository', 'createSessionRepository']) {
    const data = fixture();
    delete data.database[key];
    assert.throws(() => createAuthStorage(data), { internalMessage: 'Missing method ' + key });
  }
  const data = fixture();
  delete data.master.tenantRepository.findById;
  const hooks = createDatabaseHooks(data.database, config, definitions);
  assert.throws(() => hooks.buildContainer({ masterConnection: {} }),
    { code: 'AUTH_CONFIGURATION_ERROR', internalMessage: 'Missing method findById' });
});

test('resolver refuses foreign, suspended, reserved or malformed assignments before model access', async () => {
  for (const patch of [{ id: 'globex' }, { status: 'suspended' }, { _internal: null },
    ...['registry', 'ADMIN', 'local', 'config', '../other'].map(database => ({ _internal: { database } }))]) {
    const data = fixture();
    Object.assign(data.record, patch);
    await assert.rejects(createAuthStorage(data).sessionRepositoryProvider(scope));
    assert.deepEqual(data.calls, []);
  }
});

test('rejects missing tenant models, incomplete scoped repositories and foreign calls', async () => {
  const data = fixture();
  const adapter = createAuthStorage(data);
  const sessions = await adapter.sessionRepositoryProvider(scope);
  assert.throws(() => sessions.findById({ tenantId: 'globex', sessionId: 's' }), { code: 'AUTH_TENANT_MISMATCH' });
  delete data.sessions.rotate;
  await assert.rejects(adapter.sessionRepositoryProvider(scope), { internalMessage: 'Missing method rotate' });
  delete data.models.Membership;
  await assert.rejects(adapter.membershipRepositoryProvider(scope), { code: 'AUTH_CONFIGURATION_ERROR' });
});

test('scoped repositories reject explicitly conflicting tenant IDs before dispatch', async () => {
  const { createRepositories } = require('../src/modules/auth/repositories');
  const options = fixture();
  const storage = createAuthStorage(options);
  const repositories = createRepositories(storage);
  const members = await repositories.memberships(tenantId);
  const sessions = await repositories.sessions(tenantId);
  await assert.rejects(members.findByUserId({ tenantId: 'other', userId: 'u' }), { code: 'AUTH_TENANT_MISMATCH' });
  await assert.rejects(sessions.findById({ tenantId: 'other', sessionId: 's' }), { code: 'AUTH_TENANT_MISMATCH' });
});

test('optional bulk adapter binds the tenant and validates counts separately from session records', async () => {
  const { createRepositories } = require('../src/modules/auth/repositories');
  const source = fixture();
  const storage = createAuthStorage(source);
  const repositories = createRepositories(storage);
  assert.equal((await repositories.sessions(tenantId)).revokeAllForUser, undefined);
  let result;
  let calls = 0;
  source.sessions.revokeAllForUser = args => {
    calls++;
    assert.deepEqual(args, { tenantId, userId: 'u' });
    return result;
  };
  const sessions = await repositories.sessions(tenantId);
  const bulk = () => sessions.revokeAllForUser({ userId: 'u' });
  await assert.rejects(sessions.revokeAllForUser({ userId: 'u', tenantId: 'other' }), { code: 'AUTH_TENANT_MISMATCH' });
  assert.equal(calls, 0);
  for (const extra of [{ tenantId }, { sessionId: 's' }]) {
    await assert.rejects(sessions.revokeAllForUser({ userId: 'u', ...extra }));
  }
  assert.equal(calls, 0);
  const valid = { tenantId, userId: 'u', revokedCount: 0 };
  for (result of [null, {}, { ...valid, tenantId: 'other' }, { ...valid, userId: 'other' },
    { ...valid, acknowledged: false }, { ...valid, revokedCount: 2 ** 53 }, { ...valid, revokedCount: -1 }, { ...valid, revokedCount: 1.5 }, { ...valid, privateData: true }]) {
    await assert.rejects(bulk(), { code: 'AUTH_REPOSITORY_FAILURE' });
  }
  result = valid;
  assert.equal(await bulk(), 0);
});

test('session adapter leaves retention deadlines entirely to the database', async () => {
  const { createRepositories } = require('../src/modules/auth/repositories');
  const source = fixture();
  const expiresAt = new Date(Date.now() + 100000);
  const revokedAt = new Date();
  source.sessions.revoke = args => {
    assert.deepEqual(args, { tenantId, sessionId: 's' });
    return { ...args, userId: 'u', expiresAt, revokedAt, retentionUntil: new Date(Date.now() + 90 * 86400000) };
  };
  const sessions = await createRepositories(createAuthStorage(source)).sessions(tenantId);
  assert.deepEqual(await sessions.revoke({ sessionId: 's' }), { tenantId, sessionId: 's', userId: 'u', expiresAt, revokedAt });
});
