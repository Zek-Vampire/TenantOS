'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');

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

test(
  'persistent reservations protect provisioning creation in real MongoDB',
  {
    skip: uri !== 'mongodb://127.0.0.1:27018',
    timeout: 60000,
  },
  async () => {
    const dbName =
      'tenantos_it_reserved_' +
      randomUUID().replace(/-/g, '');

    const connection = mongoose.createConnection(uri, {
      dbName,
      autoIndex: false,
      autoCreate: false,
      serverSelectionTimeoutMS: 10000,
    });

    try {
      await connection.asPromise();

      const ProvisioningOperation =
        createProvisioningOperationModel(connection);

      const ProvisioningIdempotency =
        createProvisioningIdempotencyModel(connection);

      await ProvisioningOperation.createCollection();
      await ProvisioningOperation.createIndexes();

      const reservations =
        createProvisioningIdempotencyRepository({
          ProvisioningIdempotency,
        });

      const repository =
        createProvisioningOperationRepository({
          ProvisioningOperation,
          provisioningIdempotencyRepository:
            reservations,
        });

      function request(key, overrides = {}) {
        return {
          idempotencyKey: key,
          requestFingerprint: 'a'.repeat(64),
          type: 'new_tenant',
          steps: [
            { name: 'create_identity' },
            { name: 'create_tenant' },
          ],
          ...overrides,
        };
      }

      // 1. Create a real operation.

      const first =
        await repository.createOrGetReserved(
          request('integration-first')
        );

      assert.equal(first.created, true);
      assert.equal(first.operation.status, 'pending');

      const reservation =
        await reservations.findByIdempotencyKey({
          idempotencyKey: 'integration-first',
        });

      assert.equal(reservation.state, 'active');

      assert.equal(
        reservation.operationId,
        first.operation.operationId
      );

      assert.equal(
        first.operation.steps[0].status,
        'pending'
      );

      assert.equal(
        first.operation.steps[0].attempts,
        0
      );

      console.log(
        'PASS: real Mongoose operation and reservation created'
      );

      // 2. Verify identical replay.

      const replay =
        await repository.createOrGetReserved(
          request('integration-first')
        );

      assert.equal(replay.created, false);

      assert.equal(
        replay.operation.operationId,
        first.operation.operationId
      );

      console.log(
        'PASS: identical replay returns original operation'
      );

      // 3. Verify conflicting replay.

      await assert.rejects(
        () => repository.createOrGetReserved(
          request('integration-first', {
            requestFingerprint: 'b'.repeat(64),
          })
        ),
        { code: 'IDEMPOTENCY_CONFLICT' }
      );

      console.log(
        'PASS: conflicting replay rejected'
      );

      // 4. Verify actual concurrent creation.

      const results = await Promise.allSettled(
        Array.from(
          { length: 10 },
          () => repository.createOrGetReserved(
            request('integration-concurrent')
          )
        )
      );

      const fulfilled = results.filter(
        (result) => result.status === 'fulfilled'
      );

      const rejected = results.filter(
        (result) => result.status === 'rejected'
      );

      assert.equal(
        fulfilled.filter(
          (result) => result.value.created
        ).length,
        1
      );

      assert.equal(
        await ProvisioningOperation.countDocuments({
          idempotencyKey: 'integration-concurrent',
        }),
        1
      );

      assert.equal(
        await ProvisioningIdempotency.countDocuments({
          idempotencyKey: 'integration-concurrent',
        }),
        1
      );

      for (const result of rejected) {
        assert.equal(
          result.reason.code,
          'PROVISIONING_OPERATION_UNAVAILABLE'
        );
      }

      console.log(
        'PASS: concurrent requests create exactly one operation'
      );

      // 5. Verify interrupted creation fails closed.

      await reservations.reserve({
        idempotencyKey: 'integration-interrupted',
        requestFingerprint: 'a'.repeat(64),
        type: 'new_tenant',
      });

      await assert.rejects(
        () => repository.createOrGetReserved(
          request('integration-interrupted')
        ),
        { code: 'PROVISIONING_OPERATION_UNAVAILABLE' }
      );

      assert.equal(
        await ProvisioningOperation.countDocuments({
          idempotencyKey: 'integration-interrupted',
        }),
        0
      );

      console.log(
        'PASS: incomplete reservation cannot recreate operation'
      );

      // 6. Verify reservation indexes were initialized.

      const indexes =
        await ProvisioningIdempotency.collection
          .listIndexes()
          .toArray();

      assert.ok(
        indexes.some(
          (index) =>
            index.name ===
              'provisioning_reservation_key_unique' &&
            index.unique === true
        )
      );

      assert.ok(
        indexes.some(
          (index) =>
            index.name ===
              'provisioning_reservation_operation_unique' &&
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

      console.log(
        'PASS: reservation indexes initialized without TTL'
      );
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
);
