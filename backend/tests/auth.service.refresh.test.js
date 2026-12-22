'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { createAuthService } = require('../src/modules/auth/auth.service');

function makeRefreshService(pepper, days) {
  const crypto = require('node:crypto');

  function digest(token) {
    if (typeof token !== 'string' || token.length !== 43 ||
        Buffer.from(token, 'base64url').toString('base64url') !== token) {
      throw new Error('AUTH_SESSION_INVALID');
    }
    return crypto.createHmac('sha256', pepper).update(token).digest('hex');
  }

  function generate() {
    const refreshToken = crypto.randomBytes(32).toString('base64url');
    return { refreshToken, refreshTokenHash: digest(refreshToken) };
  }

  return {
    generate,
    digest,
    deadline: () => new Date(Date.now() + days * 86400000),
  };
}

function makeTokenService(secret, issuer, audience, seconds) {
  const now = () => Math.floor(Date.now() / 1000);
  return {
    sign: (session) => {
      if (!session || !session.userId || !session.sessionId || !session.expiresAt) {
        throw new Error('AUTH_SESSION_INVALID');
      }
      const iat = now();
      const expiresIn = Math.min(seconds, Math.floor(session.expiresAt.getTime() / 1000) - iat);
      if (!(expiresIn > 0)) throw new Error('AUTH_SESSION_INVALID');
      return { accessToken: 'access-token', tokenType: 'Bearer', expiresIn };
    },
    verify: () => Object.freeze({
      sub: 'user-1',
      tenantId: 'tenant-1',
      sid: 'sess-1',
      jti: 'jti-1',
      iss: issuer,
      aud: audience,
      iat: now(),
      exp: now() + seconds,
    }),
  };
}

function makeDeps(overrides = {}) {
  const pepper = 'test-pepper-123';
  const refreshService = makeRefreshService(pepper, 7);
  const tokenService = makeTokenService('test-secret', 'tenantos', 'tenantos-api', 900);

  const tenantId = 'tenant-1';
  const userId = 'user-1';
  const sessionId = 'sess-1';
  const expiresAt = new Date(Date.now() + 100000);

  let rotateCount = 0;
  let rotateThrow = null;
  let rotateReturnNull = false;

  const sessionProvider = async () => ({
    create: async () => ({ tenantId, userId, sessionId, expiresAt, revokedAt: null }),
    findById: async () => ({ tenantId, userId, sessionId, expiresAt, revokedAt: null }),
    findByRefreshTokenHash: async () => ({ tenantId, userId, sessionId, expiresAt, revokedAt: null }),
    revoke: async () => ({ tenantId, userId, sessionId, expiresAt, revokedAt: new Date() }),
    rotate: async (args) => {
      rotateCount += 1;
      if (rotateThrow) throw rotateThrow;
      if (rotateReturnNull) return null;
      return { tenantId, userId, sessionId, expiresAt, revokedAt: null, refreshTokenHash: args.newTokenHash };
    },
  });

  const membershipProvider = async () => ({
    findByUserId: async () => ({ tenantId, userId, role: 'member', status: 'active' }),
    create: async () => ({ tenantId, userId, role: 'member', status: 'active' }),
  });

  const identityRepo = {
    findById: async () => ({ tenantId, userId, id: userId, email: 'user@example.com', status: 'active' }),
    findByEmail: async (query) => ({ tenantId, userId, id: userId, email: query.email || 'user@example.com', status: 'active', passwordHash: 'any' }),
    create: async () => ({ tenantId, userId, id: userId, email: 'user@example.com', status: 'active' }),
  };

  const deps = {
    identityRepository: identityRepo,
    membershipRepositoryProvider: membershipProvider,
    sessionRepositoryProvider: sessionProvider,
    passwordService: { hash: async () => 'hash', verify: async () => true },
    tokenService,
    refreshService,
    withRegistration: (scope, write) => write({
      identityRepository: identityRepo,
      membershipRepository: {
        create: async () => ({ tenantId: scope.tenantId, userId, role: 'member', status: 'active', tenantId: scope.tenantId, userId }),
      },
    }),
    ...overrides,
  };

  return {
    deps,
    rotateCalled: () => rotateCount,
    setRotateThrows: (value) => { rotateThrow = value instanceof Error ? value : new Error(value); },
    setRotateReturnsNull: (value) => { rotateReturnNull = !!value; },
    refreshService,
    tokenService,
  };
}

test('valid raw refresh token and matching hash: rotation proceeds and returns correct token', async () => {
  const result = makeDeps();
  const deps = result.deps;
  const refreshService = result.refreshService;

  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  const authService = createAuthService(deps);
  const { refreshToken } = refreshService.generate();
  const r = await authService.refreshSession({ tenantId: 'tenant-1', refreshToken });

  assert.equal(deps.rotateCalled(), 1);
  assert.equal(typeof r.accessToken, 'string');
  assert.equal(r.refreshToken.length, 43);
});

test('missing raw refresh token: rotation never called', async () => {
  const result = makeDeps();
  const deps = result.deps;

  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1' });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('empty raw refresh token: rotation never called', async () => {
  const result = makeDeps();
  const deps = result.deps;

  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1', refreshToken: '' });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('missing refresh-token hash: rotation never called', async () => {
  const result = makeDeps();
  const deps = result.deps;
  const refreshService = result.refreshService;

  const badRefreshToken = 'valid-token';
  const badHash = undefined;

  deps.refreshService = {
    generate: () => ({ refreshToken: badRefreshToken, refreshTokenHash: badHash }),
    digest: refreshService.digest,
    deadline: refreshService.deadline,
  };
  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1', refreshToken: badRefreshToken });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('malformed refresh-token hash: rotation never called', async () => {
  const result = makeDeps();
  const deps = result.deps;
  const refreshService = result.refreshService;

  const badRefreshToken = 'valid-token-that-is-not-43-bytes-long!aT';
  const badHash = 'not-a-valid-hash';

  deps.refreshService = {
    generate: () => ({ refreshToken: badRefreshToken, refreshTokenHash: badHash }),
    digest: refreshService.digest,
    deadline: refreshService.deadline,
  };
  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1', refreshToken: badRefreshToken });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('hash mismatch: rotation never called', async () => {
  const result = makeDeps();
  const deps = result.deps;
  const refreshService = result.refreshService;

  const badRefreshToken = 'valid-token-for-hash-mismatch-test-123456789012345678901234567';
  const badHash = '0'.repeat(64);

  deps.refreshService = {
    generate: () => ({ refreshToken: badRefreshToken, refreshTokenHash: badHash }),
    digest: refreshService.digest,
    deadline: refreshService.deadline,
  };
  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1', refreshToken: badRefreshToken });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('missing or invalid access token: rotation never called', async () => {
  const result = makeDeps();
  const deps = result.deps;

  deps.tokenService = {
    sign: () => ({ accessToken: '', tokenType: 'Bearer', expiresIn: 900 }),
    verify: () => ({}),
  };
  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1', refreshToken: 'valid-token' });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('sessions.rotate() throws: no successful refresh result returned', async () => {
  const result = makeDeps();
  const deps = result.deps;
  const refreshService = result.refreshService;

  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  deps.setRotateThrows(new Error('rotate failed'));
  const authService = createAuthService(deps);
  const { refreshToken } = refreshService.generate();

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1', refreshToken });
  });

  assert.equal(deps.rotateCalled(), 1);
});

test('sessions.rotate() returns invalid session: no successful refresh result returned', async () => {
  const result = makeDeps();
  const deps = result.deps;
  const refreshService = result.refreshService;

  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  deps.setRotateReturnsNull(true);
  const authService = createAuthService(deps);
  const { refreshToken } = refreshService.generate();

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1', refreshToken });
  });

  assert.equal(deps.rotateCalled(), 1);
});

test('validation failures do not invoke repository rotation', async () => {
  const result = makeDeps();
  const deps = result.deps;

  deps.rotateCalled = result.rotateCalled;
  deps.setRotateThrows = result.setRotateThrows;
  deps.setRotateReturnsNull = result.setRotateReturnsNull;

  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1' });
  });
  assert.equal(deps.rotateCalled(), 0);

  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1', refreshToken: '' });
  });
  assert.equal(deps.rotateCalled(), 0);
});

test('refresh rotation preserves the persisted session expiresAt (fixed absolute deadline)', async () => {
  const result = makeDeps();
  const deps = result.deps;
  const refreshService = result.refreshService;

  const originalExpiresAt = new Date(Date.now() + 100000);
  let rotateArgs = null;

  deps.sessionRepositoryProvider = async () => ({
    create: async () => ({ tenantId: 'tenant-1', userId: 'user-1', sessionId: 'sess-1', expiresAt: originalExpiresAt, revokedAt: null }),
    findById: async () => ({ tenantId: 'tenant-1', userId: 'user-1', sessionId: 'sess-1', expiresAt: originalExpiresAt, revokedAt: null }),
    findByRefreshTokenHash: async () => ({ tenantId: 'tenant-1', userId: 'user-1', sessionId: 'sess-1', expiresAt: originalExpiresAt, revokedAt: null }),
    revoke: async () => ({ tenantId: 'tenant-1', userId: 'user-1', sessionId: 'sess-1', expiresAt: originalExpiresAt, revokedAt: new Date() }),
    rotate: async (args) => {
      rotateArgs = args;
      return {
        tenantId: 'tenant-1', userId: 'user-1', sessionId: 'sess-1',
        expiresAt: originalExpiresAt, revokedAt: null, refreshTokenHash: args.newTokenHash,
      };
    },
  });

  const authService = createAuthService(deps);
  const { refreshToken } = refreshService.generate();
  const r = await authService.refreshSession({ tenantId: 'tenant-1', refreshToken });

  assert.equal(typeof r.accessToken, 'string');
  assert.equal(r.refreshToken.length, 43);
  assert.equal(rotateArgs.oldTokenHash, refreshService.digest(refreshToken));
  assert.equal(rotateArgs.newTokenHash, refreshService.digest(r.refreshToken));
  assert.equal(rotateArgs.expiresAt.getTime(), originalExpiresAt.getTime());
  assert.ok(rotateArgs.expiresAt.getTime() < Date.now() + 100000 + 1000);
});
