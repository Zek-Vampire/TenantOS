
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

        find() {
          throw new Error('Database query not configured in this test');
        },

        async findOneAndUpdate() {
          throw new Error('Database update not configured in this test');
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

test('registers all master models on the same master connection', () => {
  const masterConnection = createMasterConnection();

  const provider = createMasterDatabaseProvider({
    masterConnection,
  });

  assert.strictEqual(provider.Tenant, masterConnection.models.Tenant);
  assert.strictEqual(
    provider.TenantBranding,
    masterConnection.models.TenantBranding
  );
  assert.strictEqual(provider.Identity, masterConnection.models.Identity);
  assert.strictEqual(
    provider.ProvisioningOperation,
    masterConnection.models.ProvisioningOperation
  );

  assert.ok(provider.Tenant);
  assert.ok(provider.TenantBranding);
  assert.ok(provider.Identity);
  assert.ok(provider.ProvisioningOperation);
  assert.ok(provider.ProvisioningIdempotency);

  assert.strictEqual(
    provider.ProvisioningIdempotency,
    masterConnection.models.ProvisioningIdempotency
  );

  assert.equal(Object.keys(masterConnection.models).length, 5);
});

test('creates all master repositories', () => {
  const masterConnection = createMasterConnection();

  const provider = createMasterDatabaseProvider({
    masterConnection,
  });

  assert.equal(typeof provider.tenantRepository.findBySlug, 'function');

  assert.equal(
    typeof provider.tenantBrandingRepository.findByTenantId,
    'function'
  );

  assert.equal(typeof provider.identityRepository.findById, 'function');
  assert.equal(typeof provider.identityRepository.findByEmail, 'function');
  assert.equal(typeof provider.identityRepository.create, 'function');

  assert.equal(
    typeof provider.provisioningOperationRepository.createOrGet,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.findByOperationId,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.findByIdempotencyKey,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.findRecoverable,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.acquireLease,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.renewLease,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.releaseLease,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.markStepInProgress,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.markStepCompleted,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.markStepFailed,
    'function'
  );

  assert.equal(
    typeof provider.provisioningOperationRepository.markCompleted,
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
  assert.strictEqual(firstProvider.Identity, secondProvider.Identity);

  assert.strictEqual(
    firstProvider.ProvisioningIdempotency,
    secondProvider.ProvisioningIdempotency
  );
  assert.strictEqual(
    firstProvider.ProvisioningOperation,
    secondProvider.ProvisioningOperation
  );

  assert.equal(Object.keys(masterConnection.models).length, 5);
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

    assert.equal(
      provider.ProvisioningIdempotency.modelName,
      'ProvisioningIdempotency'
    );

    assert.strictEqual(
      provider.ProvisioningIdempotency.db,
      masterConnection
    );

    assert.strictEqual(
      masterConnection.models.ProvisioningIdempotency,
      provider.ProvisioningIdempotency
    );

    assert.equal(
      typeof provider.ProvisioningIdempotency.findOne,
      'function'
    );

    assert.equal(
      typeof provider.ProvisioningIdempotency.create,
      'function'
    );

    assert.ok(
      provider.ProvisioningIdempotency.schema.indexes().some(
        ([fields, options]) =>
          fields.idempotencyKey === 1 &&
          options.unique === true
      )
    );

    assert.ok(
      provider.ProvisioningIdempotency.schema.indexes().some(
        ([fields, options]) =>
          fields.operationId === 1 &&
          options.unique === true
      )
    );

    assert.equal(
      provider.ProvisioningIdempotency.schema.indexes().some(
        ([, options]) =>
          options.expireAfterSeconds !== undefined
      ),
      false
    );
    assert.equal(
      provider.ProvisioningOperation.modelName,
      'ProvisioningOperation'
    );

    assert.equal(typeof provider.Identity.findOne, 'function');
    assert.equal(typeof provider.Identity.create, 'function');

    assert.equal(
      typeof provider.ProvisioningOperation.findOneAndUpdate,
      'function'
    );

    assert.equal(
      typeof provider.ProvisioningOperation.find,
      'function'
    );

    assert.strictEqual(provider.Tenant.db, masterConnection);
    assert.strictEqual(provider.TenantBranding.db, masterConnection);
    assert.strictEqual(provider.Identity.db, masterConnection);
    assert.strictEqual(
      provider.ProvisioningOperation.db,
      masterConnection
    );

    assert.strictEqual(
      masterConnection.models.Identity,
      provider.Identity
    );

    assert.strictEqual(
      masterConnection.models.ProvisioningOperation,
      provider.ProvisioningOperation
    );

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

    assert.ok(
      provider.ProvisioningOperation.schema.indexes().some(
        ([fields, options]) =>
          fields.idempotencyKey === 1 && options.unique === true
      )
    );

    assert.ok(
      provider.ProvisioningOperation.schema.indexes().some(
        ([fields, options]) =>
          fields.status === 1 &&
          fields.leaseExpiresAt === 1 &&
          options.name === 'provisioning_lease_recovery'
      )
    );
  } finally {
    await masterConnection.close();
  }
});


test('exports the provisioning idempotency model factory', () => {
  const database = require('../../src');

  const {
    createProvisioningIdempotencyModel,
  } = require('../../src/models/provisioning-idempotency.model');

  assert.strictEqual(
    database.createProvisioningIdempotencyModel,
    createProvisioningIdempotencyModel
  );
});


test('creates the persistent idempotency repository', () => {
  const masterConnection = createMasterConnection();

  const provider = createMasterDatabaseProvider({
    masterConnection,
  });

  assert.ok(provider.provisioningIdempotencyRepository);

  for (const method of [
    'reserve',
    'findByIdempotencyKey',
    'markActive',
    'markTerminal',
  ]) {
    assert.equal(
      typeof provider.provisioningIdempotencyRepository[method],
      'function'
    );
  }
});

test('exports the provisioning idempotency repository factory', () => {
  const database = require('../../src');

  const {
    createProvisioningIdempotencyRepository,
  } = require('../../src/repositories/provisioning-idempotency.repository');

  assert.strictEqual(
    database.createProvisioningIdempotencyRepository,
    createProvisioningIdempotencyRepository
  );
});
