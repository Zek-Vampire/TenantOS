'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { createAuthService } = require('../src/modules/auth/auth.service');
const { createTokenService } = require('../src/modules/auth/access');
const { createRefreshService } = require('../src/modules/auth/refresh');
const { createSessionHandoff } = require('../src/modules/auth/session-handoff');

// Controlled repository snapshots. Test the service, not MongoDB atomicity.
function fixture(recordSecurityEvent) {
  const rows = [];
  const account = { id: 'u', email: 'shared@example.org', status: 'active', passwordHash: 'fixture' };
  const hooks = {};
  const auth = createAuthService({
    recordSecurityEvent,
    identityRepository: { findByEmail: () => account, findById: () => account, create: assert.fail },
    passwordService: { verify: () => true, hash: assert.fail },
    tokenService: createTokenService({ secret: randomBytes(32), seconds: 900, audience: 'api', issuer: 'test' }),
    refreshService: createRefreshService({ pepper: randomBytes(32), days: 1 }),
    membershipRepositoryProvider: ({ tenantId }) => ({
      findByUserId: ({ userId }) => ({ tenantId, userId, status: hooks.suspended ? 'suspended' : 'active', role: 'member' }), create: assert.fail,
    }),
    sessionRepositoryProvider({ tenantId }) {
      const find = id => rows.find(row => row.tenantId === tenantId && row.sessionId === id);
      return {
        create(args) {
          const row = { ...args, sessionId: String(rows.length + 1), revokedAt: null };
          rows.push(row);
          return row;
        },
        findById: ({ sessionId }) => find(sessionId) ?? null,
        findByRefreshTokenHash: ({ refreshTokenHash }) =>
          rows.find(row => row.tenantId === tenantId && row.refreshTokenHash === refreshTokenHash) ?? null,
        async rotate({ sessionId, oldTokenHash, newTokenHash }) {
          await hooks.beforeRotate?.();
          const row = find(sessionId);
          if (row.revokedAt || row.refreshTokenHash !== oldTokenHash || row.expiresAt <= new Date()) return null;
          row.refreshTokenHash = newTokenHash;
          return row;
        },
        revoke: assert.fail,
        revokeAllForUser: hooks.missing ? undefined : async args => {
          if (hooks.bulk) return hooks.bulk(args);
          await hooks.beforeBulk?.();
          const cutoff = new Date();
          const targets = rows.filter(row => row.tenantId === args.tenantId && row.userId === args.userId &&
            !row.revokedAt && row.expiresAt > cutoff);
          for (const row of targets) row.revokedAt = cutoff;
          await hooks.afterSelection?.();
          return { ...args, revokedCount: targets.length };
        },
      };
    },
  });
  const login = (tenantId = 'acme') => auth.login({ tenantId, email: account.email, password: 'test-only' });
  const check = (grant, tenantId = 'acme') => auth.authenticateAccessToken({ tenantId, accessToken: grant.accessToken });
  const rotate = (grant, tenantId = 'acme') => auth.refreshSession({ tenantId, refreshToken: grant.refreshToken });
  const context = { tenantId: 'acme', userId: 'u', sessionId: '1' };
  return { auth, login, check, rotate, context, rows, hooks, account };
}

test('logout-all includes self and other active sessions, preserves historical and foreign sessions', async () => {
  const { auth, login, check, rotate, rows } = fixture();
  const a = await login();
  const b = await login();
  const other = await login('globex');
  await assert.rejects(check(a, 'globex'));
  await assert.rejects(rotate(a, 'globex'));
  const old = new Date(1000);
  rows.push({ ...rows[0], sessionId: '4', userId: 'another' },
    { ...rows[0], sessionId: '5', revokedAt: old }, { ...rows[0], sessionId: '6', expiresAt: old });
  let clears = 0;
  const handoff = createSessionHandoff(auth, assert.fail, () => clears++);
  const principal = await check(a);
  await assert.rejects(handoff.logoutAll('globex', principal));
  assert.equal(clears, 0);
  assert.deepEqual(await handoff.logoutAll('acme', principal), { loggedOut: true });
  assert.equal(clears, 1);
  assert.deepEqual(rows[0].revokedAt, rows[1].revokedAt);
  for (const grant of [a, b]) {
    await assert.rejects(check(grant));
    await assert.rejects(rotate(grant));
  }
  await check(other, 'globex');
  await rotate(other, 'globex');
  assert.deepEqual(rows.slice(3).map(row => row.revokedAt), [null, old, null]);
});

test('bulk support fails closed on missing capability, ownership errors, failed or unconfirmed writes', async () => {
  const { auth, login, check, context, hooks } = fixture();
  const grant = await login();
  const end = patch => auth.logoutAllSessions({ ...context, ...patch });
  for (const patch of [{ userId: 'other' }, { tenantId: 'globex' }, { sessionId: '2' }, { body: {} }, { query: {} }]) {
    await assert.rejects(end(patch));
  }
  hooks.missing = true;
  await assert.rejects(end(), { code: 'AUTH_CONFIGURATION_ERROR' });
  hooks.missing = false;
  hooks.bulk = () => { throw Error('private'); };
  await assert.rejects(end(), e => e.code === 'AUTH_REPOSITORY_FAILURE' && !JSON.stringify(e).includes('private'));
  hooks.bulk = args => ({ ...args, revokedCount: 0 });
  await assert.rejects(end(), { code: 'AUTH_REPOSITORY_FAILURE' });
  await check(grant);
});

test('refresh winners before bulk logout lose access and paused rotations cannot restore the session', async () => {
  const { auth, login, check, rotate, hooks, context } = fixture();
  const winner = await rotate(await login());
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  hooks.beforeRotate = () => { started.resolve(); return release.promise; };
  const pending = Promise.allSettled([rotate(winner), rotate(winner)]);
  await started.promise;
  await auth.logoutAllSessions(context);
  release.resolve();
  assert.ok((await pending).every(result => result.status === 'rejected'));
  await assert.rejects(check(winner));
  await assert.rejects(rotate(winner));
});

test('overlapping bulk calls can both confirm revocation, later login starts a new session', async () => {
  const { auth, login, check, hooks, context } = fixture();
  const first = await login();
  const both = Promise.withResolvers();
  let calls = 0;
  hooks.beforeBulk = () => {
    if (++calls === 2) both.resolve();
    return both.promise;
  };
  const results = await Promise.all([auth.logoutAllSessions(context), auth.logoutAllSessions(context)]);
  assert.deepEqual(results, [{ loggedOut: true }, { loggedOut: true }]);
  await assert.rejects(check(first));
  await check(await login());
});

test('a login committed before the double selects its bulk targets is included', async () => {
  const { auth, login, check, hooks, context } = fixture();
  await login();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  hooks.beforeBulk = () => { started.resolve(); return release.promise; };
  const pending = auth.logoutAllSessions(context);
  await started.promise;
  const concurrent = await login();
  release.resolve();
  await pending;
  await assert.rejects(check(concurrent), { code: 'AUTH_SESSION_REVOKED' });
});

test('cookie clear failure cannot roll back bulk revocation and a write failure never clears', async () => {
  const { auth, login, check, hooks } = fixture();
  const grant = await login();
  const principal = await check(grant);
  let clears = 0;
  const handoff = createSessionHandoff(auth, assert.fail, () => { clears++; throw Error('private'); });
  hooks.bulk = () => null;
  await assert.rejects(handoff.logoutAll('acme', principal), { code: 'AUTH_REPOSITORY_FAILURE' });
  assert.equal(clears, 0);
  delete hooks.bulk;
  assert.deepEqual(await handoff.logoutAll('acme', principal), { loggedOut: true, cookieCleared: false });
  assert.equal(clears, 1);
  await assert.rejects(check(grant));
});

test('logout-all rechecks identity status before invoking the bulk repository', async () => {
  const { auth, login, context, account, rows } = fixture();
  await login();
  account.status = 'suspended';
  await assert.rejects(auth.logoutAllSessions(context), { code: 'AUTH_USER_INACTIVE' });
  assert.equal(rows[0].revokedAt, null);
});

test('handoff rejects targeting extensions and ambiguous service receipts before clearing', async () => {
  const { auth, check, login } = fixture();
  const principal = await check(await login());
  let writes = 0;
  const handoff = createSessionHandoff({
    logoutAllSessions() { writes++; return { loggedOut: true, acknowledged: false }; },
  }, assert.fail, assert.fail);
  await assert.rejects(handoff.logoutAll('acme', { ...principal, targetId: 'other' }));
  assert.equal(writes, 0);
  await assert.rejects(handoff.logoutAll('acme', principal), { code: 'AUTH_REPOSITORY_FAILURE' });
  assert.equal(writes, 1);
});

test('confirmed bulk count stays internal and late insertion survives a completed selection', async () => {
  const { login, check, hooks, auth, context } = fixture();
  const old = await login();
  await login();
  let late;
  hooks.afterSelection = async () => { late = await login(); };
  const receipt = await auth.logoutAllSessions(context);
  assert.equal(receipt.revokedCount, 2);
  assert.equal(JSON.stringify(receipt), '{"loggedOut":true}');
  await assert.rejects(check(old));
  await check(late);
});

test('suspended membership prevents bulk selection and audit emission', async () => {
  const { login, auth, context, hooks, rows } = fixture(assert.fail);
  await login();
  hooks.suspended = true;
  await assert.rejects(auth.logoutAllSessions(context));
  assert.equal(rows[0].revokedAt, null);
});

test('bulk audit uses only trusted metadata and failure cannot undo the write', async () => {
  const events = [];
  const { login, auth, context } = fixture(async event => {
    events.push(event);
    throw Error('private sink failure');
  });
  await login();
  const receipt = await auth.logoutAllSessions(context);
  assert.equal(receipt.auditRecorded, false);
  assert.equal(events.length, 1);
  const [event] = events;
  assert.deepEqual(Object.keys(event).sort(), ['actorId', 'createdAt', 'retentionUntil', 'revokedCount', 'tenantId', 'type']);
  assert.equal(event.actorId, context.userId);
  assert.equal(event.tenantId, context.tenantId);
  assert.equal(event.type, 'session.logout-all');
  assert.equal(event.revokedCount, 1);
  assert.equal(event.retentionUntil - event.createdAt, 90 * 86400000);
});

test('confirmed audit and revocation counts remain outside public handoff data', async () => {
  const { auth, login, check } = fixture(() => true);
  const principal = await check(await login());
  const handoff = createSessionHandoff(auth, assert.fail, () => {});
  const result = await handoff.logoutAll('acme', principal);
  assert.deepEqual(Reflect.ownKeys(result), ['loggedOut']);
  assert.equal(result.loggedOut, true);
});
