'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRbacStorage } = require('../../src/repositories/rbac-storage');

const TENANT_ID = 'a'.repeat(24);
const DATABASE_NAME = 'test_db';

function createFakeModels() {
  const sharedDb = { name: DATABASE_NAME, collection: () => ({}) };
  return {
    Role: { modelName: 'Role', db: sharedDb, collection: { name: 'roles' } },
    Permission: { modelName: 'Permission', db: sharedDb, collection: { name: 'permissions' } },
    RolePermission: { modelName: 'RolePermission', db: sharedDb, collection: { name: 'rolepermissions' } },
    Membership: { modelName: 'Membership', db: sharedDb, collection: { name: 'memberships' } },
    Session: { modelName: 'Session', db: sharedDb, collection: { name: 'sessions' } },
  };
}

test('createRbacStorage accepts valid tenantId, models, and masterConnection', () => {
  const storage = createRbacStorage({
    tenantId: TENANT_ID,
    models: createFakeModels(),
    masterConnection: {
      readyState: 1,
      db: { name: DATABASE_NAME, collection: () => ({}) },
      getClient: () => ({}),
    },
    autoSeed: false,
  });

  assert.ok(storage);
  assert.equal(typeof storage.initialize, 'function');
  assert.equal(typeof storage.read, 'function');
  assert.equal(typeof storage.write, 'function');
});

test('createRbacStorage rejects invalid tenantId', () => {
  assert.throws(
    () => createRbacStorage({
      tenantId: 'invalid',
      models: createFakeModels(),
      masterConnection: {
        readyState: 1,
        db: { name: DATABASE_NAME, collection: () => ({}) },
        getClient: () => ({}),
      },
      autoSeed: false,
    }),
    { code: 'TENANT_SCOPE_VIOLATION' }
  );
});

test('createRbacStorage rejects empty models', () => {
  assert.throws(
    () => createRbacStorage({
      tenantId: TENANT_ID,
      models: {},
      masterConnection: {
        readyState: 1,
        db: { name: DATABASE_NAME, collection: () => ({}) },
        getClient: () => ({}),
      },
      autoSeed: false,
    }),
    { code: 'DATABASE_OPERATION_FAILED' }
  );
});

test('protect() passes TRANSACTIONS_REQUIRED through unchanged through write()', async () => {
  const storage = createRbacStorage({
    tenantId: TENANT_ID,
    models: createFakeModels(),
    masterConnection: {
      readyState: 1,
      db: {
        name: DATABASE_NAME,
        databaseName: 'master_db',
        collection: () => ({
          findOne: async (filter) => {
            if (filter._id && String(filter._id) === TENANT_ID &&
                filter.status === 'active' &&
                filter['_internal.database'] === DATABASE_NAME) {
              return { _id: TENANT_ID, status: 'active', _internal: { database: DATABASE_NAME } };
            }
            return null;
          },
        }),
        admin: () => ({ command: async () => ({}) }),
      },
      getClient: () => ({}),
    },
    autoSeed: false,
  });

  try {
    await storage.write({ tenantId: TENANT_ID }, async () => {
      const error = new Error('Transaction-capable MongoDB deployment required');
      error.code = 'TRANSACTIONS_REQUIRED';
      throw error;
    });
    assert.fail('Expected write() to reject');
  } catch (e) {
    assert.equal(e.code, 'TRANSACTIONS_REQUIRED');
  }
});

test('protect() passes LAST_OWNER_PROTECTED through unchanged through write()', async () => {
  const tenant = { _id: TENANT_ID, status: 'active', _internal: { database: DATABASE_NAME } };
  const collections = { collection: () => ({}) };
  const session = {
    withTransaction: async (work) => work(),
    endSession: async () => {},
  };
  const client = { startSession: () => session, db: () => collections };
  const storage = createRbacStorage({
    tenantId: TENANT_ID,
    models: createFakeModels(),
    masterConnection: {
      readyState: 1,
      db: {
        name: DATABASE_NAME,
        databaseName: 'master_db',
        admin: () => ({ command: async () => ({ setName: 'rs', logicalSessionTimeoutMinutes: 30 }) }),
        collection: () => ({
          findOne: async () => tenant,
          updateOne: async () => ({ matchedCount: 1 }),
        }),
      },
      getClient: () => client,
    },
    autoSeed: false,
  });

  await assert.rejects(storage.write({ tenantId: TENANT_ID }, async () => {
    const error = new Error('Last active owner is protected');
    error.code = 'LAST_OWNER_PROTECTED';
    throw error;
  }), { code: 'LAST_OWNER_PROTECTED' });
});

test('write exposes the tenant sessions collection from the transaction client with the same transaction session', async () => {
  const tenant = { _id: TENANT_ID, status: 'active', _internal: { database: DATABASE_NAME } };
  const createdCollections = [];
  const tenantDb = {
    databaseName: DATABASE_NAME,
    collection: (name) => {
      const value = { name };
      createdCollections.push(value);
      return value;
    },
  };
  const transactionSession = {
    withTransaction: async (work) => work(),
    endSession: async () => {},
  };
  const client = {
    startSession: () => transactionSession,
    db: (name) => {
      assert.equal(name, DATABASE_NAME);
      return tenantDb;
    },
  };
  const storage = createRbacStorage({
    tenantId: TENANT_ID,
    models: createFakeModels(),
    masterConnection: {
      readyState: 1,
      db: {
        name: DATABASE_NAME,
        databaseName: 'master_db',
        admin: () => ({ command: async () => ({ setName: 'rs', logicalSessionTimeoutMinutes: 30 }) }),
        collection: () => ({
          findOne: async () => tenant,
          updateOne: async () => ({ matchedCount: 1 }),
        }),
      },
      getClient: () => client,
    },
    autoSeed: false,
  });

  const observed = await storage.write({ tenantId: TENANT_ID }, async (work) => {
    assert.equal(work.session, transactionSession);
    assert.equal(work.sessions, createdCollections.find(item => item.name === 'sessions'));
    assert.ok(work.sessions);
    return { ok: true, data: { observed: true } };
  });
  assert.equal(observed.ok, true);
});
