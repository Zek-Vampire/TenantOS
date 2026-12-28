'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createRepositories, identityMethods, membershipMethods, sessionMethods } = require('../src/modules/auth/repositories');
const { ServiceError } = require('../src/utils/service-error');
const { failure } = require('../src/modules/auth/errors');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMembershipRepo() {
  const calls = [];
  const repository = {
    findByUserId: async ({ userId, tenantId }) => {
      calls.push({ method: 'findByUserId', args: { userId, tenantId } });
      return {
        tenantId,
        userId,
        role: 'member',
        status: 'active',
      };
    },
    create: async ({ userId, tenantId, role, status }) => {
      calls.push({ method: 'create', args: { userId, tenantId, role, status } });
      return {
        tenantId,
        userId,
        role: role || 'member',
        status: status || 'active',
      };
    },
  };
  return { repository, calls };
}

function makeSessionRepo() {
  const calls = [];
  const repository = {
    create: async ({ userId, tenantId, refreshTokenHash, expiresAt }) => {
      calls.push({ method: 'create', args: { userId, tenantId, refreshTokenHash, expiresAt } });
      return {
        tenantId,
        userId,
        sessionId: 'session-created',
        expiresAt: new Date(expiresAt),
        revokedAt: null,
      };
    },
    findById: async ({ sessionId, tenantId }) => {
      calls.push({ method: 'findById', args: { sessionId, tenantId } });
      return {
        tenantId,
        userId: 'user-1',
        sessionId,
        expiresAt: new Date(Date.now() + 120000),
        revokedAt: null,
      };
    },
    findByRefreshTokenHash: async ({ refreshTokenHash, tenantId }) => {
      calls.push({ method: 'findByRefreshTokenHash', args: { refreshTokenHash, tenantId } });
      return {
        tenantId,
        userId: 'user-1',
        sessionId: 'session-1',
        expiresAt: new Date(Date.now() + 120000),
        revokedAt: null,
      };
    },
    rotate: async ({ sessionId, tenantId, expiresAt, oldTokenHash, newTokenHash }) => {
      calls.push({ method: 'rotate', args: { sessionId, tenantId, expiresAt, oldTokenHash, newTokenHash } });
      return {
        tenantId,
        userId: 'user-1',
        sessionId,
        expiresAt: new Date(expiresAt),
        revokedAt: null,
      };
    },
    revoke: async ({ sessionId, tenantId }) => {
      calls.push({ method: 'revoke', args: { sessionId, tenantId } });
      return {
        tenantId,
        userId: 'user-1',
        sessionId,
        expiresAt: new Date(Date.now() + 120000),
        revokedAt: new Date(),
      };
    },
  };
  return { repository, calls };
}

function makeRepositoryProvider(overrides = {}) {
  const membershipRepo = makeMembershipRepo();
  const sessionRepo = makeSessionRepo();
  const provider = {
    membershipRepositoryProvider: async ({ tenantId }) => membershipRepo.repository,
    sessionRepositoryProvider: async ({ tenantId }) => sessionRepo.repository,
    ...overrides,
  };
  return { provider, membershipRepo, sessionRepo };
}

function makeIdentityRepository(overrides = {}) {
  const repo = {
    findById: async ({ userId }) => {
      if (userId === 'user-1') return { id: 'user-1', email: 'user@example.com', status: 'active', passwordHash: 'hash' };
      return null;
    },
    findByEmail: async ({ email }) => {
      if (email === 'user@example.com') return { id: 'user-1', email: 'user@example.com', status: 'active', passwordHash: 'hash' };
      return null;
    },
    create: async ({ email, name, passwordHash }) => ({ id: 'user-1', email, name, status: 'active', passwordHash }),
    ...overrides,
  };
  return repo;
}

function makeRepositories(deps = {}) {
  const { provider: providerObj = makeRepositoryProvider(), identityRepository = makeIdentityRepository() } = deps;
  return createRepositories({
    ...deps,
    membershipRepositoryProvider: providerObj.provider.membershipRepositoryProvider,
    sessionRepositoryProvider: providerObj.provider.sessionRepositoryProvider,
    identityRepository,
  });
}

// ---------------------------------------------------------------------------
// createRepositories validation
// ---------------------------------------------------------------------------

test('repositories: createRepositories requires membershipRepositoryProvider', () => {
  assert.throws(
    () => createRepositories({ identityRepository: makeIdentityRepository() }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('repositories: createRepositories requires sessionRepositoryProvider', () => {
  assert.throws(
    () => createRepositories({ membershipRepositoryProvider: async () => ({}) }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      return true;
    }
  );
});

test('repositories: createRepositories requires identityRepository with identity methods', () => {
  assert.throws(
    () => createRepositories({
      membershipRepositoryProvider: async () => ({}),
      sessionRepositoryProvider: async () => ({}),
      identityRepository: {},
    }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      return true;
    }
  );
});

test('repositories: createRepositories returns expected shape', () => {
  const repos = makeRepositories();
  assert.equal(typeof repos.identity, 'function');
  assert.equal(typeof repos.memberships, 'function');
  assert.equal(typeof repos.sessions, 'function');
  assert.equal(Object.keys(repos).length, 3);
});

// ---------------------------------------------------------------------------
// identityMethods export
// ---------------------------------------------------------------------------

test('repositories: identityMethods exports expected method names', () => {
  assert.deepEqual(identityMethods, ['findById', 'findByEmail', 'create']);
});

test('repositories: membershipMethods exports expected method names', () => {
  assert.deepEqual(membershipMethods, ['findByUserId', 'create']);
});

test('repositories: sessionMethods exports expected method names', () => {
  assert.deepEqual(sessionMethods, ['create', 'findById', 'findByRefreshTokenHash', 'rotate', 'revoke']);
});

// ---------------------------------------------------------------------------
// identity
// ---------------------------------------------------------------------------

test('repositories: identity finds user by email', async () => {
  const repos = makeRepositories();
  const user = await repos.identity({ email: 'user@example.com' });
  assert.deepEqual(user, {
    id: 'user-1',
    email: 'user@example.com',
    status: 'active',
    passwordHash: 'hash',
  });
});

test('repositories: identity finds user by id', async () => {
  const repos = makeRepositories();
  const user = await repos.identity({ userId: 'user-1' });
  // identity() does not return passwordHash when looked up by id (only by email)
  assert.deepEqual(user, {
    id: 'user-1',
    email: 'user@example.com',
    status: 'active',
  });
});

test('repositories: identity returns null for missing user by email', async () => {
  const repos = makeRepositories();
  const user = await repos.identity({ email: 'nonexistent@example.com' });
  assert.equal(user, null);
});

test('repositories: identity returns null for missing user by id', async () => {
  const repos = makeRepositories();
  const user = await repos.identity({ userId: 'user-nonexistent' });
  assert.equal(user, null);
});

test('repositories: identity validates result shape and throws REPOSITORY_FAILURE on malformed', async () => {
  const identityRepository = makeIdentityRepository();
  identityRepository.findByEmail = async () => ({ id: 'user-1', email: 'user@example.com' });
  const repos = createRepositories({
    identityRepository,
    membershipRepositoryProvider: async () => ({}),
    sessionRepositoryProvider: async () => ({}),
  });
  await assert.rejects(
    () => repos.identity({ email: 'user@example.com' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_REPOSITORY_FAILURE');
      return true;
    }
  );
});

// ---------------------------------------------------------------------------
// memberships(tenantId)
// ---------------------------------------------------------------------------

test('repositories: memberships returns scoped repository with methods', async () => {
  const repos = makeRepositories();
  const memberships = await repos.memberships('tenant-acme-001');
  assert.equal(typeof memberships.findByUserId, 'function');
  assert.equal(typeof memberships.create, 'function');
  assert.equal(Object.keys(memberships).length, 2);
});

test('repositories: memberships rejects invalid tenantId', async () => {
  const repos = makeRepositories();
  await assert.rejects(
    () => repos.memberships(''),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});

test('repositories: memberships propagates tenantId to findByUserId', async () => {
  const { provider, membershipRepo } = makeRepositoryProvider();
  const repos = createRepositories({
    membershipRepositoryProvider: provider.membershipRepositoryProvider,
    sessionRepositoryProvider: async () => ({}),
    identityRepository: makeIdentityRepository(),
  });
  const memberships = await repos.memberships('tenant-acme-001');
  await memberships.findByUserId({ userId: 'user-1', tenantId: 'tenant-acme-001' });
  const call = membershipRepo.calls[0];
  assert.equal(call.args.tenantId, 'tenant-acme-001');
});

test('repositories: memberships propagates tenantId to create', async () => {
  const { provider, membershipRepo } = makeRepositoryProvider();
  const repos = createRepositories({
    membershipRepositoryProvider: provider.membershipRepositoryProvider,
    sessionRepositoryProvider: async () => ({}),
    identityRepository: makeIdentityRepository(),
  });
  const memberships = await repos.memberships('tenant-acme-001');
  await memberships.create({ userId: 'user-1', tenantId: 'tenant-acme-001' });
  const call = membershipRepo.calls[0];
  assert.equal(call.args.tenantId, 'tenant-acme-001');
});

test('repositories: memberships rejects cross-tenant access', async () => {
  const { provider, membershipRepo } = makeRepositoryProvider();
  const repos = createRepositories({
    membershipRepositoryProvider: provider.membershipRepositoryProvider,
    sessionRepositoryProvider: async () => ({}),
    identityRepository: makeIdentityRepository(),
  });
  const memberships = await repos.memberships('tenant-acme-001');
  await assert.rejects(
    () => memberships.findByUserId({ userId: 'user-1', tenantId: 'tenant-other-999' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});

// ---------------------------------------------------------------------------
// sessions(tenantId)
// ---------------------------------------------------------------------------

test('repositories: sessions returns scoped repository with methods', async () => {
  const repos = makeRepositories();
  const sessions = await repos.sessions('tenant-acme-001');
  assert.equal(typeof sessions.create, 'function');
  assert.equal(typeof sessions.findById, 'function');
  assert.equal(typeof sessions.findByRefreshTokenHash, 'function');
  assert.equal(typeof sessions.rotate, 'function');
  assert.equal(typeof sessions.revoke, 'function');
  assert.equal(Object.keys(sessions).length, 5);
});

test('repositories: sessions rejects invalid tenantId', async () => {
  const repos = makeRepositories();
  await assert.rejects(
    () => repos.sessions(''),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});

test('repositories: sessions propagates tenantId to findById', async () => {
  const { provider, sessionRepo } = makeRepositoryProvider();
  const repos = createRepositories({
    membershipRepositoryProvider: async () => ({}),
    sessionRepositoryProvider: provider.sessionRepositoryProvider,
    identityRepository: makeIdentityRepository(),
  });
  const sessions = await repos.sessions('tenant-acme-001');
  await sessions.findById({ sessionId: 'session-1', tenantId: 'tenant-acme-001' });
  const call = sessionRepo.calls[0];
  assert.equal(call.args.tenantId, 'tenant-acme-001');
});

test('repositories: sessions propagates tenantId to findByRefreshTokenHash', async () => {
  const { provider, sessionRepo } = makeRepositoryProvider();
  const repos = createRepositories({
    membershipRepositoryProvider: async () => ({}),
    sessionRepositoryProvider: provider.sessionRepositoryProvider,
    identityRepository: makeIdentityRepository(),
  });
  const sessions = await repos.sessions('tenant-acme-001');
  await sessions.findByRefreshTokenHash({ refreshTokenHash: 'hash-1', tenantId: 'tenant-acme-001' });
  const call = sessionRepo.calls[0];
  assert.equal(call.args.tenantId, 'tenant-acme-001');
});

test('repositories: sessions propagates tenantId to create', async () => {
  const { provider, sessionRepo } = makeRepositoryProvider();
  const repos = createRepositories({
    membershipRepositoryProvider: async () => ({}),
    sessionRepositoryProvider: provider.sessionRepositoryProvider,
    identityRepository: makeIdentityRepository(),
  });
  const sessions = await repos.sessions('tenant-acme-001');
  await sessions.create({ userId: 'user-1', refreshTokenHash: 'hash', expiresAt: new Date(), tenantId: 'tenant-acme-001' });
  const call = sessionRepo.calls[0];
  assert.equal(call.args.tenantId, 'tenant-acme-001');
});

test('repositories: sessions propagates tenantId to rotate', async () => {
  const { provider, sessionRepo } = makeRepositoryProvider();
  const repos = createRepositories({
    membershipRepositoryProvider: async () => ({}),
    sessionRepositoryProvider: provider.sessionRepositoryProvider,
    identityRepository: makeIdentityRepository(),
  });
  const sessions = await repos.sessions('tenant-acme-001');
  await sessions.rotate({ sessionId: 'session-1', expiresAt: new Date(), oldTokenHash: 'old', newTokenHash: 'new', tenantId: 'tenant-acme-001' });
  const call = sessionRepo.calls[0];
  assert.equal(call.args.tenantId, 'tenant-acme-001');
});

test('repositories: sessions propagates tenantId to revoke', async () => {
  const { provider, sessionRepo } = makeRepositoryProvider();
  const repos = createRepositories({
    membershipRepositoryProvider: async () => ({}),
    sessionRepositoryProvider: provider.sessionRepositoryProvider,
    identityRepository: makeIdentityRepository(),
  });
  const sessions = await repos.sessions('tenant-acme-001');
  await sessions.revoke({ sessionId: 'session-1', tenantId: 'tenant-acme-001' });
  const call = sessionRepo.calls[0];
  assert.equal(call.args.tenantId, 'tenant-acme-001');
});

test('repositories: sessions rejects cross-tenant access', async () => {
  const { provider, sessionRepo } = makeRepositoryProvider();
  const repos = createRepositories({
    membershipRepositoryProvider: async () => ({}),
    sessionRepositoryProvider: provider.sessionRepositoryProvider,
    identityRepository: makeIdentityRepository(),
  });
  const sessions = await repos.sessions('tenant-acme-001');
  await assert.rejects(
    () => sessions.findById({ sessionId: 'session-1', tenantId: 'tenant-other-999' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});

// ---------------------------------------------------------------------------
// readStorage error wrapping
// ---------------------------------------------------------------------------

test('repositories: repository errors are wrapped as REPOSITORY_FAILURE', async () => {
  const { provider } = makeRepositoryProvider();
  const failingRepo = {
    create: async () => {},
    findById: async () => { throw new Error('database connection failed'); },
    findByRefreshTokenHash: async () => {},
    rotate: async () => {},
    revoke: async () => {},
  };
  const repos = createRepositories({
    membershipRepositoryProvider: async () => ({}),
    sessionRepositoryProvider: async () => failingRepo,
    identityRepository: makeIdentityRepository(),
  });
  const sessions = await repos.sessions('tenant-acme-001');
  await assert.rejects(
    () => sessions.findById({ sessionId: 'session-1', tenantId: 'tenant-acme-001' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_REPOSITORY_FAILURE');
      return true;
    }
  );
});

test('repositories: AUTH errors from repository pass through unchanged', async () => {
  const { provider } = makeRepositoryProvider();
  const failingRepo = {
    create: async () => { throw failure('TENANT_MISMATCH'); },
    findById: async () => { throw failure('TENANT_MISMATCH'); },
    findByRefreshTokenHash: async () => { throw failure('TENANT_MISMATCH'); },
    rotate: async () => { throw failure('TENANT_MISMATCH'); },
    revoke: async () => { throw failure('TENANT_MISMATCH'); },
  };
  const repos = createRepositories({
    membershipRepositoryProvider: async () => ({}),
    sessionRepositoryProvider: async () => failingRepo,
    identityRepository: makeIdentityRepository(),
  });
  const sessions = await repos.sessions('tenant-acme-001');
  await assert.rejects(
    () => sessions.findById({ sessionId: 'session-1' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});
