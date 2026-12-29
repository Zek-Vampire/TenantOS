'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');

const {
  createMasterDatabaseProvider,
} = require('../../src/database/master-database-provider');

const uri = process.env.TENANTOS_TEST_MONGODB_URI;

test(
  'master provider public creation preserves permanent idempotency',
  {
    skip: !uri,
    timeout: 60000,
  },
  async () => {
    assert.equal(
      uri,
      'mongodb://127.0.0.1:27018',
      'This test requires the dedicated local MongoDB instance'
    );

    const dbName =
      'tenantos_it_public_creation_' +
      randomUUID().replace(/-/g, '');

    const connection = mongoose.createConnection(uri, {
      dbName,
      autoIndex: false,
      autoCreate: false,
      serverSelectionTimeoutMS: 10000,
    });

    let reopenedConnection;

    try {
      await connection.asPromise();

      const master = createMasterDatabaseProvider({
        masterConnection: connection,
      });

      const {
        ProvisioningOperation: Operation,
        ProvisioningIdempotency: Reservation,
        provisioningOperationRepository: repository,
      } = master;

      const input = {
        idempotencyKey: 'public-registration-1',
        requestFingerprint: 'a'.repeat(64),
        type: 'new_tenant',
        steps: [
          { name: 'create_identity' },
        ],
      };

      // 1. Production-facing creation method.

      const first = await repository.createOrGet(input);

      assert.equal(first.created, true);
      assert.equal(first.operation.status, 'pending');

      const operationId = first.operation.operationId;

      const reservation = await Reservation.findOne({
        idempotencyKey: input.idempotencyKey,
      }).lean();

      assert.ok(reservation);
      assert.equal(reservation.operationId, operationId);
      assert.equal(reservation.state, 'active');

      console.log(
        'PASS: master provider public creation creates a permanent reservation'
      );

      // 2. Identical replay.

      const replay = await repository.createOrGet(input);

      assert.equal(replay.created, false);
      assert.equal(replay.operation.operationId, operationId);

      console.log(
        'PASS: public creation reuses the original operation'
      );

      // 3. Conflicting request intent.

      await assert.rejects(
        repository.createOrGet({
          ...input,
          requestFingerprint: 'b'.repeat(64),
        }),
        { code: 'IDEMPOTENCY_CONFLICT' }
      );

      console.log(
        'PASS: public creation rejects conflicting request intent'
      );

      // 4. Concurrent public requests.

      const concurrentInput = {
        ...input,
        idempotencyKey: 'public-concurrent-registration',
      };

      const concurrent = await Promise.allSettled(
        Array.from(
          { length: 10 },
          () => repository.createOrGet(concurrentInput)
        )
      );

      const successful = concurrent.filter(
        (result) => result.status === 'fulfilled'
      );

      assert.ok(successful.length >= 1);

      assert.equal(
        successful.filter(
          (result) => result.value.created
        ).length,
        1
      );

      for (const result of concurrent) {
        if (result.status === 'rejected') {
          assert.equal(
            result.reason.code,
            'PROVISIONING_OPERATION_UNAVAILABLE'
          );
        }
      }

      assert.equal(
        await Operation.countDocuments({
          idempotencyKey: concurrentInput.idempotencyKey,
        }),
        1
      );

      assert.equal(
        await Reservation.countDocuments({
          idempotencyKey: concurrentInput.idempotencyKey,
        }),
        1
      );

      console.log(
        'PASS: concurrent public requests preserve one operation and reservation'
      );

      // 5. Complete the original operation using
      // the actual repository lifecycle methods.

      const now = new Date();

      const leased = await repository.acquireLease({
        operationId,
        leaseOwner: 'public-creation-test-worker',
        now,
        leaseDurationMs: 60000,
      });

      assert.ok(leased);
      assert.ok(leased.leaseToken);

      const leaseInput = {
        operationId,
        leaseOwner: 'public-creation-test-worker',
        leaseToken: leased.leaseToken,
        now,
      };

      const started = await repository.markStepInProgress({
        ...leaseInput,
        stepName: 'create_identity',
      });

      assert.ok(started);

      const finished = await repository.markStepCompleted({
        ...leaseInput,
        stepName: 'create_identity',
      });

      assert.ok(finished);

      const completed = await repository.markCompleted(
        leaseInput
      );

      assert.ok(completed);
      assert.equal(completed.status, 'completed');

      const storedOperation = await Operation.findOne({
        operationId,
      }).lean();

      const terminalReservation = await Reservation.findOne({
        idempotencyKey: input.idempotencyKey,
      }).lean();

      assert.equal(storedOperation.retentionReady, true);
      assert.equal(terminalReservation.state, 'terminal');

      assert.equal(
        storedOperation.retentionUntil.getTime(),
        storedOperation.completedAt.getTime() +
          90 * 24 * 60 * 60 * 1000
      );

      console.log(
        'PASS: public creation supports terminal retention synchronization'
      );

      // 6. Completed replay before expiration.

      const completedReplay =
        await repository.createOrGet(input);

      assert.equal(completedReplay.created, false);
      assert.equal(
        completedReplay.operation.status,
        'completed'
      );

      assert.equal(
        completedReplay.operation.operationId,
        operationId
      );

      console.log(
        'PASS: completed public replay returns the original operation'
      );

      // 7. Simulate removal of the retained operation.
      // Only the isolated test record is deleted.

      const deleted = await Operation.deleteOne({
        operationId,
        status: 'completed',
        retentionReady: true,
      });

      assert.equal(deleted.deletedCount, 1);

      await assert.rejects(
        repository.createOrGet(input),
        { code: 'PROVISIONING_OPERATION_EXPIRED' }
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
          state: 'terminal',
        }),
        1
      );

      console.log(
        'PASS: public creation cannot recreate a removed terminal operation'
      );

      // 8. Close the original connection and
      // construct a fresh master provider.

      await connection.close();

      reopenedConnection = mongoose.createConnection(uri, {
        dbName,
        autoIndex: false,
        autoCreate: false,
        serverSelectionTimeoutMS: 10000,
      });

      await reopenedConnection.asPromise();

      const reopenedMaster = createMasterDatabaseProvider({
        masterConnection: reopenedConnection,
      });

      const reopenedRepository =
        reopenedMaster.provisioningOperationRepository;

      await assert.rejects(
        reopenedRepository.createOrGet(input),
        { code: 'PROVISIONING_OPERATION_EXPIRED' }
      );

      assert.equal(
        await reopenedMaster.ProvisioningOperation
          .countDocuments({
            idempotencyKey: input.idempotencyKey,
          }),
        0
      );

      console.log(
        'PASS: fresh master provider preserves expired operation protection'
      );

      // 9. Conflicting replay remains rejected
      // after removal of the original operation.

      await assert.rejects(
        reopenedRepository.createOrGet({
          ...input,
          requestFingerprint: 'c'.repeat(64),
        }),
        { code: 'IDEMPOTENCY_CONFLICT' }
      );

      const preservedReservation =
        await reopenedMaster.ProvisioningIdempotency
          .findOne({
            idempotencyKey: input.idempotencyKey,
          })
          .lean();

      assert.equal(
        preservedReservation.operationId,
        operationId
      );

      assert.equal(
        preservedReservation.requestFingerprint,
        input.requestFingerprint
      );

      assert.equal(
        preservedReservation.state,
        'terminal'
      );

      console.log(
        'PASS: permanent reservation preserves original request intent after removal'
      );

      // 10. No TTL indexes are enabled.

      for (const Model of [
        reopenedMaster.ProvisioningOperation,
        reopenedMaster.ProvisioningIdempotency,
      ]) {
        const indexes = await Model.collection
          .listIndexes()
          .toArray();

        for (const index of indexes) {
          assert.equal(
            Object.prototype.hasOwnProperty.call(
              index,
              'expireAfterSeconds'
            ),
            false
          );
        }
      }

      console.log(
        'PASS: public creation does not enable provisioning TTL'
      );
    } finally {
      const cleanupConnection =
        reopenedConnection?.readyState === 1
          ? reopenedConnection
          : connection;

      try {
        if (cleanupConnection.readyState === 1) {
          await cleanupConnection.dropDatabase();
        }
      } finally {
        try {
          if (reopenedConnection) {
            await reopenedConnection.close();
          }
        } finally {
          await connection.close();
        }
      }
    }
  }
);
