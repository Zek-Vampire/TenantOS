'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const {
  createProvisioningIdempotencyModel,
} = require('../../src/models/provisioning-idempotency.model');

const TEST_URI = process.env.TENANTOS_TEST_MONGODB_URI;

const TEST_ENABLED =
  TEST_URI === 'mongodb://127.0.0.1:27018';

test(
  'real MongoDB integration: persistent reservation indexes enforce uniqueness',
  {
    skip: TEST_ENABLED
      ? false
      : 'Dedicated local test MongoDB URI is required',
  },
  async () => {
    let connection;

    const databaseName =
      'tenantos_it_idempotency_' +
      randomUUID().replace(/-/g, '');

    try {
      connection = await mongoose.createConnection(
        TEST_URI,
        {
          dbName: databaseName,
          autoIndex: false,
          autoCreate: false,
          serverSelectionTimeoutMS: 10000,
        }
      ).asPromise();

      const Reservation =
        createProvisioningIdempotencyModel(connection);

      await Reservation.createCollection();
      await Reservation.createIndexes();

      const indexes =
        await Reservation.collection.listIndexes().toArray();

      assert.ok(
        indexes.some(
          (index) =>
            index.name ===
              'provisioning_reservation_key_unique' &&
            index.key.idempotencyKey === 1 &&
            index.unique === true
        )
      );

      assert.ok(
        indexes.some(
          (index) =>
            index.name ===
              'provisioning_reservation_operation_unique' &&
            index.key.operationId === 1 &&
            index.unique === true
        )
      );

      assert.equal(
        indexes.some(
          (index) =>
            index.expireAfterSeconds !== undefined
        ),
        false
      );

      const original = {
        idempotencyKey: 'integration-reservation-1',
        requestFingerprint: 'a'.repeat(64),
        operationId: randomUUID(),
        type: 'new_tenant',
      };

      const created = await Reservation.create(original);

      assert.equal(created.state, 'reserved');

      await assert.rejects(
        () => Reservation.create({
          ...original,
          operationId: randomUUID(),
        }),
        { code: 11000 }
      );

      await assert.rejects(
        () => Reservation.create({
          ...original,
          idempotencyKey: 'different-reservation-key',
        }),
        { code: 11000 }
      );

      assert.equal(
        await Reservation.countDocuments({}),
        1
      );

      const persisted = await Reservation.findOne({
        idempotencyKey: original.idempotencyKey,
      }).lean();

      assert.equal(
        persisted.operationId,
        original.operationId
      );

      assert.equal(
        persisted.requestFingerprint,
        original.requestFingerprint
      );

      assert.equal(persisted.state, 'reserved');

      // Simultaneous inserts using the same key.
      const concurrentKey =
        'integration-concurrent-reservation';

      const results = await Promise.allSettled(
        Array.from({ length: 10 }, () =>
          Reservation.create({
            idempotencyKey: concurrentKey,
            requestFingerprint: 'b'.repeat(64),
            operationId: randomUUID(),
            type: 'existing_tenant',
          })
        )
      );

      const successful = results.filter(
        (result) => result.status === 'fulfilled'
      );

      const rejected = results.filter(
        (result) => result.status === 'rejected'
      );

      assert.equal(successful.length, 1);
      assert.equal(rejected.length, 9);

      for (const result of rejected) {
        assert.equal(result.reason.code, 11000);
      }

      assert.equal(
        await Reservation.countDocuments({
          idempotencyKey: concurrentKey,
        }),
        1
      );

      console.log(
        'Verified reservation indexes:',
        indexes.map((index) => index.name)
      );

      console.log(
        'Concurrent inserts:',
        successful.length,
        'successful,',
        rejected.length,
        'duplicate requests rejected'
      );
    } finally {
      if (connection) {
        try {
          await connection.dropDatabase();
        } finally {
          await connection.close();
        }
      }
    }
  }
);
