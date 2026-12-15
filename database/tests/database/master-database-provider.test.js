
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
      };

      this.models[name] = model;
      return model;
    },
  };
}

test('registers Tenant and TenantBranding on the same master connection', () => {
  const masterConnection = createMasterConnection();

  const provider = createMasterDatabaseProvider({
    masterConnection,
  });

  assert.strictEqual(provider.Tenant, masterConnection.models.Tenant);
  assert.strictEqual(
    provider.TenantBranding,
    masterConnection.models.TenantBranding
  );

  assert.ok(provider.Tenant);
  assert.ok(provider.TenantBranding);

  assert.equal(Object.keys(masterConnection.models).length, 2);
});

test('creates both master repositories', () => {
  const masterConnection = createMasterConnection();

  const provider = createMasterDatabaseProvider({
    masterConnection,
  });

  assert.equal(
    typeof provider.tenantRepository.findBySlug,
    'function'
  );

  assert.equal(
    typeof provider.tenantBrandingRepository.findByTenantId,
    'function'
  );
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
  assert.strictEqual(
    firstProvider.TenantBranding,
    secondProvider.TenantBranding
  );

  assert.equal(Object.keys(masterConnection.models).length, 2);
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
    assert.equal(
      provider.TenantBranding.modelName,
      'TenantBranding'
    );

    assert.equal(typeof provider.Tenant.findOne, 'function');
    assert.equal(typeof provider.TenantBranding.findOne, 'function');

    assert.strictEqual(provider.Tenant.db, masterConnection);
    assert.strictEqual(provider.TenantBranding.db, masterConnection);

    assert.strictEqual(
      masterConnection.models.Tenant,
      provider.Tenant
    );

    assert.strictEqual(
      masterConnection.models.TenantBranding,
      provider.TenantBranding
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
