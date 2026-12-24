'use strict';

// Offline compatibility check for the assembled tree. Import the actual frontend
// decoders. Only repositories and cookie transport are replaced with doubles.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { composeAuth } = require('../src/modules/auth');
const { createPasswordService } = require('../src/modules/auth/password');
const { createSessionHandoff } = require('../src/modules/auth/session-handoff');
const { loadAuthConfig } = require('../src/config/runtime');
// Optional read-only mode for a split checkout. Load only the two reviewed
// pure modules from an immutable revision, without checking out any files.
function loadClient() {
  if (!process.argv.includes('--pinned')) return require('../../frontend/src/features/auth/services/authContract.js');
  const { registerHooks } = require('node:module');
  const { execFileSync } = require('node:child_process');
  const ref = '4131b6559ca21264649995878a2ff006341de71f';
  const paths = new Map([
    ['../../frontend/src/features/auth/services/authContract.js', 'frontend/src/features/auth/services/authContract.js'],
    ['../../../services/apiError.js', 'frontend/src/services/apiError.js'],
  ]);
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (!paths.has(id)) return next(id, context);
      return { shortCircuit: true, url: 'snapshot:' + paths.get(id), format: 'module' };
    },
    load(url, context, next) {
      if (!url.startsWith('snapshot:')) return next(url, context);
      const source = execFileSync('git', ['--no-optional-locks', 'show', ref + ':' + url.slice(9)], { cwd: __dirname });
      return { shortCircuit: true, format: 'module', source };
    },
  });
  try {
    return require('../../frontend/src/features/auth/services/authContract.js');
  } finally {
    hooks.deregister();
  }
}

const client = loadClient();

test('frontend accepts server login, refresh, profile, logout and generic login failure', async () => {
  const key = () => randomBytes(32).toString('base64url');
  const config = loadAuthConfig({ AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key() });
  const tenantId = 'acme';
  const password = key();
  const identity = { id: 'user', email: 'member@example.org', status: 'active',
    passwordHash: await createPasswordService().hash(password) };
  let row;
  const auth = composeAuth({
    identityRepository: { findByEmail: () => identity, findById: () => identity, create: assert.fail },
    membershipRepositoryProvider: () => ({
      findByUserId: ({ userId }) => ({ tenantId, userId, role: 'member', status: 'active' }), create: assert.fail,
    }),
    sessionRepositoryProvider: () => ({
      create: args => (row = { ...args, sessionId: 's', revokedAt: null }),
      findById: () => row,
      findByRefreshTokenHash: ({ refreshTokenHash }) => row.refreshTokenHash === refreshTokenHash ? row : null,
      rotate: ({ newTokenHash }) => (row = { ...row, refreshTokenHash: newTokenHash }),
      revoke: () => (row = { ...row, revokedAt: new Date() }),
    }),
  }, config);
  let cookie;
  const handoff = createSessionHandoff(auth, token => { cookie = token; }, () => { cookie = null; });
  function wire(data) {
    const json = JSON.stringify({ success: true, data });
    assert.doesNotMatch(json, /refreshToken|passwordHash|refreshExpiresAt|sessionId/);
    assert.ok(!cookie || !json.includes(cookie));
    return { status: 200, payload: JSON.parse(json) };
  }
  const login = client.loginResponse(wire(await handoff.login({ tenantId, email: identity.email, password })));
  const original = cookie;
  const refresh = client.refreshResponse(wire(await handoff.refresh(tenantId, cookie)));
  assert.ok(original !== cookie && login.accessToken !== refresh.accessToken);
  const principal = await auth.authenticateAccessToken({ tenantId, accessToken: refresh.accessToken });
  const profile = await auth.getCurrentUser({ tenantId, userId: principal.userId });
  assert.deepEqual(client.profileResponse(wire(profile)).user, login.user);
  assert.deepEqual(client.logoutResponse(wire(await handoff.logout(tenantId, principal))), { loggedOut: true });
  assert.equal(cookie, null);
  await assert.rejects(handoff.login({ tenantId, email: identity.email, password: key() }), err => {
    assert.equal(client.authMessage({ status: err.statusCode, code: err.code }), 'Check your email and password.');
    return true;
  });
});
