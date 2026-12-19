'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  createMasterDatabaseProvider,
} = require('../../src/database/master-database-provider');

function createMasterConnection() {
  return {
    models: {},

    model(name, schema, collection) {
      if (this.models[name]) {
        return this.models[name];
      }

      const model = {
        modelName: name,
        schema,
        collection,

        findOne() {
          throw new Error('Database query not configured in this test');
        },

        async create() {
          throw new Error('Database creation not configured in this test');
        },
      };

      this.models[name] = model;
      return model;
    },
  };
}

test('registers Tenant, TenantBranding and Identity on the same master connection', () => {
  const masterConnection = createMasterConnection();

  const provider = createMasterDatabaseProvider({
    masterConnection,
  });

  assert.strictEqual(provider.Tenant, masterConnection.models.Tenant);
  assert.strictEqual(provider.TenantBranding, masterConnection.models.TenantBranding);
  assert.strictEqual(provider.Identity, masterConnection.models.Identity);

  assert.ok(provider.Tenant);
  assert.ok(provider.TenantBranding);
  assert.ok(provider.Identity);

  assert.equal(Object.keys(masterConnection.models).length, 3);
});

test('creates all master repositories', () => {
  const masterConnection = createMasterConnection();

  const provider = createMasterDatabaseProvider({
    masterConnection,
  });

  assert.equal(typeof provider.tenantRepository.findBySlug, 'function');
  assert.equal(typeof provider.tenantBrandingRepository.findByTenantId, 'function');
  assert.equal(typeof provider.identityRepository.findById, 'function');
  assert.equal(typeof provider.identityRepository.findByEmail, 'function');
  assert.equal(typeof provider.identityRepository.create, 'function');
});

test('reuses existing models registered on the master connection', () => {
  const masterConnection = createMasterConnection();

  const firstProvider = createMasterDatabaseProvider({
    masterConnection,
  });

  const secondProvider = createMasterDatabaseProvider({
    masterConnection,
  });

  assert.strictEqual(firstProvider.Tenant, secondProvider.Tenant);
  assert.strictEqual(firstProvider.TenantBranding, secondProvider.TenantBranding);
  assert.strictEqual(firstProvider.Identity, secondProvider.Identity);

  assert.equal(Object.keys(masterConnection.models).length, 3);
});

test('rejects a missing master connection', () => {
  assert.throws(
    () => createMasterDatabaseProvider(),
    {
      name: 'TypeError',
      message: 'A valid master database connection is required',
    }
  );
});

test('rejects a master connection without a model registry', () => {
  assert.throws(
    () => createMasterDatabaseProvider({
      masterConnection: {
        model() {},
      },
    }),
    {
      name: 'TypeError',
      message: 'A valid master database connection is required',
    }
  );
});

test('registers real Mongoose models on the master connection', async () => {
  const masterConnection = mongoose.createConnection();

  try {
    const provider = createMasterDatabaseProvider({
      masterConnection,
    });

    assert.equal(provider.Tenant.modelName, 'Tenant');
    assert.equal(provider.TenantBranding.modelName, 'TenantBranding');
    assert.equal(provider.Identity.modelName, 'Identity');

    assert.equal(typeof provider.Identity.findOne, 'function');
    assert.equal(typeof provider.Identity.create, 'function');

    assert.strictEqual(provider.Tenant.db, masterConnection);
    assert.strictEqual(provider.TenantBranding.db, masterConnection);
    assert.strictEqual(provider.Identity.db, masterConnection);

    assert.strictEqual(masterConnection.models.Identity, provider.Identity);

    assert.ok(
      provider.Identity.schema.indexes().some(
        ([fields, options]) =>
          fields.email === 1 && options.unique === true
      )
    );

    assert.ok(
      provider.TenantBranding.schema.indexes().some(
        ([fields, options]) =>
          fields.tenantId === 1 && options.unique === true
      )
    );
  } finally {
    await masterConnection.close();
  }
});
