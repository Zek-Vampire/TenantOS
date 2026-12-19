'use strict';

// Dedicated local test server only. Each run creates isolated, randomly named DBs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const database = require('../../database/src');
const { createPasswordService } = require('../src/modules/auth/password');
const { start } = require('../src/start');

const uri = process.env.TENANTOS_TEST_MONGODB_URI;
assert.equal(uri === 'mongodb://127.0.0.1:27018', true, 'Dedicated MongoDB on 127.0.0.1:27018 required');
const key = () => randomBytes(32).toString('base64url');
const prefix = 'auth_it_' + randomBytes(10).toString('hex');
Object.assign(process.env, {
  NODE_ENV: 'production', PORT: '5000', CLIENT_URL: 'https://tenantos.example',
  ROOT_DOMAIN: 'tenantos.example', RESERVED_SUBDOMAINS: 'www,api,admin,app',
  MONGO_URI: uri, MONGO_DB_NAME: prefix, AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key(),
});
const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { registryTenantResolution } = require('../src/middleware/tenant-resolution.middleware');
const { authenticate } = require('../src/middleware/auth.middleware');
const { requireRole } = require('../src/middleware/authorization.middleware');

test('live hybrid authentication through canonical startup', async t => {
  // Bind an ephemeral loopback port without replacing the HTTP server or lifecycle.
  const listen = app.listen.bind(app);
  t.mock.method(app, 'listen', () => listen(0, '127.0.0.1'));
  const lifecycle = start({ registrationPolicy: () => ({ allowed: true, name: 'Fixture' }) });
  const connections = new Set();
  t.after(async () => {
    try {
      for (const db of connections) {
        assert.ok([prefix, prefix + '_acme', prefix + '_globex'].includes(db.name));
        await db.dropDatabase();
      }
    } finally {
      await lifecycle.shutdown();
      assert.equal(appRuntime.getReadiness().ready, false);
      for (const db of connections) assert.equal(db.readyState, 0);
    }
  });
  const server = lifecycle.getServer();
  if (!server.listening) await once(server, 'listening');
  assert.deepEqual(await lifecycle.getInitialization(), { ready: true });
  const master = database.getMasterConnection();
  connections.add(master);
  const { Tenant, Identity } = master.models;
  const container = appRuntime.getTenantContainer();
  const auth = container.authService;
  const tenants = {};
  for (const slug of ['acme', 'globex']) {
    await Tenant.create({ slug, name: slug, status: 'active', _internal: { database: prefix + '_' + slug } });
    const { tenant, tenantDb } = await container.resolveTenantDatabase(slug);
    connections.add(tenantDb.Session.db);
    tenants[slug] = { tenantId: tenant.id, ...tenantDb };
  }
  const { tenantId, Membership, Session } = tenants.acme;
  const credentials = { tenantId, email: 'user@example.org', password: key() };
  const login = () => auth.login(credentials);
  const run = (middleware, req) => new Promise(resolve => middleware(req, {}, resolve));
  const request = (token, slug = 'acme') => ({
    tenantContext: { slug }, headers: { authorization: 'Bearer ' + token, 'x-tenant-id': tenants.globex.tenantId },
  });

  const identity = database.createIdentityRepository({ Identity });
  const memberships = database.createMembershipRepository({ Membership, tenantId });
  const passwordHash = await createPasswordService().hash(credentials.password);
  // A separate acceptance command for a future implementation. This never
  // replaces the database hook and must fail against the disabled package.
  if (process.argv.includes('--registration-contract')) {
    await t.test('transaction rolls back both writes on a callback failure', async () => {
      const sentinel = new Error('injected transaction failure');
      await assert.rejects(database.withRegistration({ tenantId, identityRepository: identity, Membership },
        async ({ identityRepository, membershipRepository }) => {
          const account = await identityRepository.create({ email: credentials.email, name: 'Rollback', passwordHash });
          await membershipRepository.create({ tenantId, userId: account.id, role: 'member' });
          throw sentinel;
        }), error => error === sentinel);
      assert.equal(await Identity.countDocuments(), 0);
      assert.equal(await Membership.countDocuments(), 0);
    });
    await t.test('registration commits both records once, then login succeeds', async () => {
      const result = await auth.registerUser(credentials);
      assert.deepEqual((await login()).user, result.user);
      await assert.rejects(auth.registerUser(credentials), { code: 'AUTH_USER_EXISTS' });
      assert.equal(await Identity.countDocuments(), 1);
      assert.equal(await Membership.countDocuments(), 1);
    });
    return;
  }

  await t.test('registration gate leaves no identity or membership', async () => {
    await assert.rejects(auth.registerUser(credentials), { code: 'AUTH_CONFIGURATION_ERROR' });
    assert.equal(await Identity.countDocuments(), 0);
    assert.equal(await Membership.countDocuments(), 0);
  });

  // Seed independent pre-existing records. No replacement for the registration hook.
  const { id: userId } = await identity.create({ email: credentials.email, name: 'Seed', passwordHash });
  const owner = { tenantId, userId };
  await t.test('invalid credentials, inactive identity and absent membership', async () => {
    for (const patch of [{ email: 'missing@example.org' }, { password: key() }, {}]) {
      await assert.rejects(auth.login({ ...credentials, ...patch }), { code: 'AUTH_INVALID_CREDENTIALS' });
    }
    await Identity.updateOne({ _id: userId }, { status: 'suspended' });
    await assert.rejects(login(), { code: 'AUTH_USER_INACTIVE' });
    await Identity.updateOne({ _id: userId }, { status: 'active' });
    assert.equal(await Session.countDocuments(), 0);
  });
  await memberships.create({ ...owner, role: 'member' });
  const first = await login();
  const verify = () => auth.authenticateAccessToken({ tenantId, accessToken: first.accessToken });
  const principal = await verify();
  const { sessionId } = principal;
  await t.test('real registry and Bearer middleware bind tenant, jti and current role', async () => {
    const claims = auth.verifyAccessToken({ token: first.accessToken });
    assert.deepEqual(principal, { ...owner, sessionId, role: 'member', tokenId: claims.jti });
    assert.deepEqual(await auth.getCurrentUser(owner), first.user);
    const req = request(first.accessToken);
    assert.equal(await run(registryTenantResolution, req), undefined);
    assert.ok(Object.isFrozen(req.tenant));
    assert.equal(req.tenant.id, tenantId);
    assert.ok(!Object.hasOwn(req.tenant, '_internal'));
    await Membership.updateOne({ userId }, { role: 'editor' });
    assert.equal(await run(authenticate, req), undefined);
    assert.ok(Object.isFrozen(req.auth));
    assert.deepEqual(req.auth, { ...principal, role: 'editor' });
    assert.equal(await run(requireRole('editor'), req), undefined);
    const foreign = request(first.accessToken, 'globex');
    assert.equal(await run(registryTenantResolution, foreign), undefined);
    assert.equal((await run(authenticate, foreign)).code, 'UNAUTHORIZED');
    await assert.rejects(auth.refreshSession({ tenantId: tenants.globex.tenantId, refreshToken: first.refreshToken }));
    await Membership.updateOne({ userId }, { status: 'suspended' });
    await assert.rejects(verify(), { code: 'AUTH_INVALID_CREDENTIALS' });
    await Membership.updateOne({ userId }, { status: 'active' });
    await Tenant.updateOne({ _id: tenantId }, { status: 'suspended' });
    await assert.rejects(verify(), { code: 'AUTH_TENANT_MISMATCH' });
    await Tenant.updateOne({ _id: tenantId }, { status: 'active' });
  });
  await t.test('live conditional rotation has exactly one winner and preserves the deadline', async () => {
    const before = await Session.findOne({ sessionId }).lean();
    const refresh = () => auth.refreshSession({ tenantId, refreshToken: first.refreshToken });
    const race = await Promise.allSettled([refresh(), refresh()]);
    assert.equal(race.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(race.find(result => result.status === 'rejected').reason.code, 'AUTH_SESSION_INVALID');
    const winner = race.find(result => result.status === 'fulfilled').value;
    const after = await Session.findOne({ sessionId }).lean();
    assert.deepEqual(after.expiresAt, before.expiresAt);
    assert.notEqual(after.refreshTokenHash, before.refreshTokenHash);
    assert.notEqual(after.refreshTokenHash, winner.refreshToken);
    await assert.rejects(refresh(), { code: 'AUTH_SESSION_INVALID' });
    const rotate = () => auth.refreshSession({ tenantId, refreshToken: winner.refreshToken });
    const [out, concurrent] = await Promise.allSettled([auth.logoutSession({ ...owner, sessionId }), rotate()]);
    assert.equal(out.status, 'fulfilled');
    if (concurrent.status === 'fulfilled') {
      await assert.rejects(auth.authenticateAccessToken({ tenantId, accessToken: concurrent.value.accessToken }));
      await assert.rejects(auth.refreshSession({ tenantId, refreshToken: concurrent.value.refreshToken }));
    } else {
      assert.ok(['AUTH_SESSION_REVOKED', 'AUTH_SESSION_INVALID'].includes(concurrent.reason.code));
    }
    await assert.rejects(verify(), { code: 'AUTH_SESSION_REVOKED' });
    await assert.rejects(rotate());
  });
  await t.test('expired and missing sessions fail through the service', async () => {
    const { accessToken } = await login();
    const { sid } = auth.verifyAccessToken({ token: accessToken });
    const check = () => auth.authenticateAccessToken({ tenantId, accessToken });
    await Session.updateOne({ sessionId: sid }, { expiresAt: new Date(0) });
    await assert.rejects(check(), { code: 'AUTH_SESSION_INVALID' });
    await Session.deleteOne({ sessionId: sid });
    await assert.rejects(check(), { code: 'AUTH_SESSION_INVALID' });
  });
});
