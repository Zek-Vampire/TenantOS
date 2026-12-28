'use strict';

// Dedicated local test server only. Each run creates isolated, randomly named DBs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const http = require('node:http');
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
  RATE_LIMIT_AUTH_MAX: '100', MONGO_URI: uri, MONGO_DB_NAME: prefix, AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key(),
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
    await Tenant.create({ slug, name: slug, status: 'active', frontendOrigin: 'https://' + slug + '.tenantos.example', _internal: { database: prefix + '_' + slug } });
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
  // Only an approved test harness may inject failure and drive recovery.
  // It may not replace withRegistration or perform the service writes itself.
  if (process.argv.includes('--recovery-contract')) {
    const harness = require('../../database/tests/fixtures/registration-recovery');
    await t.test('failed provisioning cannot sign in and compensation is idempotent', async () => {
      const recovery = await harness.failMembershipOnce({ master, Membership, tenantId });
      await assert.rejects(auth.registerUser(credentials), { code: 'AUTH_REPOSITORY_FAILURE' });
      await recovery.assertIdentityWriteAttempted();
      await assert.rejects(login());
      assert.equal(await Session.countDocuments(), 0);
      await recovery.reconcile();
      await recovery.reconcile();
      assert.equal(await Identity.countDocuments(), 0);
      assert.equal(await Membership.countDocuments(), 0);
      const { user } = await auth.registerUser(credentials);
      assert.deepEqual((await login()).user, user);
      await assert.rejects(auth.registerUser(credentials), { code: 'AUTH_USER_EXISTS' });
      assert.equal(await Identity.countDocuments(), 1);
      assert.equal(await Membership.countDocuments(), 1);
    });
    return;
  }

  function call(path, { body, token, cookie, origin, host = 'acme' } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port: server.address().port, path: '/api/v1/' + (path.startsWith('tenant/') ? path : 'auth/' + path),
        method: path === 'tenant/frontend-origin' ? 'PATCH' : body ? 'POST' : 'GET',
        headers: { host: host + '.tenantos.example', 'x-tenant-id': tenants.globex.tenantId,
          ...(cookie && { cookie }), ...(origin && { origin }),
          ...(token && { authorization: 'Bearer ' + token }),
          ...(body && { 'content-type': 'application/json' }) },
      }, response => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { text += chunk; });
        response.on('end', () => {
          try {
            assert.ok(!text.includes(prefix) && !text.includes(passwordHash));
            assert.doesNotMatch(text, /refreshToken|passwordHash|_internal|mongodb:\/\//i);
            resolve({ status: response.statusCode, json: JSON.parse(text), cookies: response.headers['set-cookie'] });
          } catch (error) { reject(error); }
        });
      });
      req.on('error', reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  }
  const body = { email: credentials.email, password: credentials.password };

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
    assert.equal((await call('register', { body })).status, 403);
    const denied = await call('register', { body, origin: 'https://acme.tenantos.example' });
    assert.equal(denied.status, 500);
    assert.deepEqual(denied.json, { success: false, error: {
      code: 'AUTH_CONFIGURATION_ERROR', message: 'Authentication unavailable',
    } });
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
  await t.test('tenant origin PATCH uses the current membership and verified Host only', async t => {
    t.after(async () => {
      await Tenant.updateOne({ _id: tenantId }, { status: 'active', frontendOrigin: initial });
      await Membership.updateOne({ userId }, { role: 'member', status: 'active' });
    });
    const { accessToken: token } = await login();
    const patch = (frontendOrigin, options = {}) => call('tenant/frontend-origin', {
      token, origin: initial, body: { frontendOrigin }, ...options,
    });
    const initial = 'https://acme.tenantos.example';
    const target = 'https://NEW.example:8443/';
    assert.equal((await patch(target, { token: undefined })).status, 401);
    assert.equal((await patch(target)).status, 403);
    await Membership.updateOne({ userId }, { role: 'admin' });
    assert.equal((await patch(target, { host: 'globex' })).status, 401);
    assert.equal((await patch(target, { host: 'unknown' })).status, 404);
    await t.test('rejects extra targeting fields', async () => {
      assert.equal((await patch(initial, { body: { frontendOrigin: initial, tenantId: tenants.globex.tenantId } })).status, 400);
    });
    await Membership.updateOne({ userId }, { status: 'suspended' });
    assert.equal((await patch(target)).status, 401);
    await Membership.updateOne({ userId }, { status: 'active' });
    for (const value of ['http://localhost:5173', 'http://example.org', 'https://*.example',
      'https://user@example.org', 'https://a.example/path', 'https://a.example?q=1', '']) {
      assert.equal((await patch(value)).status, 400);
    }
    await Tenant.updateOne({ _id: tenantId }, { status: 'suspended' });
    assert.equal((await patch(target)).status, 403);
    await Tenant.updateOne({ _id: tenantId }, { status: 'active' });
    assert.equal((await Tenant.findById(tenantId)).frontendOrigin, initial);
    const updated = await patch(target);
    assert.equal(updated.status, 200);
    assert.equal(await container.tenantService.allowsBrowserOrigin('acme', initial), false);
    assert.equal(await container.tenantService.allowsBrowserOrigin('acme', 'https://new.example:8443'), true);
    assert.equal(await container.tenantService.allowsBrowserOrigin('globex', 'https://new.example:8443'), false);
    assert.deepEqual(updated.json, { success: true, data: { tenant: {
      name: 'acme', slug: 'acme', status: 'active', frontendOrigin: 'https://new.example:8443',
    } } });
    assert.equal((await call('tenant/config')).json.data.frontendOrigin, updated.json.data.tenant.frontendOrigin);
    assert.equal((await Tenant.findById(tenants.globex.tenantId)).frontendOrigin, 'https://globex.tenantos.example');
    await Membership.updateOne({ userId }, { role: 'owner' });
    assert.equal((await patch(initial, { origin: 'https://new.example:8443' })).status, 200);
    for (const body of [undefined, {}]) assert.equal((await patch(initial, { body })).status, 400);
    const removed = await patch(null);
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.json, { success: true, data: { tenant: {
      name: 'acme', slug: 'acme', status: 'active', frontendOrigin: null,
    } } });
    assert.equal((await Tenant.findById(tenantId)).frontendOrigin, undefined);
    assert.equal(await container.tenantService.allowsBrowserOrigin('acme', initial), false);
    await Membership.updateOne({ userId }, { role: 'member' });
  });
  if (process.argv.includes('--frontend-origin')) return;

  await t.test('credentialed preflight permits only the current verified tenant origin', async () => {
    const preflight = async origin => {
      const req = http.request({
        hostname: '127.0.0.1', port: server.address().port, path: '/api/v1/auth/login', method: 'OPTIONS',
        headers: { host: 'acme.tenantos.example', origin, 'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type' },
      });
      const response = once(req, 'response');
      req.end();
      const [res] = await response;
      res.resume();
      return res;
    };
    const own = 'https://acme.tenantos.example';
    const result = await preflight(own);
    assert.equal(result.statusCode, 204);
    assert.equal(result.headers['access-control-allow-origin'], own);
    assert.equal(result.headers['access-control-allow-credentials'], 'true');
    assert.match(result.headers.vary, /Origin/);
    for (const origin of ['https://globex.tenantos.example', 'https://tenantos.example', 'null']) {
      const denied = await preflight(origin);
      assert.equal(denied.headers['access-control-allow-origin'], undefined);
      assert.equal(denied.headers['access-control-allow-credentials'], undefined);
    }
  });

  await t.test('real HTTP login and me reflect tenant, role changes and service revocation', async () => {
    const wrong = await call('login', { origin: 'https://acme.tenantos.example', body: { ...body, password: key() } });
    const missing = await call('login', { origin: 'https://acme.tenantos.example', body: { ...body, email: 'unknown@example.org' } });
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.json, missing.json);
    const result = await call('login', { origin: 'https://acme.tenantos.example', body });
    assert.equal(result.status, 200);
    assert.equal(result.json.success, true);
    const data = result.json.data;
    assert.deepEqual(Object.keys(data).sort(), ['accessToken', 'expiresIn', 'tokenType', 'user']);
    assert.equal(data.tokenType, 'Bearer');
    const token = data.accessToken;
    const claims = auth.verifyAccessToken({ token });
    assert.equal(claims.tenantId, tenantId);
    assert.equal(data.expiresIn, claims.exp - claims.iat);
    assert.deepEqual(data.user, { id: userId, email: body.email, role: 'member' });
    const cookie = readCookie(result);
    assert.ok(!JSON.stringify(data).includes(cookie.split('=')[1]));
    assert.deepEqual((await call('me', { token })).json, { success: true, data: data.user });
    assert.equal((await call('me', { token, host: 'globex' })).status, 401);
    await Membership.updateOne({ userId }, { role: 'editor' });
    assert.equal((await call('me', { token })).json.data.role, 'editor');
    await auth.logoutSession({ ...owner, sessionId: claims.sid });
    assert.equal((await call('me', { token })).status, 401);
    await Membership.updateOne({ userId }, { role: 'member' });
  });
  function readCookie(result, clearing = false) {
    const values = result.cookies ?? [];
    assert.equal(values.length, 1);
    const [pair, ...flags] = values[0].split('; ');
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api/v1/auth']) {
      assert.ok(flags.includes(flag), 'Unexpected cookie scope');
    }
    assert.ok(!flags.some(flag => flag.startsWith('Domain=')));
    if (clearing) {
      assert.ok(pair === 'tenantos_refresh=' && flags.includes('Expires=Thu, 01 Jan 1970 00:00:00 GMT'));
    } else {
      assert.ok(/^tenantos_refresh=[A-Za-z0-9_-]{43}$/.test(pair));
      assert.ok(!JSON.stringify(result.json).includes(pair.split('=')[1]));
    }
    return pair;
  }

  await t.test('login requires an exact serialized Origin before credential validation', async () => {
    const responses = [];
    for (const origin of ['https://acme.tenantos.example/', 'https://acme.tenantos.example:443']) {
      responses.push((await call('login', { origin, body: { ...body, password: key() } })).status);
    }
    assert.deepEqual(responses, [403, 403]);
  });
  await t.test('HTTP rotation requires Origin, rejects replay and logout revokes both credentials', async () => {
    const origin = 'https://acme.tenantos.example';
    const initial = await call('login', { origin: 'https://acme.tenantos.example', body });
    const cookie = readCookie(initial);
    const refresh = options => call('refresh', { body: {}, origin, cookie, ...options });
    for (const invalid of [undefined, 'https://untrusted.example']) {
      assert.equal((await refresh({ origin: invalid })).status, 403);
    }
    assert.equal((await refresh({ cookie: 'tenantos_refresh=invalid' })).status, 401);
    assert.equal((await refresh({ host: 'globex', origin: 'https://globex.tenantos.example' })).status, 401);
    for (const denied of [process.env.CLIENT_URL, 'https://globex.tenantos.example',
      'http://acme.tenantos.example', origin + ':444', undefined]) {
      assert.equal((await call('login', { origin: denied, body })).status, 403);
      assert.equal((await refresh({ origin: denied })).status, 403);
      assert.equal((await call('logout', { origin: denied, token: initial.json.data.accessToken, body: {} })).status, 403);
    }
    const race = await Promise.all([refresh(), refresh()]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 401]);
    const winner = race.find(r => r.status === 200);
    assert.equal(race.find(r => r.status === 401).cookies, undefined);
    const replacement = readCookie(winner);
    assert.ok(cookie !== replacement);
    assert.ok(winner.cookies[0].includes('Max-Age=') && !winner.cookies[0].includes('Max-Age=0;'));
    assert.deepEqual(Object.keys(winner.json.data).sort(), ['accessToken', 'expiresIn', 'tokenType']);
    assert.equal((await refresh()).status, 401);
    const token = winner.json.data.accessToken;
    assert.equal((await call('me', { token })).status, 200);
    assert.equal((await call('logout', { body: {}, token })).status, 403);
    const out = await call('logout', { body: {}, token, cookie: replacement, origin });
    assert.equal(out.status, 200);
    assert.deepEqual(out.json.data, { loggedOut: true });
    readCookie(out, true);
    assert.equal((await call('me', { token })).status, 401);
    assert.equal((await refresh({ cookie: replacement })).status, 401);
  });

  await t.test('HTTP refresh refuses an expired persisted session', async () => {
    const result = await call('login', { origin: 'https://acme.tenantos.example', body });
    const { sid } = auth.verifyAccessToken({ token: result.json.data.accessToken });
    await Session.updateOne({ sessionId: sid }, { expiresAt: new Date(0) });
    const expired = await call('refresh', { body: {}, cookie: readCookie(result), origin: 'https://acme.tenantos.example' });
    assert.equal(expired.status, 401);
  });
  await t.test('real HTTP cookie failures cannot undo rotation or revocation', async t => {
    const origin = 'https://acme.tenantos.example';
    const initial = await call('login', { origin: 'https://acme.tenantos.example', body });
    const cookie = readCookie(initial);
    const token = initial.json.data.accessToken;
    const refresh = () => call('refresh', { origin, body: {}, cookie });
    const writer = t.mock.method(app.response, 'cookie', () => { throw Error('simulated delivery failure'); });
    try {
      const failed = await refresh();
      assert.equal(failed.status, 500);
      assert.equal(failed.cookies, undefined);
    } finally {
      writer.mock.restore();
    }
    assert.equal((await refresh()).status, 401);
    const clear = t.mock.method(app.response, 'clearCookie', () => { throw Error('simulated clear failure'); });
    try {
      const result = await call('logout', { origin, body: {}, token });
      assert.equal(result.status, 500);
    } finally {
      clear.mock.restore();
    }
    assert.equal((await call('me', { token })).status, 401);
  });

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
  await t.test('tenant logout-all revokes both grants and preserves sibling access', async () => {
    const origin = 'https://acme.tenantos.example';
    const other = tenants.globex;
    await database.createMembershipRepository({ Membership: other.Membership, tenantId: other.tenantId })
      .create({ tenantId: other.tenantId, userId, role: 'member' });
    const sibling = await auth.login({ ...credentials, tenantId: other.tenantId });
    const a = await login();
    const b = await login();
    const options = { token: a.accessToken, origin, body: {} };
    for (const key of ['tenantId', 'userId', 'sessionId']) {
      const bad = await call('logout-all', { ...options, body: { [key]: 'other' } });
      assert.equal(bad.status, 400);
      assert.equal(bad.cookies, undefined);
    }
    assert.equal((await call('logout-all', { ...options, origin: undefined })).status, 403);
    assert.equal((await call('logout-all', { ...options, token: undefined })).status, 401);
    const rotate = grant => auth.refreshSession({ tenantId, refreshToken: grant.refreshToken });
    const [out, race] = await Promise.allSettled([call('logout-all', options), rotate(b)]);
    assert.equal(out.status, 'fulfilled');
    assert.equal(out.value.status, 200);
    assert.deepEqual(out.value.json, { success: true, data: { loggedOut: true } });
    readCookie(out.value, true);
    const grants = [a, b];
    if (race.status === 'fulfilled') grants.push(race.value);
    else assert.ok(['AUTH_SESSION_REVOKED', 'AUTH_SESSION_INVALID'].includes(race.reason.code));
    for (const grant of grants) {
      assert.equal((await call('me', { token: grant.accessToken })).status, 401);
      await assert.rejects(rotate(grant));
    }
    const repeated = await call('logout-all', options);
    assert.equal(repeated.status, 401);
    assert.equal(repeated.cookies, undefined);
    assert.equal((await call('me', { token: sibling.accessToken, host: 'globex' })).status, 200);
    assert.equal((await call('me', { token: (await login()).accessToken })).status, 200);
  });
  await t.test('real scoped handoff confirms revocation even if cookie clearance fails', async () => {
    const grant = await login();
    const principal = await auth.authenticateAccessToken({ tenantId, accessToken: grant.accessToken });
    let attempts = 0;
    const handoff = require('../src/modules/auth/session-handoff').createSessionHandoff(auth, assert.fail,
      () => { attempts++; throw Error('simulated clear failure'); });
    assert.deepEqual(await handoff.logoutAll(tenantId, principal), { loggedOut: true, cookieCleared: false });
    assert.equal(attempts, 1);
    assert.equal((await call('me', { token: grant.accessToken })).status, 401);
    await assert.rejects(auth.refreshSession({ tenantId, refreshToken: grant.refreshToken }));
  });
  await t.test('logout-all rejects query targeting before revocation', async () => {
    const { accessToken: token } = await login();
    const result = await call('logout-all?userId=other', { token, origin: 'https://acme.tenantos.example', body: {} });
    assert.equal(result.status, 400);
    assert.equal(result.cookies, undefined);
    assert.equal((await call('me', { token })).status, 200);
  });
  const origin = 'https://acme.tenantos.example';
  const bulk = (token, options = {}) => call('logout-all', { token, origin, body: {}, ...options });
  await t.test('logout-all rejects invalid, expired and foreign credentials before writes', async () => {
    const { accessToken } = await login();
    const claims = auth.verifyAccessToken({ token: accessToken });
    const now = Math.floor(Date.now() / 1000);
    const expired = require('jsonwebtoken').sign({ ...claims, iat: now - 61, exp: now - 1 },
      process.env.AUTH_JWT_SECRET, { algorithm: 'HS256' });
    for (const [response, status] of [
      [await bulk('invalid'), 401], [await bulk(expired), 401],
      [await bulk(accessToken, { host: 'unknown' }), 404],
      [await bulk(accessToken, { host: 'globex', origin: 'https://globex.tenantos.example' }), 401],
    ]) {
      assert.equal(response.status, status);
      assert.equal(response.cookies, undefined);
      assert.equal(response.json.success, false);
    }
    assert.equal((await call('me', { token: accessToken })).status, 200);
  });
  await t.test('failed bulk persistence returns a safe error without clearing the cookie', async t => {
    const { accessToken } = await login();
    const write = t.mock.method(Session, 'updateMany', async () => { throw Error('private fixture'); });
    const response = await bulk(accessToken);
    assert.equal(write.mock.callCount(), 1);
    assert.equal(response.cookies, undefined);
    assert.equal(response.status, 503);
    assert.equal(response.json.error.code, 'AUTH_REPOSITORY_FAILURE');
    assert.ok(!JSON.stringify(response.json).includes('private fixture'));
    assert.equal((await call('me', { token: accessToken })).status, 200);
  });
  await t.test('logout-all HTTP must preserve confirmed success on cookie clearance failure', async t => {
    const { accessToken } = await login();
    const clear = t.mock.method(app.response, 'clearCookie', () => { throw Error('clear failed'); });
    const result = await bulk(accessToken);
    assert.equal(clear.mock.callCount(), 1);
    assert.equal((await call('me', { token: accessToken })).status, 401);
    assert.equal(result.status, 200);
    assert.deepEqual(result.json, { success: true, data: { loggedOut: true } });
  });
  await t.test('login after MongoDB selection survives while logout-all awaits acknowledgement', async t => {
    const { accessToken } = await login();
    const principal = await auth.authenticateAccessToken({ tenantId, accessToken });
    const eligible = await Session.countDocuments({ userId, revokedAt: null, expiresAt: { $gt: new Date() } });
    assert.ok(eligible >= 1);
    const write = Session.updateMany.bind(Session);
    let late;
    t.mock.method(Session, 'updateMany', async (...args) => {
      const result = await write(...args);
      late = await login();
      return result;
    });
    const receipt = await auth.logoutAllSessions({ tenantId, userId, sessionId: principal.sessionId });
    assert.equal(receipt.revokedCount, eligible);
    assert.equal((await call('me', { token: accessToken })).status, 401);
    assert.equal((await call('me', { token: late.accessToken })).status, 200);
  });
});
