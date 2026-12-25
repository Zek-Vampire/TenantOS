'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const {
  createProvisioningOperationModel,
} = require('../../src/models/provisioning-operation.model');

const {
  createProvisioningIdempotencyModel,
} = require('../../src/models/provisioning-idempotency.model');

const {
  createProvisioningOperationRepository,
} = require('../../src/repositories/provisioning-operation.repository');

const {
  createProvisioningIdempotencyRepository,
} = require('../../src/repositories/provisioning-idempotency.repository');

const uri = process.env.TENANTOS_TEST_MONGODB_URI;

async function fixture(callback) {
  const connection = mongoose.createConnection(uri, {
    dbName: 'tenantos_it_oldidx_' +
      randomUUID().replace(/-/g, ''),
    autoCreate: false,
    serverSelectionTimeoutMS: 10000,
  });

  try {
    await connection.asPromise();

    const Operation =
      createProvisioningOperationModel(connection);

    const Reservation =
      createProvisioningIdempotencyModel(connection);

    const reservations =
      createProvisioningIdempotencyRepository({
        ProvisioningIdempotency: Reservation,
      });

    function repository() {
      return createProvisioningOperationRepository({
        ProvisioningOperation: Operation,
        provisioningIdempotencyRepository: reservations,
      });
    }

    await Operation.createCollection();

    await callback({
      Operation,
      repository,
      collection: Operation.collection,
    });
  } finally {
    try {
      if (connection.readyState === 1) {
        await connection.dropDatabase();
      }
    } finally {
      await connection.close();
    }
  }
}

test(
  'legacy provisioning indexes remain compatible without dropping uniqueness',
  {
    skip: uri !== 'mongodb://127.0.0.1:27018',
    timeout: 60000,
  },
  async () => fixture(async ({
    Operation,
    repository,
    collection,
  }) => {
    assert.equal(Operation.schema.options.autoIndex, false);

    await collection.createIndex(
      { operationId: 1 },
      { unique: true }
    );

    await collection.createIndex(
      { idempotencyKey: 1 },
      { unique: true }
    );

    await collection.insertOne({
      operationId: 'legacy-operation',
      idempotencyKey: 'legacy-key',
    });

    await repository().initializeOperationIndexes();

    // A new repository instance must also accept the indexes.
    await repository().initializeOperationIndexes();

    const indexes =
      await collection.listIndexes().toArray();

    assert.ok(indexes.some(
      (index) =>
        index.name === 'operationId_1' &&
        index.unique === true
    ));

    assert.ok(indexes.some(
      (index) =>
        index.name === 'idempotencyKey_1' &&
        index.unique === true
    ));

    assert.ok(indexes.some(
      (index) =>
        index.name === 'provisioning_status_updated_at'
    ));

    assert.ok(indexes.some(
      (index) =>
        index.name === 'provisioning_lease_recovery'
    ));

    assert.equal(
      indexes.some(
        (index) =>
          index.name === 'provisioning_operation_id_unique' ||
          index.name === 'provisioning_idempotency_key_unique'
      ),
      false
    );

    assert.equal(
      indexes.some(
        (index) => index.expireAfterSeconds !== undefined
      ),
      false
    );

    assert.equal(
      await collection.countDocuments({}),
      1
    );

    await assert.rejects(
      collection.insertOne({
        operationId: 'legacy-operation',
        idempotencyKey: 'different-key',
      }),
      { code: 11000 }
    );

    await assert.rejects(
      collection.insertOne({
        operationId: 'different-operation',
        idempotencyKey: 'legacy-key',
      }),
      { code: 11000 }
    );

    console.log('PASS: legacy index names reused safely');
    console.log('PASS: existing records preserved');
    console.log('PASS: missing recovery indexes created');
    console.log('PASS: both unique constraints remain enforced');
    console.log('PASS: migration is idempotent');
    console.log('PASS: TTL remains disabled');
  })
);

test(
  'incompatible legacy provisioning indexes fail closed',
  {
    skip: uri !== 'mongodb://127.0.0.1:27018',
    timeout: 60000,
  },
  async () => fixture(async ({
    repository,
    collection,
  }) => {
    await collection.createIndex(
      { operationId: 1 },
      { unique: true, sparse: true }
    );

    const before =
      await collection.listIndexes().toArray();

    await assert.rejects(
      repository().initializeOperationIndexes(),
      /Incompatible existing provisioning index configuration/
    );

    const after =
      await collection.listIndexes().toArray();

    assert.deepEqual(after, before);

    console.log('PASS: unsafe legacy index rejected');
    console.log('PASS: existing indexes not modified');
  })
);
