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
  'reserved provisioning initializes both collections and unique indexes automatically',
  {
    skip: !uri,
    timeout: 60000,
  },
  async () => {
    assert.equal(
      uri,
      'mongodb://127.0.0.1:27018',
      'This integration test requires the dedicated local MongoDB instance'
    );

    const dbName =
      'tenantos_it_indexes_' +
      randomUUID().replace(/-/g, '');

    const connection = mongoose.createConnection(
      uri,
      {
        dbName,
        autoIndex: false,
        autoCreate: false,
        serverSelectionTimeoutMS: 10000,
      }
    );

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

      const repository =
        createProvisioningOperationRepository({
          ProvisioningOperation: Operation,
          provisioningIdempotencyRepository:
            reservations,
        });

      // Neither collection should exist initially.

      const initialCollections =
        await connection.db
          .listCollections({}, { nameOnly: true })
          .toArray();

      assert.equal(initialCollections.length, 0);

      console.log(
        'PASS: fresh database has no pre-created collections'
      );

      // Do not manually initialize either collection.

      const input = {
        idempotencyKey: 'automatic-index-test',
        requestFingerprint: 'a'.repeat(64),
        type: 'new_tenant',
        steps: [
          { name: 'create_identity' },
        ],
      };

      const result =
        await repository.createOrGetReserved(input);

      assert.equal(result.created, true);

      assert.equal(
        await Operation.countDocuments({}),
        1
      );

      assert.equal(
        await Reservation.countDocuments({}),
        1
      );

      console.log(
        'PASS: repository creates both collections automatically'
      );

      const operationIndexes =
        await Operation.collection
          .listIndexes()
          .toArray();

      const reservationIndexes =
        await Reservation.collection
          .listIndexes()
          .toArray();

      function assertUniqueIndex(
        indexes,
        name,
        key
      ) {
        const index = indexes.find(
          (entry) => entry.name === name
        );

        assert.ok(
          index,
          `Missing required index: ${name}`
        );

        assert.equal(index.unique, true);

        assert.deepEqual(index.key, key);
      }

      assertUniqueIndex(
        operationIndexes,
        'provisioning_operation_id_unique',
        { operationId: 1 }
      );

      assertUniqueIndex(
        operationIndexes,
        'provisioning_idempotency_key_unique',
        { idempotencyKey: 1 }
      );

      console.log(
        'PASS: operation unique indexes initialized automatically'
      );

      assertUniqueIndex(
        reservationIndexes,
        'provisioning_reservation_key_unique',
        { idempotencyKey: 1 }
      );

      assertUniqueIndex(
        reservationIndexes,
        'provisioning_reservation_operation_unique',
        { operationId: 1 }
      );

      console.log(
        'PASS: reservation unique indexes initialized automatically'
      );

      // Confirm that MongoDB enforces the indexes.

      const storedOperation =
        await Operation.findOne({
          operationId: result.operation.operationId,
        }).lean();

      const storedReservation =
        await Reservation.findOne({
          idempotencyKey: input.idempotencyKey,
        }).lean();

      assert.ok(storedOperation);
      assert.ok(storedReservation);

      const {
        _id: operationDocumentId,
        ...operationData
      } = storedOperation;

      const {
        _id: reservationDocumentId,
        ...reservationData
      } = storedReservation;

      await assert.rejects(
        Operation.collection.insertOne({
          ...operationData,
          operationId: randomUUID(),
        }),
        { code: 11000 }
      );

      await assert.rejects(
        Operation.collection.insertOne({
          ...operationData,
          idempotencyKey: 'duplicate-operation-id',
        }),
        { code: 11000 }
      );

      console.log(
        'PASS: MongoDB enforces both operation unique indexes'
      );

      await assert.rejects(
        Reservation.collection.insertOne({
          ...reservationData,
          operationId: randomUUID(),
        }),
        { code: 11000 }
      );

      await assert.rejects(
        Reservation.collection.insertOne({
          ...reservationData,
          idempotencyKey: 'duplicate-reservation-id',
        }),
        { code: 11000 }
      );

      console.log(
        'PASS: MongoDB enforces both reservation unique indexes'
      );

      // Concurrent replay must preserve one operation.

      const replays = await Promise.all(
        Array.from(
          { length: 10 },
          () => repository.createOrGetReserved(input)
        )
      );

      for (const replay of replays) {
        assert.equal(replay.created, false);

        assert.equal(
          replay.operation.operationId,
          result.operation.operationId
        );
      }

      assert.equal(
        await Operation.countDocuments({}),
        1
      );

      assert.equal(
        await Reservation.countDocuments({}),
        1
      );

      console.log(
        'PASS: concurrent replay preserves one operation and reservation'
      );

      // TTL must remain disabled in both collections.

      for (const index of [
        ...operationIndexes,
        ...reservationIndexes,
      ]) {
        assert.equal(
          Object.prototype.hasOwnProperty.call(
            index,
            'expireAfterSeconds'
          ),
          false
        );
      }

      console.log(
        'PASS: automatic index initialization does not enable TTL'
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

test(
  'duplicate existing records prevent provisioning writes',
  {
    skip: !uri,
    timeout: 60000,
  },
  async () => {
    assert.equal(
      uri,
      'mongodb://127.0.0.1:27018',
      'This integration test requires the dedicated local MongoDB instance'
    );

    for (const failingCollection of [
      'operation',
      'reservation',
    ]) {
      const dbName =
        'tenantos_it_index_failure_' +
        randomUUID().replace(/-/g, '');

      const connection =
        mongoose.createConnection(uri, {
          dbName,
          autoIndex: false,
          autoCreate: false,
          serverSelectionTimeoutMS: 10000,
        });

      try {
        await connection.asPromise();

        const Operation =
          createProvisioningOperationModel(
            connection
          );

        const Reservation =
          createProvisioningIdempotencyModel(
            connection
          );

        const reservations =
          createProvisioningIdempotencyRepository({
            ProvisioningIdempotency: Reservation,
          });

        const repository =
          createProvisioningOperationRepository({
            ProvisioningOperation: Operation,
            provisioningIdempotencyRepository:
              reservations,
          });

        const duplicateKey =
          'existing-duplicate-key';

        const duplicateRecords = [
          {
            operationId: randomUUID(),
            idempotencyKey: duplicateKey,
            requestFingerprint: 'a'.repeat(64),
            type: 'new_tenant',
          },
          {
            operationId: randomUUID(),
            idempotencyKey: duplicateKey,
            requestFingerprint: 'a'.repeat(64),
            type: 'new_tenant',
          },
        ];

        // Seed deliberately invalid historical data
        // before unique indexes exist.

        if (failingCollection === 'operation') {
          await Operation.collection.insertMany(
            duplicateRecords.map((record) => ({
              ...record,
              status: 'pending',
              retentionReady: false,
              steps: [
                {
                  name: 'create_identity',
                  status: 'pending',
                  attempts: 0,
                },
              ],
              createdAt: new Date(),
              updatedAt: new Date(),
            }))
          );
        } else {
          await Reservation.collection.insertMany(
            duplicateRecords.map((record) => ({
              ...record,
              state: 'reserved',
              createdAt: new Date(),
              updatedAt: new Date(),
            }))
          );
        }

        const operationsBefore =
          await Operation.countDocuments({});

        const reservationsBefore =
          await Reservation.countDocuments({});

        const input = {
          idempotencyKey:
            'new-request-after-index-failure',
          requestFingerprint: 'b'.repeat(64),
          type: 'new_tenant',
          steps: [
            { name: 'create_identity' },
          ],
        };

        let firstFailure;

        await assert.rejects(
          repository.createOrGetReserved(input),
          (error) => {
            firstFailure = error;
            return error.code === 11000;
          }
        );

        assert.ok(firstFailure);

        console.log(
          `PASS: ${failingCollection} duplicate records cause real index-build failure`
        );

        // No new operation or reservation may exist.

        assert.equal(
          await Operation.countDocuments({}),
          operationsBefore
        );

        assert.equal(
          await Reservation.countDocuments({}),
          reservationsBefore
        );

        assert.equal(
          await Operation.countDocuments({
            idempotencyKey: input.idempotencyKey,
          }),
          0
        );

        assert.equal(
          await Reservation.countDocuments({
            idempotencyKey: input.idempotencyKey,
          }),
          0
        );

        console.log(
          `PASS: ${failingCollection} index failure prevents all new provisioning writes`
        );

        // Concurrent retries must reuse the
        // original initialization failure.

        const retries = await Promise.allSettled(
          Array.from(
            { length: 10 },
            () => repository.createOrGetReserved(input)
          )
        );

        for (const retry of retries) {
          assert.equal(
            retry.status,
            'rejected'
          );

          assert.equal(
            retry.reason,
            firstFailure
          );
        }

        console.log(
          `PASS: ${failingCollection} initialization failure is preserved across concurrent retries`
        );

        // Repair the deliberately duplicated test data.
        // The existing repository must still fail closed.

        const failingModel =
          failingCollection === 'operation'
            ? Operation
            : Reservation;

        const repair =
          await failingModel.collection.deleteOne({
            operationId:
              duplicateRecords[1].operationId,
          });

        assert.equal(repair.deletedCount, 1);

        await assert.rejects(
          repository.createOrGetReserved(input),
          (error) => error === firstFailure
        );

        console.log(
          `PASS: ${failingCollection} initialization does not retry automatically after data repair`
        );

        // Construct fresh repository instances to
        // simulate fresh initialization after recovery.

        const recoveredReservations =
          createProvisioningIdempotencyRepository({
            ProvisioningIdempotency: Reservation,
          });

        const recoveredRepository =
          createProvisioningOperationRepository({
            ProvisioningOperation: Operation,
            provisioningIdempotencyRepository:
              recoveredReservations,
          });

        const recovered =
          await recoveredRepository
            .createOrGetReserved(input);

        assert.equal(
          recovered.created,
          true
        );

        assert.equal(
          await Operation.countDocuments({
            idempotencyKey: input.idempotencyKey,
          }),
          1
        );

        assert.equal(
          await Reservation.countDocuments({
            idempotencyKey: input.idempotencyKey,
          }),
          1
        );

        console.log(
          `PASS: ${failingCollection} provisioning succeeds after data repair and fresh initialization`
        );

        const operationIndexes =
          await Operation.collection
            .listIndexes()
            .toArray();

        const reservationIndexes =
          await Reservation.collection
            .listIndexes()
            .toArray();

        for (const index of [
          ...operationIndexes,
          ...reservationIndexes,
        ]) {
          assert.equal(
            Object.prototype.hasOwnProperty.call(
              index,
              'expireAfterSeconds'
            ),
            false
          );
        }

        console.log(
          `PASS: ${failingCollection} recovery does not enable TTL`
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
  }
);
