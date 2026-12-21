'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createAuthStorage } = require('../src/modules/auth/storage-adapter');
const { ServiceError } = require('../src/utils/service-error');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMethodRecorder(type) {
  const calls = [];
  const repository = {
    create: async args => {
      calls.push({ method: 'create', args });
      return {
        tenantId: args.tenantId,
        userId: args.userId,
        role: args.role || 'member',
        status: args.status || 'active',
      };
    },
    findById: async args => {
      calls.push({ method: 'findById', args });
      return {
        tenantId: args.tenantId,
        userId: 'user-1',
        sessionId: args.sessionId,
        expiresAt: new Date(Date.now() + 120000),
        revokedAt: null,
      };
    },
    findByRefreshTokenHash: async args => {
      calls.push({ method: 'findByRefreshTokenHash', args });
      return {
        tenantId: args.tenantId,
        userId: 'user-1',
        sessionId: 'session-1',
        expiresAt: new Date(Date.now() + 120000),
        revokedAt: null,
      };
    },
    rotate: async args => {
      calls.push({ method: 'rotate', args });
      return {
        tenantId: args.tenantId,
        userId: 'user-1',
        sessionId: args.sessionId,
        expiresAt: args.expiresAt,
        revokedAt: null,
      };
    },
    revoke: async args => {
      calls.push({ method: 'revoke', args });
      return {
        tenantId: args.tenantId,
        userId: 'user-1',
        sessionId: args.sessionId,
        revokedAt: new Date(),
      };
    },
    findByUserId: async args => {
      calls.push({ method: 'findByUserId', args });
      return {
        tenantId: args.tenantId,
        userId: args.userId,
        role: 'member',
        status: 'active',
      };
    },
  };
  return { repository, calls };
}

function makeDatabasePackage(overrides = {}) {
  const membershipRepo = makeMethodRecorder();
  const sessionRepo = makeMethodRecorder();
  const database = {
    createMembershipRepository: async ({ Membership, tenantId }) => membershipRepo.repository,
    createSessionRepository: async ({ Session, tenantId }) => sessionRepo.repository,
    withRegistration: async ({ tenantId, identityRepository, Membership }, write) => {
      return await write({
        identityRepository,
        membershipRepository: {
          create: async args => {
            membershipRepo.calls.push({ method: 'create', args: { ...args, tenantId } });
            return { id: 'created-id', ...args, tenantId };
          },
        },
      });
    },
    ...overrides,
  };
  return { database, membershipRepo, sessionRepo };
}

function makeProvider(overrides = {}) {
  const provider = {
    getTenantModels: async tenant => ({
      Membership: { modelName: 'Membership' },
      Session: { modelName: 'Session' },
      ...overrides,
    }),
    ...overrides,
  };
  return provider;
}

function makeMaster(overrides = {}) {
  const activeTenant = Object.freeze({
    id: 'tenant-acme-001',
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'active',
    _internal: { database: 'tenant_acme_db' },
  });
  const master = {
    identityRepository: {
      findById: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }),
      findByEmail: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active', passwordHash: 'hash' }),
      create: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }),
    },
    tenantRepository: {
      findById: async ({ tenantId }) => {
        if (tenantId === 'tenant-acme-001') return activeTenant;
        return null;
      },
    },
    ...overrides,
  };
  return master;
}

// ---------------------------------------------------------------------------
// createAuthStorage validation
// ---------------------------------------------------------------------------

test('storage adapter: createAuthStorage requires database with createMembershipRepository', () => {
  const provider = makeProvider();
  const master = makeMaster();
  assert.throws(
    () => createAuthStorage({ database: {}, master, provider, masterName: 'tenantos_master' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('storage adapter: createAuthStorage requires provider with getTenantModels', () => {
  const database = makeDatabasePackage().database;
  const master = makeMaster();
  assert.throws(
    () => createAuthStorage({ database, master, provider: {}, masterName: 'tenantos_master' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      return true;
    }
  );
});

test('storage adapter: createAuthStorage requires master.identityRepository with identity methods', () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = { tenantRepository: { findById: async () => null } };
  assert.throws(
    () => createAuthStorage({ database, master, provider, masterName: 'tenantos_master' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      return true;
    }
  );
});

test('storage adapter: createAuthStorage requires master.tenantRepository.findById', () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = { identityRepository: { findById: async () => null, findByEmail: async () => null, create: async () => null } };
  assert.throws(
    () => createAuthStorage({ database, master, provider, masterName: 'tenantos_master' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      return true;
    }
  );
});

test('storage adapter: createAuthStorage requires valid masterName', () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster();
  assert.throws(
    () => createAuthStorage({ database, master, provider, masterName: '' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      return true;
    }
  );
});

test('storage adapter: createAuthStorage returns expected shape', () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  assert.equal(typeof storage.identityRepository, 'object');
  assert.equal(typeof storage.registrationPolicy, 'undefined');
  assert.equal(typeof storage.membershipRepositoryProvider, 'function');
  assert.equal(typeof storage.sessionRepositoryProvider, 'function');
  assert.equal(typeof storage.withRegistration, 'function');
});

// ---------------------------------------------------------------------------
// resolveTenantById
// ---------------------------------------------------------------------------

test('storage adapter: resolveTenantById rejects invalid tenantId', async () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  await assert.rejects(
    () => storage.membershipRepositoryProvider({ tenantId: '' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});

test('storage adapter: resolveTenantById rejects missing tenant', async () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  await assert.rejects(
    () => storage.membershipRepositoryProvider({ tenantId: 'tenant-nonexistent' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});

test('storage adapter: resolveTenantById rejects inactive tenant', async () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster({
    tenantRepository: {
      findById: async () => Object.freeze({
        id: 'tenant-inactive',
        slug: 'inactive',
        name: 'Inactive Tenant',
        status: 'suspended',
        _internal: { database: 'tenant_inactive_db' },
      }),
    },
  });
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  await assert.rejects(
    () => storage.membershipRepositoryProvider({ tenantId: 'tenant-inactive' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});

test('storage adapter: resolveTenantById rejects malformed tenant record', async () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster({
    tenantRepository: {
      findById: async () => Object.freeze({ id: 'tenant-bad', slug: 'bad' }),
    },
  });
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  await assert.rejects(
    () => storage.membershipRepositoryProvider({ tenantId: 'tenant-bad' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_REPOSITORY_FAILURE');
      return true;
    }
  );
});

test('storage adapter: resolveTenantById rejects invalid tenant database name', async () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster({
    tenantRepository: {
      findById: async () => Object.freeze({
        id: 'tenant-bad-db',
        slug: 'bad-db',
        name: 'Bad DB Tenant',
        status: 'active',
        _internal: { database: 'admin' },
      }),
    },
  });
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  await assert.rejects(
    () => storage.membershipRepositoryProvider({ tenantId: 'tenant-bad-db' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_REPOSITORY_FAILURE');
      return true;
    }
  );
});

// ---------------------------------------------------------------------------
// membershipRepositoryProvider
// ---------------------------------------------------------------------------

test('storage adapter: membershipRepositoryProvider returns scoped repository with methods', async () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  const repo = await storage.membershipRepositoryProvider({ tenantId: 'tenant-acme-001' });
  assert.equal(typeof repo.findByUserId, 'function');
  assert.equal(typeof repo.create, 'function');
  assert.equal(Object.keys(repo).length, 2);
});

test('storage adapter: membershipRepositoryProvider rejects missing tenantId', async () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  await assert.rejects(
    () => storage.membershipRepositoryProvider({}),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});

test('storage adapter: membershipRepositoryProvider binds tenantId to method calls', async () => {
  const { database, membershipRepo } = makeDatabasePackage();
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  const repo = await storage.membershipRepositoryProvider({ tenantId: 'tenant-acme-001' });
  await repo.findByUserId({ userId: 'user-1', tenantId: 'tenant-acme-001' });
  assert.equal(membershipRepo.calls.length, 1);
  assert.equal(membershipRepo.calls[0].method, 'findByUserId');
  assert.equal(membershipRepo.calls[0].args.tenantId, 'tenant-acme-001');
  assert.equal(membershipRepo.calls[0].args.userId, 'user-1');
});

test('storage adapter: membershipRepositoryProvider rejects cross-tenant method calls', async () => {
  const { database, membershipRepo } = makeDatabasePackage();
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  const repo = await storage.membershipRepositoryProvider({ tenantId: 'tenant-acme-001' });
  assert.throws(
    () => repo.findByUserId({ userId: 'user-1', tenantId: 'tenant-other-999' }),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'AUTH_TENANT_MISMATCH');
      return true;
    }
  );
});

// ---------------------------------------------------------------------------
// sessionRepositoryProvider
// ---------------------------------------------------------------------------

test('storage adapter: sessionRepositoryProvider returns scoped repository with methods', async () => {
  const database = makeDatabasePackage().database;
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  const repo = await storage.sessionRepositoryProvider({ tenantId: 'tenant-acme-001' });
  assert.equal(typeof repo.create, 'function');
  assert.equal(typeof repo.findById, 'function');
  assert.equal(typeof repo.findByRefreshTokenHash, 'function');
  assert.equal(typeof repo.rotate, 'function');
  assert.equal(typeof repo.revoke, 'function');
  assert.equal(Object.keys(repo).length, 5);
});

test('storage adapter: sessionRepositoryProvider binds tenantId to method calls', async () => {
  const { database, sessionRepo } = makeDatabasePackage();
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  const repo = await storage.sessionRepositoryProvider({ tenantId: 'tenant-acme-001' });
  await repo.findById({ sessionId: 'session-1', tenantId: 'tenant-acme-001' });
  assert.equal(sessionRepo.calls.length, 1);
  assert.equal(sessionRepo.calls[0].method, 'findById');
  assert.equal(sessionRepo.calls[0].args.tenantId, 'tenant-acme-001');
  assert.equal(sessionRepo.calls[0].args.sessionId, 'session-1');
});

// ---------------------------------------------------------------------------
// withRegistration
// ---------------------------------------------------------------------------

test('storage adapter: withRegistration calls write with tenant-scoped repositories', async () => {
  const { database } = makeDatabasePackage();
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  let capturedIdentityRepository;
  let capturedMembershipRepository;
  const result = await storage.withRegistration(
    { tenantId: 'tenant-acme-001' },
    ({ identityRepository, membershipRepository }) => {
      capturedIdentityRepository = identityRepository;
      capturedMembershipRepository = membershipRepository;
      return { written: true };
    }
  );
  assert.equal(result.written, true);
  assert.ok(capturedIdentityRepository);
  assert.equal(typeof capturedMembershipRepository.create, 'function');
});

test('storage adapter: withRegistration propagates tenantId to membership create', async () => {
  const { database, membershipRepo } = makeDatabasePackage();
  const provider = makeProvider();
  const master = makeMaster();
  const storage = createAuthStorage({ database, master, provider, masterName: 'tenantos_master' });
  await storage.withRegistration(
    { tenantId: 'tenant-acme-001' },
    ({ membershipRepository }) => membershipRepository.create({ userId: 'user-1', tenantId: 'tenant-acme-001' })
  );
  assert.equal(membershipRepo.calls.length, 1);
  assert.equal(membershipRepo.calls[0].method, 'create');
  assert.equal(membershipRepo.calls[0].args.tenantId, 'tenant-acme-001');
  assert.equal(membershipRepo.calls[0].args.userId, 'user-1');
});
