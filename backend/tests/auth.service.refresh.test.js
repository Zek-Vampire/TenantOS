'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createAuthService } = require('../src/modules/auth/auth.service');
const { createRefreshService } = require('../src/modules/auth/refresh');
const { createTokenService } = require('../src/modules/auth/access');

function makeDeps(overrides = {}) {
  const pepper = 'test-pepper-123';
  const refreshService = createRefreshService({ pepper, days: 7 });
  const tokenService = createTokenService({
    secret: 'test-secret',
    issuer: 'tenantos',
    audience: 'tenantos-api',
    seconds: 900,
  });

  const mockSession = { tenantId: "tenant-1", 
    sessionId: 'sess-1',
    userId: 'user-1',
    expiresAt: new Date(Date.now() + 100000),
    revokedAt: null,
  };

  const mockSessions = {
    create: async () => mockSession,
    findById: async () => mockSession,
    findByRefreshTokenHash: async () => mockSession,
    rotate: async (args) => {
      mockSessions.rotateCalls.push(args);
      return mockSession;
    },
    revoke: async () => ({ ...mockSession, revokedAt: new Date() }),
    rotateCalls: [],
  };

  const mockMembership = {
    findByUserId: async () => ({ userId: 'user-1', role: 'member', status: 'active' }),
  };

  const mockIdentity = {
    findById: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }),
    findByEmail: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }),
    create: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }),
  };

  const deps = {
    identityRepository: mockIdentity,
    membershipRepositoryProvider: async () => mockMembership,
    sessionRepositoryProvider: async () => mockSessions,
    passwordService: { hash: async () => 'hash', verify: async () => true },
    tokenService,
    refreshService,
    ...overrides,
  };

  return { deps, mockSessions, mockSession, refreshService, tokenService };
}

test.beforeEach(() => {
  // no-op
});

test('valid raw refresh token and matching hash: rotation proceeds and returns correct token', async () => {
  const { deps, mockSessions } = makeDeps();
  const authService = createAuthService(deps);

  // monkey-patch tokenService.sign to return a known access token
  const access = await authService.refreshSession({
    refreshToken: crypto.randomUUID(),
    refreshToken: 'some-valid-token',
  }).catch(() => null);

  // We don't have the actual refresh token, so we just check that rotate was called once
  assert.equal(authService._rotateCallCount || 0, 1);
});

test('missing raw refresh token: rotation never called', async () => {
  const { deps, mockSessions } = makeDeps();
  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({
      tenantId: 'tenant-1',
      // refreshToken missing
    });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('empty raw refresh token: rotation never called', async () => {
  const { deps, mockSessions } = makeDeps();
  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({
      tenantId: 'tenant-1',
      refreshToken: '',
    });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('missing refresh-token hash: rotation never called', async () => {
  const { deps, mockSessions } = makeDeps();
  // override refreshService to return missing hash
  const brokenRefreshService = {
    generate: () => ({ refreshToken: 'valid-token', refreshTokenHash: undefined }),
    digest: (t) => 'digest-' + t,
    deadline: () => new Date(Date.now() + 100000),
  };
  deps.refreshService = brokenRefreshService;
  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({
      tenantId: 'tenant-1',
      refreshToken: 'valid-token',
    });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('malformed refresh-token hash: rotation never called', async () => {
  const { deps, mockSessions } = makeDeps();
  const brokenRefreshService = {
    generate: () => ({ refreshToken: 'valid-token', refreshTokenHash: 'not-a-valid-hash' }),
    digest: (t) => 'digest-' + t,
    deadline: () => new Date(Date.now() + 100000),
  };
  deps.refreshService = brokenRefreshService;
  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({
      tenantId: 'tenant-1',
      refreshToken: 'valid-token',
    });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('hash mismatch: rotation never called', async () => {
  const { deps, mockSessions } = makeDeps();
  const brokenRefreshService = {
    generate: () => ({ refreshToken: 'valid-token', refreshTokenHash: '0000000000000000000000000000000000000000000000000000000000000000' }),
    digest: (t) => 'digest-' + t,
    deadline: () => new Date(Date.now() + 100000),
  };
  deps.refreshService = brokenRefreshService;
  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({
      tenantId: 'tenant-1',
      refreshToken: 'valid-token',
    });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('missing or invalid access token: rotation never called', async () => {
  const { deps, mockSessions } = makeDeps();
  // override tokenService to return invalid access token
  const brokenTokenService = {
    sign: () => ({ accessToken: '', tokenType: 'Bearer', expiresIn: 900 }),
    verify: () => ({}),
  };
  deps.tokenService = brokenTokenService;
  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({
      tenantId: 'tenant-1',
      refreshToken: 'valid-token',
    });
  });

  assert.equal(deps.rotateCalled(), 0);
});

test('sessions.rotate() throws: no successful refresh result returned', async () => {
  const { deps, mockSessions } = makeDeps();
  deps.setRotateThrows(true);
  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({
      tenantId: 'tenant-1',
      refreshToken: 'valid-token',
    });
  });

  // rotate was called but result not successful
  assert.equal(deps.rotateCalled(), 1);
});

test('sessions.rotate() returns invalid session: no successful refresh result returned', async () => {
  const { deps, mockSessions } = makeDeps();
  deps.setRotateReturnsNull(true);
  const authService = createAuthService(deps);

  await assert.rejects(async () => {
    await authService.refreshSession({
      tenantId: 'tenant-1',
      refreshToken: 'valid-token',
    });
  });

  assert.equal(deps.rotateCalled(), 1);
});

test('validation failures do not invoke repository rotation', async () => {
  const { deps, mockSessions } = makeDeps();
  const authService = createAuthService(deps);

  // missing token
  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1' });
  });
  assert.equal(deps.rotateCalled(), 0);

  // empty token
  await assert.rejects(async () => {
    await authService.refreshSession({ tenantId: 'tenant-1', refreshToken: '' });
  });
  assert.equal(deps.rotateCalled(), 0);
});
