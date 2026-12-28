'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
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
const DAY = 24 * 60 * 60 * 1000;
const RETENTION = 90 * DAY;
const INDEX_NAME = 'provisioning_terminal_retention_ttl';

test(
  'protected provisioning TTL expires only synchronized terminal operations',
  {
    skip: uri !== 'mongodb://127.0.0.1:27018',
    timeout: 240000,
  },
  async () => {
    const connection = mongoose.createConnection(uri, {
      dbName: 'tenantos_it_ttl_' +
        randomUUID().replace(/-/g, ''),
      autoIndex: false,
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

      const repository =
        createProvisioningOperationRepository({
          ProvisioningOperation: Operation,
          provisioningIdempotencyRepository: reservations,
        });

      function request(key) {
        return {
          idempotencyKey: key,
          requestFingerprint: 'a'.repeat(64),
          type: 'new_tenant',
          steps: [{ name: 'create_identity' }],
        };
      }

      async function create(key) {
        const result = await repository.createOrGet(
          request(key)
        );

        return result.operation.operationId;
      }

      async function terminal(
        key,
        status,
        expired,
        synchronize
      ) {
        const id = await create(key);

        const terminalAt = new Date(
          Date.now() - (expired ? RETENTION + DAY : 0)
        );

        await Operation.updateOne(
          { operationId: id },
          {
            $set: {
              status,
              ...(status === 'completed'
                ? { completedAt: terminalAt }
                : { failedAt: terminalAt }),
              retentionUntil: new Date(
                terminalAt.getTime() + RETENTION
              ),
              retentionReady: false,
            },
          }
        );

        if (synchronize) {
          assert.ok(
            await repository.synchronizeTerminalReservation({
              operationId: id,
            })
          );
        }

        return id;
      }

      async function read(id) {
        return Operation.findOne({
          operationId: id,
        }).lean();
      }

      async function assertNoTTL() {
        const indexes =
          await Operation.collection.listIndexes().toArray();

        assert.equal(
          indexes.some(
            (index) => index.expireAfterSeconds !== undefined
          ),
          false
        );
      }

      const completed = await terminal(
        'ttl-completed', 'completed', true, true
      );

      const failed = await terminal(
        'ttl-terminal-failed', 'terminal_failed', true, true
      );

      const future = await terminal(
        'ttl-future', 'completed', false, true
      );

      const protectedTerminal = await terminal(
        'ttl-protected', 'completed', true, false
      );

      const pending = await create('ttl-pending');
      const recoverable = await create('ttl-recoverable');

      await Operation.updateOne(
        { operationId: recoverable },
        {
          $set: {
            status: 'failed',
            retentionUntil: new Date(Date.now() - DAY),
          },
        }
      );

      await assertNoTTL();

      await assert.rejects(
        repository.activateRetentionTTL(),
        /offline maintenance confirmation/
      );

      await assertNoTTL();

      console.log('PASS: explicit activation required');

      await Operation.updateOne(
        { operationId: protectedTerminal },
        { $set: { retentionReady: true } }
      );

      await assert.rejects(
        repository.activateRetentionTTL({
          confirmWritersStopped: true,
        }),
        /matching terminal reservation/
      );

      await assertNoTTL();

      await Operation.updateOne(
        { operationId: protectedTerminal },
        { $set: { retentionReady: false } }
      );

      console.log('PASS: inconsistent reservations prevent activation');

      const originalDeadline =
        (await read(completed)).retentionUntil;

      await Operation.updateOne(
        { operationId: completed },
        {
          $set: {
            retentionUntil: new Date(0),
          },
        }
      );

      await assert.rejects(
        repository.activateRetentionTTL({
          confirmWritersStopped: true,
        }),
        /invalid provisioning retention metadata/i
      );

      await assertNoTTL();

      await Operation.updateOne(
        { operationId: completed },
        {
          $set: {
            retentionUntil: originalDeadline,
          },
        }
      );

      console.log('PASS: invalid deadlines prevent activation');

      assert.equal(
        await repository.activateRetentionTTL({
          confirmWritersStopped: true,
        }),
        INDEX_NAME
      );

      const indexes =
        await Operation.collection.listIndexes().toArray();

      const ttl = indexes.find(
        (index) => index.name === INDEX_NAME
      );

      assert.ok(ttl);
      assert.deepEqual(ttl.key, { retentionUntil: 1 });
      assert.equal(ttl.expireAfterSeconds, 0);

      assert.deepEqual(
        ttl.partialFilterExpression,
        {
          retentionReady: true,
          status: {
            $in: ['completed', 'terminal_failed'],
          },
        }
      );

      assert.equal(
        await repository.activateRetentionTTL({
          confirmWritersStopped: true,
        }),
        INDEX_NAME
      );

      console.log('PASS: protected TTL activation is idempotent');
      console.log('Waiting for the MongoDB TTL monitor...');

      const stopAt = Date.now() + 180000;

      while (
        (await read(completed)) ||
        (await read(failed))
      ) {
        assert.ok(
          Date.now() < stopAt,
          'TTL monitor did not remove expired operations'
        );

        await delay(1000);
      }

      console.log('PASS: expired terminal operations removed');

      for (const id of [
        future,
        protectedTerminal,
        pending,
        recoverable,
      ]) {
        assert.ok(await read(id));
      }

      console.log('PASS: noneligible operations remain protected');

      for (const key of [
        'ttl-completed',
        'ttl-terminal-failed',
      ]) {
        const reservation =
          await reservations.findByIdempotencyKey({
            idempotencyKey: key,
          });

        assert.equal(reservation.state, 'terminal');

        await assert.rejects(
          repository.createOrGet(request(key))
        );

        assert.equal(
          await Operation.countDocuments({
            idempotencyKey: key,
          }),
          0
        );

        await assert.rejects(
          repository.createOrGet({
            ...request(key),
            requestFingerprint: 'b'.repeat(64),
          }),
          { code: 'IDEMPOTENCY_CONFLICT' }
        );
      }

      const reservationIndexes =
        await Reservation.collection.listIndexes().toArray();

      assert.equal(
        reservationIndexes.some(
          (index) => index.expireAfterSeconds !== undefined
        ),
        false
      );

      console.log('PASS: permanent reservations survive TTL');
      console.log('PASS: expired operations cannot be recreated');
      console.log('PASS: conflicting replay remains rejected');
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
