'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { loadBackendConfig } = require('../src/config/runtime');
const { createDatabaseHooks } = require('../src/tenant-integration');
const { createAuthService } = require('../src/modules/auth/auth.service');
const { createPasswordService } = require('../src/modules/auth/password');
const { createTokenService } = require('../src/modules/auth/access');
const { createRefreshService } = require('../src/modules/auth/refresh');
const { ServiceError, SERVICE_ERROR_BRAND } = require('../src/utils/service-error');

const key = () => randomBytes(32).toString('base64url');
const env = { AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key() };
const config = loadBackendConfig(env);
const tenantId = 'acme';
const credentials = { tenantId, email: 'member@example.org', password: key() };
const invalid = { code: 'AUTH_INVALID_CREDENTIALS' };

test('auth settings are optional, private and validated together', () => {
  assert.equal(loadBackendConfig({}).auth, undefined);
  assert.equal(config.auth.seconds, 900);
  assert.equal(config.auth.days, 7);
  assert.ok(!JSON.stringify(config.auth).includes(env.AUTH_JWT_SECRET));
  for (const patch of [{ AUTH_JWT_SECRET: '' }, { AUTH_REFRESH_TOKEN_PEPPER: env.AUTH_JWT_SECRET },
    { AUTH_ACCESS_TOKEN_TTL: '0m' }, { AUTH_JWT_AUDIENCE: ' ' }, { AUTH_REFRESH_TOKEN_TTL_DAYS: '-1' }]) {
    assert.throws(() => loadBackendConfig({ ...env, ...patch }));
  }
});

test('missing repositories fail closed with a branded configuration error', () => {
  assert.throws(() => createAuthService({}), error =>
    error instanceof ServiceError && error[SERVICE_ERROR_BRAND] && error.code === 'AUTH_CONFIGURATION_ERROR');
});

test('opaque tokens are unique, canonical and bound to a private pepper', () => {
  const service = createRefreshService(config.auth);
  const token = service.generate();
  assert.notEqual(token.refreshToken, service.generate().refreshToken);
  assert.equal(token.refreshTokenHash, service.digest(token.refreshToken));
  assert.notEqual(token.refreshTokenHash, token.refreshToken);
  assert.throws(() => service.digest('bad'), { code: 'AUTH_SESSION_INVALID' });
});

// Test doubles only. Each read returns a snapshot, rotation checks the current digest at write time.
function fixture({ registration = true, duplicate = false, configure } = {}) {
  const state = { role: 'member', status: 'active', closed: [] };
  const identityRepository = {
    findByEmail: ({ email }) => email === credentials.email ? state.account : null,
    findById: () => state.account,
    create: input => (state.account = { ...input, status: 'active', id: 'user' }),
  };
  const membership = {
    findByUserId: ({ userId }) => state.role ? { tenantId, userId, role: state.role, status: state.status } : null,
    create: input => ({ ...input, status: 'active' }),
  };
  const sessions = {
    create({ refreshTokenHash, ...input }) {
      state.digest = refreshTokenHash;
      state.row = { ...input, sessionId: 'session', revokedAt: null };
      return { ...state.row };
    },
    findById: () => ({ ...state.row }),
    findByRefreshTokenHash: ({ refreshTokenHash }) => refreshTokenHash === state.digest ? { ...state.row } : null,
    rotate({ oldTokenHash, newTokenHash }) {
      if (state.digest !== oldTokenHash || state.row.revokedAt || state.row.expiresAt <= new Date()) return null;
      state.digest = newTokenHash;
      return { ...state.row };
    },
    revoke() {
      state.row.revokedAt = new Date();
      state.digest = null;
      return { ...state.row };
    },
  };
  const storage = {
    identityRepository,
    membershipRepositoryProvider: () => membership,
    sessionRepositoryProvider: () => sessions,
    registrationPolicy: () => ({ allowed: true, name: 'Test' }),
    withRegistration: (_, write) => write({ identityRepository, membershipRepository: membership }),
  };
  if (duplicate) identityRepository.create = () => { throw Object.assign(new Error(), { code: 'DUPLICATE' }); };
  if (!registration) delete storage.registrationPolicy;
  configure?.(storage, state);
  const database = {
    createTenantConnectionManager: () => ({}),
    createTenantModelRegistry: () => ({}),
    createTenantDatabaseProvider: () => ({ closeAll: () => state.closed.push('tenant') }),
    closeMasterDatabase: () => state.closed.push('master'),
    createMasterDatabaseProvider: () => ({
      tenantRepository: { findBySlug: () => null },
      tenantBrandingRepository: { findByTenantId: () => null },
    }),
  };
  const hooks = createDatabaseHooks(database, config, [], () => storage);
  const container = hooks.buildContainer({ masterConnection: {} });
  return { state, storage, sessions, hooks, container, auth: container.authService };
}

require('argon2');
require('jsonwebtoken');

describe('real crypto with hybrid repository doubles', () => {
  test('Argon2id verification, wrong password, malformed hash and invalid input', async () => {
    const passwords = createPasswordService();
    const hash = await passwords.hash(credentials.password);
    assert.match(hash, /^\$argon2id\$/);
    assert.equal(await passwords.verify(credentials.password, hash), true);
    assert.equal(await passwords.verify(key(), hash), false);
    assert.equal(await passwords.verify(key(), 'malformed'), false);
    assert.equal(await passwords.verify(undefined, hash), false);
    await assert.rejects(passwords.hash(), invalid);
    await assert.rejects(passwords.hash('x'.repeat(129)), invalid);
  });

  test('JWT signature, expiry, issuer, audience, algorithm and claim allowlist', () => {
    const jwt = require('jsonwebtoken');
    const tokens = createTokenService(config.auth);
    const signed = tokens.sign({ tenantId, sessionId: 's', userId: 'u', expiresAt: new Date(Date.now() + 60000) });
    const claims = tokens.verify(signed.accessToken);
    assert.equal(claims.tenantId, tenantId);
    const reject = token => assert.throws(() => tokens.verify(token), { code: 'AUTH_TOKEN_INVALID' });
    reject(jwt.sign(claims, key()));
    reject(jwt.sign(claims, config.auth.secret, { algorithm: 'HS384' }));
    for (const patch of [{ exp: 1 }, { iss: 'other' }, { aud: 'other' }, { role: 'admin' }, { iat: claims.iat + 20 }]) {
      reject(jwt.sign({ ...claims, ...patch }, config.auth.secret));
    }
    for (const field of Object.keys(claims)) {
      const copy = { ...claims };
      delete copy[field];
      reject(jwt.sign(copy, config.auth.secret, { noTimestamp: field === 'iat' }));
    }
  });

  test('registration policy, safe user and credential non-enumeration', async () => {
    const { auth, state } = fixture();
    await assert.rejects(auth.registerUser({ ...credentials, role: 'admin' }), invalid);
    const { user } = await auth.registerUser(credentials);
    assert.deepEqual(user, { id: 'user', email: credentials.email, role: 'member' });
    assert.match(state.account.passwordHash, /^\$argon2id/);
    assert.deepEqual(await auth.getCurrentUser({ tenantId, userId: 'user' }), user);
    await assert.rejects(fixture({ registration: false }).auth.registerUser(credentials),
      { code: 'AUTH_CONFIGURATION_ERROR' });

    await assert.rejects(fixture({ duplicate: true }).auth.registerUser(credentials), { code: 'AUTH_USER_EXISTS' });
    const errors = [];
    for (const patch of [{ email: 'nobody@example.org' }, { password: key() }]) {
      await assert.rejects(auth.login({ ...credentials, ...patch }), error => {
        errors.push(error.toJSON());
        return error.statusCode === 401;
      });
    }
    assert.deepEqual(errors[0], errors[1]);
    state.account.status = 'suspended';
    await assert.rejects(auth.login(credentials), { code: 'AUTH_USER_INACTIVE' });
  });

  test('runtime principal checks live role, membership, account, scope and outages', async () => {
    const { auth, state, storage, hooks, container } = fixture();
    await auth.registerUser(credentials);
    const { accessToken } = await auth.login(credentials);
    const check = () => auth.authenticateAccessToken({ accessToken, tenantId });
    const claims = auth.verifyAccessToken({ token: accessToken });
    await assert.rejects(auth.getPrincipal({ tenantId, tokenContext: { ...claims } }));
    await assert.rejects(auth.authenticateAccessToken({ accessToken, tenantId: 'globex' }),
      { code: 'AUTH_TENANT_MISMATCH' });
    state.role = 'editor';
    const result = await check();
    assert.equal(result.userId, 'user');
    assert.equal(result.tenantId, tenantId);
    assert.equal(result.sessionId, 'session');
    assert.equal(result.role, 'editor');
    assert.equal(typeof result.tokenId, 'string');
    assert.ok(result.tokenId.length > 0);
    for (const role of [null, [], ' ']) {
      state.role = role;
      await assert.rejects(check(), { code: role === null ? 'AUTH_INVALID_CREDENTIALS' : 'AUTH_REPOSITORY_FAILURE' });
    }
    state.role = 'member';
    state.row.userId = 'other';
    await assert.rejects(check(), { code: 'AUTH_SESSION_INVALID' });
    state.row.userId = 'user';
    storage.identityRepository.findById = () => { throw new Error('driver detail'); };
    await assert.rejects(check(), error => error.statusCode === 503 && !JSON.stringify(error).includes('driver'));
    assert.ok(container.tenantService && container.brandingService && container.tenantConfigService);
    await hooks.closeTenantConnections();
    await hooks.closeDatabase();
    assert.deepEqual(state.closed.sort(), ['master', 'tenant']);
  });

  test('principal rejects a valid session bound to a different user', async () => {
    const { auth, state } = fixture();
    await auth.registerUser(credentials);
    const { accessToken } = await auth.login(credentials);
    assert.equal((await auth.authenticateAccessToken({ accessToken, tenantId })).userId, 'user');
    state.row.userId = 'other';
    await assert.rejects(
      auth.authenticateAccessToken({ accessToken, tenantId }),
      { code: 'AUTH_SESSION_INVALID' }
    );
  });

  test('principal authenticates the matching user and session', async () => {
    const { auth } = fixture();
    await auth.registerUser(credentials);
    const { accessToken } = await auth.login(credentials);
    const principal = await auth.authenticateAccessToken({ accessToken, tenantId });
    assert.equal(principal.userId, 'user');
    assert.equal(principal.sessionId, 'session');
    assert.equal(principal.tenantId, tenantId);
    assert.equal(principal.role, 'member');
    assert.equal(typeof principal.tokenId, 'string');
    assert.ok(principal.tokenId.length > 0);
  });

  test('refresh has one winner, rejects replay, cross-tenant access, revoked and expired sessions', async () => {
    const { auth, state } = fixture();
    await auth.registerUser(credentials);
    const { refreshToken, accessToken } = await auth.login(credentials);
    const refresh = () => auth.refreshSession({ tenantId, refreshToken });
    await assert.rejects(auth.refreshSession({ tenantId: 'globex', refreshToken }));
    const results = await Promise.allSettled([refresh(), refresh()]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    const next = results.find(result => result.status === 'fulfilled').value;
    assert.notEqual(next.refreshToken, refreshToken);
    await assert.rejects(refresh(), { code: 'AUTH_SESSION_INVALID' });
    const owner = { tenantId, sessionId: 'session', userId: 'user' };
    await assert.rejects(auth.logoutSession({ ...owner, userId: 'other' }));
    await assert.rejects(auth.logoutSession({ ...owner, tenantId: 'globex' }));
    const expiry = state.row.expiresAt;
    state.row.expiresAt = new Date(0);
    await assert.rejects(auth.authenticateAccessToken({ tenantId, accessToken }));
    await assert.rejects(auth.refreshSession({ tenantId, refreshToken: next.refreshToken }));
    state.row.expiresAt = expiry;
    await auth.logoutSession(owner);
    await assert.rejects(auth.authenticateAccessToken({ tenantId, accessToken }), { code: 'AUTH_SESSION_REVOKED' });
    await assert.rejects(auth.refreshSession({ tenantId, refreshToken: next.refreshToken }));
  });
});

const assembled = require('node:fs').existsSync(require('node:path').join(__dirname, '../src/middleware/auth.middleware.js'));
if (assembled) test('assembled runtime accepts service principal and rejects malformed or foreign principals',
  async () => {
    const { appRuntime } = require('../src/runtime/app-runtime');
    const { authenticate } = require('../src/middleware/auth.middleware');
    const { requireRole } = require('../src/middleware/authorization.middleware');
    const { auth, container, storage } = fixture();
    await auth.registerUser(credentials);
    const { accessToken } = await auth.login(credentials);
    const runtimeContainer = { ...container };
    appRuntime.setTenantContainer(runtimeContainer);
    const request = id => ({ tenant: Object.freeze({ id }), headers: { authorization: 'Bearer ' + accessToken } });
    const run = (middleware, req) => new Promise(resolve => middleware(req, {}, resolve));
    const req = request(tenantId);
    assert.equal(await run(authenticate, req), undefined);
    assert.ok(Object.isFrozen(req.auth));
    assert.equal(await run(requireRole('member'), req), undefined);
    assert.equal((await run(requireRole('admin'), req)).statusCode, 403);
    assert.equal((await run(authenticate, request('globex'))).code, 'UNAUTHORIZED');
    const sessions = storage.sessionRepositoryProvider();
    const lookup = sessions.findById;
    for (const row of [null, { ...lookup(), revokedAt: new Date() }]) {
      sessions.findById = () => row;
      assert.equal((await run(authenticate, request(tenantId))).code, 'UNAUTHORIZED');
    }
    sessions.findById = lookup;
    storage.identityRepository.findById = () => { throw new Error('offline'); };
    const outage = await run(authenticate, request(tenantId));
    assert.equal(outage.code, 'AUTH_REPOSITORY_FAILURE');
    const errorHandler = require('../src/middleware/error.middleware');
    const response = {
      status(code) { this.code = code; return this; },
      json(body) { this.body = body; },
    };
    errorHandler(outage, { method: 'GET', originalUrl: '/me' }, response, assert.fail);
    assert.equal(response.code, 503);
    assert.equal(response.body.error.message, 'Authentication unavailable');
    assert.doesNotMatch(JSON.stringify(response.body), /offline/);
    for (const patch of [{ extra: true }, { role: [] }, { tenantId: 'globex' }]) {
      runtimeContainer.authService = { authenticateAccessToken: () => ({ ...req.auth, ...patch }) };
      assert.equal((await run(authenticate, request(tenantId))).code, 'UNAUTHORIZED');
    }
  });

test('production requires independent secrets, never echoes them, and rejects malformed lifetimes', () => {
  const prod = { NODE_ENV: 'production', CLIENT_URL: 'https://example.org', PORT: '5000',
    MONGO_URI: 'mongodb://example.org', MONGO_DB_NAME: 'master' };
  assert.throws(() => loadBackendConfig(prod), /authentication/);
  for (const duration of ['1d', '01m', '30', '2.5m', ' 1m', 15]) {
    assert.throws(() => loadBackendConfig({ ...env, AUTH_ACCESS_TOKEN_TTL: duration }));
  }
  const settings = loadBackendConfig({ ...prod, ...env, AUTH_ACCESS_TOKEN_TTL: '2m' });
  for (const secret of Object.values(env)) {
    assert.ok(!JSON.stringify([settings, settings.auth]).includes(secret));
  }
  const tokens = createTokenService(settings.auth);
  const signed = tokens.sign({ tenantId, userId: 'u', sessionId: 's', expiresAt: new Date(Date.now() + 500000) });
  const claims = tokens.verify(signed.accessToken);
  assert.equal(signed.expiresIn, 120);
  assert.equal(claims.exp - claims.iat, signed.expiresIn);
});

test('password limits count UTF-16 units and preserve surrounding whitespace', async () => {
  const passwords = createPasswordService();
  for (const password of ['', '1234567', '        ', null, [], 12345678]) await assert.rejects(passwords.hash(password), invalid);
  for (const password of [' 123456 ', 'x'.repeat(128)]) {
    const hash = await passwords.hash(password);
    assert.match(hash, /m=65536,t=3,p=1/);
    assert.equal(await passwords.verify(password, hash), true);
    assert.equal(await passwords.verify(password, hash.replace('t=3', 't=4')), false);
    if (password !== password.trim()) assert.equal(await passwords.verify(password.trim(), hash), false);
  }
});

test('all operations reject malformed input without reading accessors or inherited values', async () => {
  const { auth } = fixture();
  for (const operation of Object.values(auth)) {
    for (const value of [null, undefined, [], Object.create(credentials), { ...credentials, role: 'admin' },
      { ...credentials, get email() { assert.fail(); } }, { ...credentials, [Symbol()]: true }]) {
      await assert.rejects(async () => operation(value), ServiceError);
    }
  }
  for (const email of ['name', '@test.org', 'a@foo..bar', 'a@foo', 'a @foo.org', 'a@b@c.d']) {
    await assert.rejects(auth.login({ ...credentials, email }), invalid);
  }
  for (const name of ['', null, [], '   ', 'a\nb']) {
    await assert.rejects(auth.registerUser({ ...credentials, name }), invalid);
  }
});

test('registration distinguishes denial, policy exception, rollback and commit failure', async () => {
  for (const [diagnostic, configure] of [
    ['Registration denied', storage => { storage.registrationPolicy = () => ({ allowed: false }); }],
    ['Registration policy failed', storage => { storage.registrationPolicy = () => { throw new Error(); }; }],
    ['Membership creation failed', (storage, state) => {
      storage.withRegistration = async (_, write) => {
        try {
          return await write({ identityRepository: storage.identityRepository,
            membershipRepository: { create() { throw new Error('write failed'); } } });
        } catch (error) {
          delete state.account;
          throw error;
        }
      };
    }],
    ['Registration transaction failed', storage => { storage.withRegistration = () => 'invented'; }],
    ['Registration commit failed', storage => {
      storage.withRegistration = async (_, write) => {
        await write({ identityRepository: { create: data => ({ ...data, id: 'u', status: 'active' }) },
          membershipRepository: storage.membershipRepositoryProvider() });
        throw new Error('commit failed');
      };
    }],
  ]) {
    const { auth, state } = fixture({ configure });
    await assert.rejects(auth.registerUser(credentials), error => error.internalMessage === diagnostic);
    assert.equal(state.account, undefined);
  }
});

test('controlled unique insert admits one normalized email, no implicit linking', async () => {
  const { auth } = fixture({ configure(storage, state) {
    const create = storage.identityRepository.create;
    storage.identityRepository.create = data => {
      if (state.account) throw Object.assign(new Error(), { code: 'DUPLICATE' });
      return create(data);
    };
  } });
  const outcomes = await Promise.allSettled([credentials.email, ' MEMBER@Example.ORG ']
    .map(email => auth.registerUser({ ...credentials, email })));
  assert.equal(outcomes.find(r => r.status === 'fulfilled').value.user.email, credentials.email);
  assert.equal(outcomes.find(r => r.status === 'rejected').reason.code, 'AUTH_USER_EXISTS');
});

test('invalid projections, missing session and suspended membership never authenticate', async () => {
  const { auth, sessions, state } = fixture();
  await auth.registerUser(credentials);
  const { accessToken } = await auth.login(credentials);
  const check = () => auth.authenticateAccessToken({ tenantId, accessToken });
  state.status = 'suspended';
  await assert.rejects(check(), invalid);
  state.status = 'active';
  state.account.email = 'not-an-email';
  await assert.rejects(check(), { code: 'AUTH_REPOSITORY_FAILURE' });
  state.account.email = credentials.email;
  sessions.findById = () => null;
  await assert.rejects(check(), { code: 'AUTH_SESSION_INVALID' });
  for (const field of Object.keys(state.row)) {
    const row = { ...state.row };
    delete row[field];
    sessions.findById = () => row;
    await assert.rejects(check(), { code: 'AUTH_REPOSITORY_FAILURE' });
  }
});

test('logout wins while refresh is paused at the conditional update', async () => {
  const { auth, sessions } = fixture();
  await auth.registerUser(credentials);
  const { refreshToken } = await auth.login(credentials);
  const reached = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const rotate = sessions.rotate;
  sessions.rotate = async args => {
    reached.resolve();
    await resume.promise;
    return rotate(args);
  };
  const refresh = auth.refreshSession({ tenantId, refreshToken });
  await reached.promise;
  await auth.logoutSession({ tenantId, userId: 'user', sessionId: 'session' });
  resume.resolve();
  await assert.rejects(refresh, { code: 'AUTH_SESSION_INVALID' });
});

test('a changed session deadline or stale refresh digest cannot release tokens', async () => {
  const { auth, sessions, state } = fixture();
  await auth.registerUser(credentials);
  const { refreshToken } = await auth.login(credentials);
  const refresh = () => auth.refreshSession({ tenantId, refreshToken });
  sessions.rotate = args => {
    args.expiresAt.setTime(Date.now() + 100000);
    return { ...state.row, expiresAt: args.expiresAt };
  };
  await assert.rejects(refresh, { code: 'AUTH_SESSION_INVALID' });
  state.digest = null;
  for (const result of await Promise.allSettled([refresh(), refresh()])) {
    assert.equal(result.reason.code, 'AUTH_SESSION_INVALID');
  }
});

test('JWT rejects mistyped claims and caps exp to the session deadline', () => {
  const jwt = require('jsonwebtoken');
  const tokens = createTokenService(config.auth);
  const expiresAt = new Date(Date.now() + 33000);
  const signed = tokens.sign({ tenantId, userId: 'u', sessionId: 's', expiresAt });
  const claims = tokens.verify(signed.accessToken);
  assert.equal(claims.exp, Math.floor(expiresAt.getTime() / 1000));
  for (const patch of [{ tenantId: 123 }, { sid: [] }, { sub: {} }, { jti: false }, { aud: [claims.aud] }]) {
    const bad = jwt.sign({ ...claims, ...patch }, config.auth.secret);
    assert.throws(() => tokens.verify(bad), { code: 'AUTH_TOKEN_INVALID' });
  }
});

test('shared errors keep private diagnostics and causes off the wire', () => {
  const { failure } = require('../src/modules/auth/errors');
  for (const [code, status] of Object.entries({
    INVALID_CREDENTIALS: 401, USER_INACTIVE: 403, USER_EXISTS: 409,
    CONFIGURATION_ERROR: 500, REPOSITORY_FAILURE: 503,
  })) {
    const cause = new Error(key());
    const error = failure(code, cause, 'private detail');
    assert.ok(error instanceof ServiceError && error[Symbol.for('tenantos.ServiceError')]);
    assert.equal(error.statusCode, status);
    assert.equal(error.cause, cause);
    assert.ok(!require('node:util').inspect(error).includes(cause.message));
    assert.equal(error.internalMessage, 'private detail');
    assert.equal(error.hasPublicMessage(), true);
    assert.equal(error.message, error.getPublicMessage());
    for (const property of ['internalMessage', 'cause']) assert.ok(!Object.keys(error).includes(property));
    assert.deepEqual(JSON.parse(JSON.stringify(error)), {
      success: false, error: { code: 'AUTH_' + code, message: error.publicMessage },
    });
    assert.doesNotMatch(error.message + JSON.stringify(error), /private detail/);
  }
});

test('signed JWT requires the access header profile and bounded string input', () => {
  const jwt = require('jsonwebtoken');
  const service = createTokenService(config.auth);
  const { accessToken } = service.sign({ userId: 'u', sessionId: 's', tenantId, expiresAt: new Date(Date.now() + 60000) });
  const claims = service.verify(accessToken);
  for (const token of [null, {}, Buffer.from(accessToken), 'x'.repeat(8193),
    ...[{ typ: 'refresh' }, { crit: ['unsupported'] }].map(header => jwt.sign(claims, config.auth.secret, { header }))]) {
    assert.throws(() => service.verify(token), { code: 'AUTH_TOKEN_INVALID' });
  }
});

test('password work has a shared limit and releases slots after completion', async () => {
  const { maxConcurrent } = require('../src/modules/auth/password');
  const service = createPasswordService();
  const work = Array.from({ length: maxConcurrent }, () => service.hash(key()));
  await assert.rejects(createPasswordService().verify(key(), null),
    { code: 'AUTH_CAPACITY_EXCEEDED', statusCode: 503 });
  await Promise.all(work);
  assert.ok(await service.hash(key()));
});

test('session handoff preserves absolute expiry and never writes on rejected refresh or foreign logout', async () => {
  const { createSessionHandoff } = require('../src/modules/auth/session-handoff');
  const { auth } = fixture();
  await auth.registerUser(credentials);
  let cleared = 0;
  const writes = [];
  const adapter = createSessionHandoff(auth, (token, expiry) => writes.push({ token, expiry }), () => cleared++);
  const login = await adapter.login(credentials);
  assert.deepEqual(Object.keys(login).sort(), ['accessToken', 'expiresIn', 'tokenType', 'user']);
  const next = await adapter.refresh(tenantId, writes[0].token);
  assert.deepEqual(Object.keys(next).sort(), ['accessToken', 'expiresIn', 'tokenType']);
  assert.deepEqual(writes[0].expiry, writes[1].expiry);
  assert.notEqual(writes[0].token, writes[1].token);
  await assert.rejects(adapter.refresh(tenantId, writes[0].token));
  assert.equal(writes.length, 2);
  const principal = await auth.authenticateAccessToken({ tenantId, accessToken: next.accessToken });
  await assert.rejects(adapter.logout('other', principal));
  assert.equal(cleared, 0);
  await adapter.logout(tenantId, principal);
  assert.equal(cleared, 1);
  await assert.rejects(auth.authenticateAccessToken({ tenantId, accessToken: login.accessToken }));
});

test('server-only refresh values are not serialized or spread', async () => {
  const { auth } = fixture();
  await auth.registerUser(credentials);
  const grant = await auth.login(credentials);
  assert.ok(grant.refreshToken && grant.refreshExpiresAt > Date.now());
  assert.ok(!JSON.stringify(grant).includes(grant.refreshToken));
  assert.equal({ ...grant }.refreshToken, undefined);
});

test('handoff rejects malformed grants before delivery and sanitizes login writer errors', async () => {
  const { createSessionHandoff } = require('../src/modules/auth/session-handoff');
  let writes = 0;
  const writer = token => { writes++; throw Error(token); };
  for (const grant of [null, {}, { refreshToken: 'private', refreshExpiresAt: Date.now() + 60000 }]) {
    const adapter = createSessionHandoff({ login: () => grant }, writer, () => {});
    await assert.rejects(adapter.login(credentials), { code: 'AUTH_SESSION_INVALID' });
  }
  assert.equal(writes, 0);
  const { auth } = fixture();
  await auth.registerUser(credentials);
  await assert.rejects(createSessionHandoff(auth, writer, () => {}).login(credentials),
    error => error.code === 'AUTH_DELIVERY_FAILED' && !error.cause);
  assert.equal(writes, 1);
});

test('concurrent rotation delivers once, failed delivery consumes the old token, failed clear preserves logout', async () => {
  const { createSessionHandoff } = require('../src/modules/auth/session-handoff');
  const { auth } = fixture();
  await auth.registerUser(credentials);
  let writes = 0;
  let clears = 0;
  let original;
  const adapter = createSessionHandoff(auth, async token => {
    if (++writes === 1) original = token;
    else throw Error(token);
  }, () => { clears++; throw Error('cookie details'); });
  const login = await adapter.login(credentials);
  assert.deepEqual(Object.keys(login.user).sort(), ['email', 'id', 'role']);
  assert.ok(!JSON.stringify(login).includes(original));
  const principal = await auth.authenticateAccessToken({ tenantId, accessToken: login.accessToken });
  const results = await Promise.allSettled([adapter.refresh(tenantId, original), adapter.refresh(tenantId, original)]);
  assert.ok(results.every(r => r.status === 'rejected'));
  assert.equal(results.filter(r => r.reason.code === 'AUTH_DELIVERY_FAILED' && !r.reason.cause).length, 1);
  await assert.rejects(adapter.refresh(tenantId, original));
  assert.equal(writes, 2);
  assert.deepEqual(await adapter.logout(tenantId, principal), { loggedOut: true, cookieCleared: false });
  await assert.rejects(adapter.logout(tenantId, principal));
  assert.equal(clears, 1);
  await assert.rejects(auth.authenticateAccessToken({ tenantId, accessToken: login.accessToken }));
});

test('registration rejects invalid inputs before policy and normalizes the server-assigned member', async () => {
  const seen = [];
  const { auth, state } = fixture({ configure(storage) {
    storage.registrationPolicy = ({ email }) => {
      seen.push(email);
      return { allowed: true, name: 'Member', role: 'owner' };
    };
  } });
  for (const patch of [{ email: 'bad' }, { password: 'short' }, { password: 'x'.repeat(129) },
    { permissions: ['*'] }, { role: 'owner' }]) {
    await assert.rejects(auth.registerUser({ ...credentials, ...patch }), invalid);
  }
  assert.deepEqual(seen, []);
  assert.ok(!state.account);
  const { user } = await auth.registerUser({ ...credentials, email: '  MEMBER@EXAMPLE.ORG  ' });
  assert.deepEqual(seen, ['member@example.org']);
  assert.equal(user.role, 'member');
  assert.equal(user.email, seen[0]);
});

test('refresh storage failure never delivers credentials and a pre-write failure preserves the session', async () => {
  const { createSessionHandoff } = require('../src/modules/auth/session-handoff');
  const { auth, sessions } = fixture();
  await auth.registerUser(credentials);
  const grant = await auth.login(credentials);
  let writes = 0;
  const adapter = createSessionHandoff(auth, () => writes++, () => {});
  const rotate = sessions.rotate;
  sessions.rotate = () => { throw Error('database offline'); };
  await assert.rejects(adapter.refresh(tenantId, grant.refreshToken), { code: 'AUTH_REPOSITORY_FAILURE' });
  assert.equal(writes, 0);
  sessions.rotate = rotate;
  await adapter.refresh(tenantId, grant.refreshToken);
  assert.equal(writes, 1);
});

test('unsupported signed header extensions cannot alter the access token profile', () => {
  const service = createTokenService(config.auth);
  const grant = service.sign({ userId: 'user', tenantId, sessionId: 'session', expiresAt: new Date(Date.now() + 60000) });
  const claims = service.verify(grant.accessToken);
  for (const header of [{ kid: 'other' }, { b64: false }, { cty: 'JWT' }]) {
    const token = require('jsonwebtoken').sign(claims, config.auth.secret, { header });
    assert.throws(() => service.verify(token), { code: 'AUTH_TOKEN_INVALID' });
  }
});

test('principal resolution rejects revocation during the identity read', async () => {
  const { auth, storage, state } = fixture();
  await auth.registerUser(credentials);
  const { accessToken } = await auth.login(credentials);
  storage.identityRepository.findById = async () => {
    state.row.revokedAt = new Date();
    return state.account;
  };
  await assert.rejects(auth.authenticateAccessToken({ tenantId, accessToken }), { code: 'AUTH_SESSION_REVOKED' });
});

test('HTTP cookie Date and private deadline agree across login and rotation without JSON exposure', async () => {
  const { auth } = fixture();
  await auth.registerUser(credentials);
  const first = await auth.login(credentials);
  const next = await auth.refreshSession({ tenantId, refreshToken: first.refreshToken });
  for (const grant of [first, next]) {
    assert.equal(grant.expiresAt.getTime(), first.refreshExpiresAt);
    grant.expiresAt.setTime(0);
    assert.equal(grant.expiresAt.getTime(), first.refreshExpiresAt);
    assert.ok(grant.expiresAt.getTime() > Date.now());
    const wire = JSON.stringify(grant);
    assert.doesNotMatch(wire, /refreshToken|refreshExpiresAt|expiresAt|passwordHash/);
    assert.ok(!wire.includes(grant.refreshToken));
  }
});
