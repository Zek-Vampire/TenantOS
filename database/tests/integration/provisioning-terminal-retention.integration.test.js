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

const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

test(
  'terminal retention synchronization is safe in real MongoDB',
  {
    skip: uri !== 'mongodb://127.0.0.1:27018',
    timeout: 60000,
  },
  async () => {
    const dbName =
      'tenantos_it_terminal_' +
      randomUUID().replace(/-/g, '');

    const connection = mongoose.createConnection(uri, {
      dbName,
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

      await Operation.createCollection();
      await Operation.createIndexes();

      const reservations =
        createProvisioningIdempotencyRepository({
          ProvisioningIdempotency: Reservation,
        });

      const repository =
        createProvisioningOperationRepository({
          ProvisioningOperation: Operation,
          provisioningIdempotencyRepository: reservations,
        });

      const terminalAt =
        new Date('2026-12-25T00:00:00Z');

      const deadline = new Date(
        terminalAt.getTime() + RETENTION_MS
      );

      async function createOperation(key) {
        const result =
          await repository.createOrGetReserved({
            idempotencyKey: key,
            requestFingerprint: 'a'.repeat(64),
            type: 'new_tenant',
            steps: [
              { name: 'create_identity' },
            ],
          });

        return result.operation.operationId;
      }

      async function setTerminal(id, status) {
        await Operation.updateOne(
          { operationId: id },
          {
            $set: {
              status,
              ...(status === 'completed'
                ? { completedAt: terminalAt }
                : { failedAt: terminalAt }),
              retentionUntil: deadline,
              retentionReady: false,
            },
          }
        );
      }

      async function readOperation(id) {
        return Operation.findOne({
          operationId: id,
        }).lean();
      }

      async function readReservation(key) {
        return reservations.findByIdempotencyKey({
          idempotencyKey: key,
        });
      }

      async function synchronize(id) {
        return repository.synchronizeTerminalReservation({
          operationId: id,
        });
      }

      // 1. Completed operation.

      const completedId =
        await createOperation('terminal-completed');

      await setTerminal(completedId, 'completed');

      assert.equal(
        (await readOperation(completedId)).retentionReady,
        false
      );

      assert.ok(await synchronize(completedId));

      assert.equal(
        (await readReservation('terminal-completed')).state,
        'terminal'
      );

      assert.equal(
        (await readOperation(completedId)).retentionReady,
        true
      );

      console.log(
        'PASS: completed operation becomes retention eligible'
      );

      // 2. Permanent failure.

      const failedId =
        await createOperation('terminal-failed');

      await setTerminal(failedId, 'terminal_failed');

      assert.ok(await synchronize(failedId));

      assert.equal(
        (await readReservation('terminal-failed')).state,
        'terminal'
      );

      assert.equal(
        (await readOperation(failedId)).retentionReady,
        true
      );

      console.log(
        'PASS: terminal failure becomes retention eligible'
      );

      // 3. Recoverable failure.

      const recoverableId =
        await createOperation('recoverable-failure');

      await Operation.updateOne(
        { operationId: recoverableId },
        { $set: { status: 'failed' } }
      );

      assert.equal(
        await synchronize(recoverableId),
        null
      );

      assert.equal(
        (await readReservation('recoverable-failure')).state,
        'active'
      );

      assert.equal(
        (await readOperation(recoverableId)).retentionReady,
        false
      );

      console.log(
        'PASS: recoverable failure remains protected'
      );

      // 4. Repeated synchronization.

      assert.ok(await synchronize(completedId));
      assert.ok(await synchronize(completedId));

      assert.equal(
        (await readOperation(completedId))
          .retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: repeated synchronization preserves deadline'
      );

      // 5. Missing reservation.

      const missingId =
        await createOperation('missing-reservation');

      await setTerminal(missingId, 'completed');

      await Reservation.deleteOne({
        idempotencyKey: 'missing-reservation',
      });

      await assert.rejects(
        () => synchronize(missingId),
        { code: 'PROVISIONING_RESERVATION_MISMATCH' }
      );

      assert.equal(
        (await readOperation(missingId)).retentionReady,
        false
      );

      console.log(
        'PASS: missing reservation prevents eligibility'
      );

      // 6. Invalid retention metadata.

      const invalidId =
        await createOperation('invalid-retention');

      await setTerminal(invalidId, 'completed');

      await Operation.updateOne(
        { operationId: invalidId },
        {
          $set: {
            retentionUntil: new Date(
              deadline.getTime() + 1000
            ),
          },
        }
      );

      await assert.rejects(
        () => synchronize(invalidId),
        { code: 'PROVISIONING_RETENTION_STATE_ERROR' }
      );

      assert.equal(
        (await readOperation(invalidId)).retentionReady,
        false
      );

      assert.equal(
        (await readReservation('invalid-retention')).state,
        'active'
      );

      console.log(
        'PASS: invalid retention metadata is rejected'
      );

      // 7. Interrupted synchronization.

      const interruptedId =
        await createOperation('interrupted-terminal');

      await setTerminal(interruptedId, 'completed');

      await reservations.markTerminal({
        idempotencyKey: 'interrupted-terminal',
        operationId: interruptedId,
      });

      assert.equal(
        (await readOperation(interruptedId)).retentionReady,
        false
      );

      assert.ok(await synchronize(interruptedId));

      assert.equal(
        (await readOperation(interruptedId)).retentionReady,
        true
      );

      console.log(
        'PASS: interrupted synchronization is recoverable'
      );

      // 8. Concurrent synchronization.

      const concurrentId =
        await createOperation('concurrent-terminal');

      await setTerminal(concurrentId, 'completed');

      const results = await Promise.all(
        Array.from(
          { length: 10 },
          () => synchronize(concurrentId)
        )
      );

      assert.ok(results.every(Boolean));

      assert.equal(
        (await readOperation(concurrentId)).retentionReady,
        true
      );

      assert.equal(
        (await readReservation('concurrent-terminal')).state,
        'terminal'
      );

      assert.equal(
        (await readOperation(concurrentId))
          .retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: concurrent synchronization preserves state'
      );

      // Automatic synchronization through markCompleted.

      const automaticCompletedId =
        await createOperation('automatic-completion-sync');

      await Operation.updateOne(
        { operationId: automaticCompletedId },
        {
          $set: {
            status: 'in_progress',
            leaseOwner: 'integration-worker',
            leaseToken: 'integration-token',
            leaseExpiresAt: new Date(
              terminalAt.getTime() + 60000
            ),
            'steps.0.status': 'completed',
          },
        }
      );

      const automaticCompleted =
        await repository.markCompleted({
          operationId: automaticCompletedId,
          leaseOwner: 'integration-worker',
          leaseToken: 'integration-token',
          now: terminalAt,
        });

      assert.ok(automaticCompleted);

      assert.equal(
        automaticCompleted.status,
        'completed'
      );

      assert.equal(
        (await readOperation(automaticCompletedId))
          .retentionReady,
        true
      );

      assert.equal(
        (await readReservation('automatic-completion-sync'))
          .state,
        'terminal'
      );

      assert.equal(
        (await readOperation(automaticCompletedId))
          .retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: markCompleted automatically synchronizes retention'
      );

      // Automatic synchronization through markTerminalFailed.

      const automaticFailedId =
        await createOperation('automatic-failure-sync');

      await Operation.updateOne(
        { operationId: automaticFailedId },
        {
          $set: {
            status: 'failed',
            leaseOwner: 'integration-worker',
            leaseToken: 'integration-token',
            leaseExpiresAt: new Date(
              terminalAt.getTime() + 60000
            ),
            'steps.0.status': 'failed',
            'steps.0.attempts': 1,
          },
        }
      );

      const automaticFailed =
        await repository.markTerminalFailed({
          operationId: automaticFailedId,
          leaseOwner: 'integration-worker',
          leaseToken: 'integration-token',
          now: terminalAt,
          error: {
            code: 'INTEGRATION_FAILURE',
            message: 'Controlled integration test failure',
            occurredAt: terminalAt,
          },
        });

      assert.ok(automaticFailed);

      assert.equal(
        automaticFailed.status,
        'terminal_failed'
      );

      assert.equal(
        (await readOperation(automaticFailedId))
          .retentionReady,
        true
      );

      assert.equal(
        (await readReservation('automatic-failure-sync'))
          .state,
        'terminal'
      );

      assert.equal(
        (await readOperation(automaticFailedId))
          .retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: markTerminalFailed automatically synchronizes retention'
      );

      // Legacy operations remain protected.

      const legacy = await Operation.create({
        idempotencyKey: 'legacy-completion-protection',
        requestFingerprint: 'a'.repeat(64),
        type: 'new_tenant',
        status: 'in_progress',
        leaseOwner: 'integration-worker',
        leaseToken: 'integration-token',
        leaseExpiresAt: new Date(
          terminalAt.getTime() + 60000
        ),
        steps: [
          {
            name: 'create_identity',
            status: 'completed',
            attempts: 1,
          },
        ],
      });

      const legacyCompleted =
        await repository.markCompleted({
          operationId: legacy.operationId,
          leaseOwner: 'integration-worker',
          leaseToken: 'integration-token',
          now: terminalAt,
        });

      assert.ok(legacyCompleted);

      assert.equal(
        legacyCompleted.status,
        'completed'
      );

      assert.equal(
        (await readOperation(legacy.operationId))
          .retentionReady,
        false
      );

      assert.equal(
        await readReservation('legacy-completion-protection'),
        null
      );

      console.log(
        'PASS: legacy completion remains protected until migration'
      );

      // Rejected terminal transition must not finalize reservation.

      const rejectedId =
        await createOperation('rejected-completion-sync');

      const rejected =
        await repository.markCompleted({
          operationId: rejectedId,
          leaseOwner: 'integration-worker',
          leaseToken: 'integration-token',
          now: terminalAt,
        });

      assert.equal(rejected, null);

      assert.equal(
        (await readOperation(rejectedId)).status,
        'pending'
      );

      assert.equal(
        (await readOperation(rejectedId)).retentionReady,
        false
      );

      assert.equal(
        (await readReservation('rejected-completion-sync'))
          .state,
        'active'
      );

      console.log(
        'PASS: rejected completion does not finalize reservation'
      );

      // Interrupted terminal finalization and replay recovery.

      const replayKey = 'interrupted-completion-replay';

      const replayInput = {
        idempotencyKey: replayKey,
        requestFingerprint: 'a'.repeat(64),
        type: 'new_tenant',
        steps: [
          { name: 'create_identity' },
        ],
      };

      const replayId = await createOperation(replayKey);

      await Operation.updateOne(
        { operationId: replayId },
        {
          $set: {
            status: 'in_progress',
            leaseOwner: 'integration-worker',
            leaseToken: 'integration-token',
            leaseExpiresAt: new Date(
              terminalAt.getTime() + 60000
            ),
            'steps.0.status': 'completed',
          },
        }
      );

      const originalMarkTerminal =
        reservations.markTerminal;

      try {
        reservations.markTerminal = async () => {
          const error = new Error(
            'Controlled reservation synchronization failure'
          );

          error.code = 'TEST_SYNC_FAILURE';

          throw error;
        };

        await assert.rejects(
          repository.markCompleted({
            operationId: replayId,
            leaseOwner: 'integration-worker',
            leaseToken: 'integration-token',
            now: terminalAt,
          }),
          {
            code: 'TEST_SYNC_FAILURE',
          }
        );
      } finally {
        reservations.markTerminal =
          originalMarkTerminal;
      }

      const interruptedOperation =
        await readOperation(replayId);

      assert.equal(
        interruptedOperation.status,
        'completed'
      );

      assert.equal(
        interruptedOperation.retentionReady,
        false
      );

      assert.equal(
        interruptedOperation.retentionUntil.getTime(),
        deadline.getTime()
      );

      assert.equal(
        (await readReservation(replayKey)).state,
        'active'
      );

      console.log(
        'PASS: interrupted finalization preserves completed operation'
      );

      const replayResult =
        await repository.createOrGetReserved(replayInput);

      assert.equal(replayResult.created, false);

      assert.equal(
        replayResult.operation.operationId,
        replayId
      );

      assert.equal(
        replayResult.operation.status,
        'completed'
      );

      assert.equal(
        (await readOperation(replayId)).retentionReady,
        true
      );

      assert.equal(
        (await readReservation(replayKey)).state,
        'terminal'
      );

      console.log(
        'PASS: identical replay repairs interrupted finalization'
      );

      const repeatedReplays = await Promise.all(
        Array.from(
          { length: 10 },
          () => repository.createOrGetReserved(replayInput)
        )
      );

      for (const result of repeatedReplays) {
        assert.equal(result.created, false);

        assert.equal(
          result.operation.operationId,
          replayId
        );

        assert.equal(
          result.operation.status,
          'completed'
        );
      }

      assert.equal(
        await Operation.countDocuments({
          idempotencyKey: replayKey,
        }),
        1
      );

      assert.equal(
        (await readOperation(replayId))
          .retentionUntil.getTime(),
        deadline.getTime()
      );

      assert.equal(
        (await readReservation(replayKey)).operationId,
        replayId
      );

      console.log(
        'PASS: concurrent terminal replays preserve original operation and deadline'
      );

      // Terminal failure replay reconciliation.

      const failedReplayKey =
        'interrupted-terminal-failure-replay';

      const failedReplayId =
        await createOperation(failedReplayKey);

      await setTerminal(
        failedReplayId,
        'terminal_failed'
      );

      const failedReplay =
        await repository.createOrGetReserved({
          ...replayInput,
          idempotencyKey: failedReplayKey,
        });

      assert.equal(failedReplay.created, false);

      assert.equal(
        failedReplay.operation.operationId,
        failedReplayId
      );

      assert.equal(
        failedReplay.operation.status,
        'terminal_failed'
      );

      assert.equal(
        (await readOperation(failedReplayId))
          .retentionReady,
        true
      );

      assert.equal(
        (await readReservation(failedReplayKey))
          .state,
        'terminal'
      );

      console.log(
        'PASS: terminal failure replay repairs retention synchronization'
      );

      // Inconsistent reservation and operation states.

      const inconsistentKey =
        'inconsistent-terminal-reservation';

      const inconsistentId =
        await createOperation(inconsistentKey);

      await reservations.markTerminal({
        idempotencyKey: inconsistentKey,
        operationId: inconsistentId,
      });

      await assert.rejects(
        repository.createOrGetReserved({
          ...replayInput,
          idempotencyKey: inconsistentKey,
        }),
        {
          code: 'PROVISIONING_RESERVATION_STATE_ERROR',
        }
      );

      assert.equal(
        (await readOperation(inconsistentId)).status,
        'pending'
      );

      assert.equal(
        (await readOperation(inconsistentId))
          .retentionReady,
        false
      );

      console.log(
        'PASS: inconsistent terminal reservation is rejected'
      );

      // Batch reconciliation without request replay.

      const batchCompletedId =
        await createOperation(
          'batch-reconciliation-completed'
        );

      const batchFailedId =
        await createOperation(
          'batch-reconciliation-failed'
        );

      const batchPendingId =
        await createOperation(
          'batch-reconciliation-pending'
        );

      const batchErrorId =
        await createOperation(
          'batch-reconciliation-error'
        );

      await setTerminal(
        batchCompletedId,
        'completed'
      );

      await setTerminal(
        batchFailedId,
        'terminal_failed'
      );

      await setTerminal(
        batchErrorId,
        'completed'
      );

      // Validate batch limits before reconciliation.

      for (const invalidLimit of [
        0,
        -1,
        1001,
        1.5,
        '10',
        null,
      ]) {
        await assert.rejects(
          repository.reconcileTerminalReservations({
            limit: invalidLimit,
          }),
          RangeError
        );
      }

      console.log(
        'PASS: invalid reconciliation limits are rejected'
      );

      // Inject an isolated reconciliation failure.

      const originalFindReservation =
        reservations.findByIdempotencyKey;

      let batchResult;

      try {
        reservations.findByIdempotencyKey =
          async (input) => {
            if (
              input.idempotencyKey ===
              'batch-reconciliation-error'
            ) {
              throw new Error(
                'CONTROLLED_PRIVATE_ERROR_DETAILS'
              );
            }

            return originalFindReservation(input);
          };

        batchResult =
          await repository.reconcileTerminalReservations({
            limit: 1000,
          });
      } finally {
        reservations.findByIdempotencyKey =
          originalFindReservation;
      }

      assert.equal(
        batchResult.scanned,
        batchResult.synchronized +
          batchResult.skipped +
          batchResult.failed
      );

      assert.ok(
        batchResult.synchronized >= 2
      );

      assert.ok(
        batchResult.failed >= 1
      );

      assert.ok(
        batchResult.skipped >= 1
      );

      assert.equal(
        (await readOperation(batchCompletedId))
          .retentionReady,
        true
      );

      assert.equal(
        (await readOperation(batchFailedId))
          .retentionReady,
        true
      );

      assert.equal(
        (await readReservation(
          'batch-reconciliation-completed'
        )).state,
        'terminal'
      );

      assert.equal(
        (await readReservation(
          'batch-reconciliation-failed'
        )).state,
        'terminal'
      );

      console.log(
        'PASS: batch reconciliation repairs terminal operations without replay'
      );

      // Failed operations remain protected.

      assert.equal(
        (await readOperation(batchErrorId))
          .retentionReady,
        false
      );

      assert.equal(
        (await readReservation(
          'batch-reconciliation-error'
        )).state,
        'active'
      );

      assert.ok(
        batchResult.failures.some(
          (failure) =>
            failure.operationId === batchErrorId &&
            failure.code ===
              'PROVISIONING_RECONCILIATION_FAILED'
        )
      );

      assert.equal(
        JSON.stringify(batchResult).includes(
          'CONTROLLED_PRIVATE_ERROR_DETAILS'
        ),
        false
      );

      console.log(
        'PASS: reconciliation isolates failures and sanitizes errors'
      );

      // Nonterminal operations must remain unchanged.

      assert.equal(
        (await readOperation(batchPendingId))
          .status,
        'pending'
      );

      assert.equal(
        (await readOperation(batchPendingId))
          .retentionReady,
        false
      );

      assert.equal(
        (await readReservation(
          'batch-reconciliation-pending'
        )).state,
        'active'
      );

      console.log(
        'PASS: batch reconciliation excludes nonterminal operations'
      );

      // Legacy operations remain protected.

      assert.equal(
        (await readOperation(legacy.operationId))
          .retentionReady,
        false
      );

      assert.equal(
        await readReservation(
          'legacy-completion-protection'
        ),
        null
      );

      console.log(
        'PASS: batch reconciliation preserves unmigrated legacy operations'
      );

      // Retry after the controlled failure is removed.

      const retryBatch =
        await repository.reconcileTerminalReservations({
          limit: 1000,
        });

      assert.ok(
        retryBatch.synchronized >= 1
      );

      assert.equal(
        (await readOperation(batchErrorId))
          .retentionReady,
        true
      );

      assert.equal(
        (await readReservation(
          'batch-reconciliation-error'
        )).state,
        'terminal'
      );

      assert.equal(
        (await readOperation(batchErrorId))
          .retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: later reconciliation repairs interrupted synchronization'
      );

      // Already synchronized records are excluded.

      const repeatedBatch =
        await repository.reconcileTerminalReservations({
          limit: 1000,
        });

      assert.equal(
        repeatedBatch.synchronized,
        0
      );

      for (const operationId of [
        batchCompletedId,
        batchFailedId,
        batchErrorId,
      ]) {
        const record =
          await readOperation(operationId);

        assert.equal(
          record.retentionReady,
          true
        );

        assert.equal(
          record.retentionUntil.getTime(),
          deadline.getTime()
        );
      }

      console.log(
        'PASS: repeated reconciliation preserves terminal deadlines'
      );

      // Bounded cursor-based pagination.

      const firstPageId =
        await createOperation(
          'batch-pagination-first'
        );

      const secondPageId =
        await createOperation(
          'batch-pagination-second'
        );

      await setTerminal(
        firstPageId,
        'completed'
      );

      await setTerminal(
        secondPageId,
        'terminal_failed'
      );

      const expectedCandidates =
        await Operation.find({
          status: {
            $in: [
              'completed',
              'terminal_failed',
            ],
          },
          retentionReady: {
            $ne: true,
          },
        })
          .sort({ operationId: 1 })
          .lean();

      let cursor;
      let scanned = 0;
      let pageCount = 0;

      do {
        const page =
          await repository.reconcileTerminalReservations({
            limit: 1,
            ...(cursor
              ? { afterOperationId: cursor }
              : {}),
          });

        assert.ok(page.scanned <= 1);

        scanned += page.scanned;
        pageCount += 1;

        assert.ok(
          pageCount <=
            expectedCandidates.length + 1
        );

        if (page.nextCursor) {
          assert.equal(
            page.nextCursor,
            expectedCandidates[scanned - 1]
              .operationId
          );
        }

        cursor = page.nextCursor;
      } while (cursor);

      assert.equal(
        scanned,
        expectedCandidates.length
      );

      assert.equal(
        (await readOperation(firstPageId))
          .retentionReady,
        true
      );

      assert.equal(
        (await readOperation(secondPageId))
          .retentionReady,
        true
      );

      console.log(
        'PASS: bounded pagination reaches all reconciliation candidates'
      );

      // Legacy reservation adoption.

      const adoptionLegacy = await Operation.create({
        operationId: 'legacy-adoption-original-id',
        idempotencyKey: 'legacy-adoption-key',
        requestFingerprint: 'a'.repeat(64),
        type: 'new_tenant',
        status: 'pending',
        steps: [
          { name: 'create_identity' },
        ],
      });

      const adoptionInput = {
        operationId: adoptionLegacy.operationId,
        idempotencyKey: adoptionLegacy.idempotencyKey,
        requestFingerprint:
          adoptionLegacy.requestFingerprint,
        type: adoptionLegacy.type,
      };

      const adopted =
        await reservations.adoptExistingOperation(
          adoptionInput
        );

      assert.equal(adopted.created, true);

      assert.equal(
        adopted.reservation.operationId,
        adoptionLegacy.operationId
      );

      assert.equal(
        adopted.reservation.idempotencyKey,
        adoptionInput.idempotencyKey
      );

      assert.equal(
        adopted.reservation.requestFingerprint,
        adoptionInput.requestFingerprint
      );

      assert.equal(
        adopted.reservation.type,
        adoptionInput.type
      );

      assert.equal(
        adopted.reservation.state,
        'active'
      );

      console.log(
        'PASS: adoption preserves original operation identity'
      );

      // Repeated adoption is idempotent.

      const repeatedAdoption =
        await reservations.adoptExistingOperation(
          adoptionInput
        );

      assert.equal(
        repeatedAdoption.created,
        false
      );

      assert.equal(
        repeatedAdoption.reservation.operationId,
        adoptionLegacy.operationId
      );

      console.log(
        'PASS: repeated adoption reuses original reservation'
      );

      // Conflicting fingerprints and types.

      await assert.rejects(
        reservations.adoptExistingOperation({
          ...adoptionInput,
          requestFingerprint: 'b'.repeat(64),
        }),
        {
          code: 'IDEMPOTENCY_CONFLICT',
        }
      );

      await assert.rejects(
        reservations.adoptExistingOperation({
          ...adoptionInput,
          type: 'existing_tenant',
        }),
        {
          code: 'IDEMPOTENCY_CONFLICT',
        }
      );

      console.log(
        'PASS: adoption rejects conflicting request intent'
      );

      // Same key with a different operation ID.

      await assert.rejects(
        reservations.adoptExistingOperation({
          ...adoptionInput,
          operationId: 'different-legacy-operation',
        }),
        {
          code: 'PROVISIONING_RESERVATION_MISMATCH',
        }
      );

      console.log(
        'PASS: adoption rejects conflicting operation ID'
      );

      // Same operation ID with a different key.

      await assert.rejects(
        reservations.adoptExistingOperation({
          ...adoptionInput,
          idempotencyKey: 'different-legacy-key',
        }),
        {
          code: 'PROVISIONING_RESERVATION_MISMATCH',
        }
      );

      assert.equal(
        await readReservation('different-legacy-key'),
        null
      );

      console.log(
        'PASS: adoption rejects duplicate operation ownership'
      );

      // Concurrent adoption of the same legacy operation.

      const concurrentLegacy =
        await Operation.create({
          operationId: 'legacy-concurrent-adoption-id',
          idempotencyKey: 'legacy-concurrent-adoption-key',
          requestFingerprint: 'a'.repeat(64),
          type: 'new_tenant',
          status: 'pending',
          steps: [
            { name: 'create_identity' },
          ],
        });

      const concurrentAdoptionInput = {
        operationId: concurrentLegacy.operationId,
        idempotencyKey: concurrentLegacy.idempotencyKey,
        requestFingerprint:
          concurrentLegacy.requestFingerprint,
        type: concurrentLegacy.type,
      };

      const concurrentAdoptions =
        await Promise.all(
          Array.from(
            { length: 10 },
            () =>
              reservations.adoptExistingOperation(
                concurrentAdoptionInput
              )
          )
        );

      assert.equal(
        concurrentAdoptions.filter(
          (result) => result.created
        ).length,
        1
      );

      for (const result of concurrentAdoptions) {
        assert.equal(
          result.reservation.operationId,
          concurrentLegacy.operationId
        );

        assert.equal(
          result.reservation.state,
          'active'
        );
      }

      console.log(
        'PASS: concurrent adoption creates exactly one reservation'
      );

      // Adoption must not reset terminal reservations.

      await setTerminal(
        adoptionLegacy.operationId,
        'completed'
      );

      await synchronize(
        adoptionLegacy.operationId
      );

      const terminalAdoption =
        await reservations.adoptExistingOperation(
          adoptionInput
        );

      assert.equal(
        terminalAdoption.created,
        false
      );

      assert.equal(
        terminalAdoption.reservation.state,
        'terminal'
      );

      assert.equal(
        terminalAdoption.reservation.operationId,
        adoptionLegacy.operationId
      );

      assert.equal(
        (await readOperation(
          adoptionLegacy.operationId
        )).retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: adoption preserves terminal reservation and deadline'
      );

      // Migrated nonterminal operation can be replayed.

      const adoptedReplay =
        await repository.createOrGetReserved({
          idempotencyKey:
            concurrentLegacy.idempotencyKey,
          requestFingerprint:
            concurrentLegacy.requestFingerprint,
          type: concurrentLegacy.type,
          steps: [
            { name: 'create_identity' },
          ],
        });

      assert.equal(
        adoptedReplay.created,
        false
      );

      assert.equal(
        adoptedReplay.operation.operationId,
        concurrentLegacy.operationId
      );

      assert.equal(
        adoptedReplay.operation.status,
        'pending'
      );

      assert.equal(
        await Operation.countDocuments({
          idempotencyKey:
            concurrentLegacy.idempotencyKey,
        }),
        1
      );

      console.log(
        'PASS: adopted operation supports replay without duplication'
      );

      // Individual legacy operation migration.

      async function createLegacyMigrationRecord(
        key,
        status,
        extra = {}
      ) {
        return Operation.create({
          operationId: key + '-original',
          idempotencyKey: key,
          requestFingerprint: 'a'.repeat(64),
          type: 'new_tenant',
          status,
          steps: [
            { name: 'create_identity' },
          ],
          ...extra,
        });
      }

      async function migrateRecord(record) {
        return repository.migrateLegacyOperation({
          operationId: record.operationId,
        });
      }

      // 1. Pending legacy operation.

      const migrationPending =
        await createLegacyMigrationRecord(
          'migration-pending',
          'pending'
        );

      const migratedPending =
        await migrateRecord(migrationPending);

      assert.equal(
        migratedPending.operationId,
        'migration-pending-original'
      );

      assert.equal(
        migratedPending.reservationCreated,
        true
      );

      assert.equal(
        migratedPending.status,
        'pending'
      );

      assert.equal(
        migratedPending.retentionReady,
        false
      );

      assert.equal(
        migratedPending.requiresRetentionReview,
        false
      );

      assert.equal(
        (await readReservation(
          'migration-pending'
        )).state,
        'active'
      );

      assert.equal(
        (await readOperation(
          migrationPending.operationId
        )).status,
        'pending'
      );

      console.log(
        'PASS: migration preserves pending operation identity'
      );

      // 2. In-progress operation and lease preservation.

      const migrationInProgress =
        await createLegacyMigrationRecord(
          'migration-in-progress',
          'in_progress',
          {
            leaseOwner: 'migration-worker',
            leaseToken: 'migration-token',
            leaseExpiresAt: new Date(
              terminalAt.getTime() + 60000
            ),
          }
        );

      const beforeInProgress =
        await readOperation(
          migrationInProgress.operationId
        );

      const migratedInProgress =
        await migrateRecord(
          migrationInProgress
        );

      const afterInProgress =
        await readOperation(
          migrationInProgress.operationId
        );

      assert.equal(
        migratedInProgress.status,
        'in_progress'
      );

      assert.equal(
        migratedInProgress.retentionReady,
        false
      );

      assert.equal(
        (await readReservation(
          'migration-in-progress'
        )).state,
        'active'
      );

      assert.equal(
        afterInProgress.leaseOwner,
        beforeInProgress.leaseOwner
      );

      assert.equal(
        afterInProgress.leaseToken,
        beforeInProgress.leaseToken
      );

      assert.equal(
        afterInProgress.leaseExpiresAt.getTime(),
        beforeInProgress.leaseExpiresAt.getTime()
      );

      assert.deepEqual(
        afterInProgress.steps,
        beforeInProgress.steps
      );

      console.log(
        'PASS: migration preserves in-progress operation and lease'
      );

      // 3. Recoverable failure remains recoverable.

      const migrationRecoverable =
        await createLegacyMigrationRecord(
          'migration-recoverable',
          'failed'
        );

      const migratedRecoverable =
        await migrateRecord(
          migrationRecoverable
        );

      assert.equal(
        migratedRecoverable.status,
        'failed'
      );

      assert.equal(
        migratedRecoverable.retentionReady,
        false
      );

      assert.equal(
        (await readReservation(
          'migration-recoverable'
        )).state,
        'active'
      );

      assert.equal(
        (await readOperation(
          migrationRecoverable.operationId
        )).retentionUntil,
        undefined
      );

      console.log(
        'PASS: migration preserves recoverable failure'
      );

      // 4. Completed operation with valid metadata.

      const migrationCompleted =
        await createLegacyMigrationRecord(
          'migration-completed',
          'completed',
          {
            completedAt: terminalAt,
            retentionUntil: deadline,
            retentionReady: false,
            steps: [
              {
                name: 'create_identity',
                status: 'completed',
                attempts: 1,
                completedAt: terminalAt,
              },
            ],
          }
        );

      const migratedCompleted =
        await migrateRecord(
          migrationCompleted
        );

      assert.equal(
        migratedCompleted.retentionReady,
        true
      );

      assert.equal(
        migratedCompleted.requiresRetentionReview,
        false
      );

      assert.equal(
        (await readReservation(
          'migration-completed'
        )).state,
        'terminal'
      );

      assert.equal(
        (await readOperation(
          migrationCompleted.operationId
        )).retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: migration synchronizes valid completed operation'
      );

      // 5. Terminal failure with valid metadata.

      const migrationTerminalFailure =
        await createLegacyMigrationRecord(
          'migration-terminal-failure',
          'terminal_failed',
          {
            failedAt: terminalAt,
            retentionUntil: deadline,
            retentionReady: false,
          }
        );

      const migratedTerminalFailure =
        await migrateRecord(
          migrationTerminalFailure
        );

      assert.equal(
        migratedTerminalFailure.retentionReady,
        true
      );

      assert.equal(
        (await readReservation(
          'migration-terminal-failure'
        )).state,
        'terminal'
      );

      assert.equal(
        (await readOperation(
          migrationTerminalFailure.operationId
        )).retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: migration synchronizes valid terminal failure'
      );

      // 6. Historical completion without reliable timestamps.

      const migrationHistorical =
        await createLegacyMigrationRecord(
          'migration-historical',
          'completed'
        );

      const migratedHistorical =
        await migrateRecord(
          migrationHistorical
        );

      const historicalRecord =
        await readOperation(
          migrationHistorical.operationId
        );

      assert.equal(
        migratedHistorical.retentionReady,
        false
      );

      assert.equal(
        migratedHistorical.requiresRetentionReview,
        true
      );

      assert.equal(
        historicalRecord.completedAt,
        undefined
      );

      assert.equal(
        historicalRecord.retentionUntil,
        undefined
      );

      assert.equal(
        (await readReservation(
          'migration-historical'
        )).state,
        'terminal'
      );

      console.log(
        'PASS: historical migration does not invent retention timestamps'
      );

      // 7. Incorrect retention deadline remains protected.

      const migrationInvalidDeadline =
        await createLegacyMigrationRecord(
          'migration-invalid-deadline',
          'completed',
          {
            completedAt: terminalAt,
            retentionUntil: new Date(
              deadline.getTime() + 1000
            ),
            retentionReady: false,
          }
        );

      const migratedInvalidDeadline =
        await migrateRecord(
          migrationInvalidDeadline
        );

      assert.equal(
        migratedInvalidDeadline.retentionReady,
        false
      );

      assert.equal(
        migratedInvalidDeadline.requiresRetentionReview,
        true
      );

      assert.equal(
        (await readOperation(
          migrationInvalidDeadline.operationId
        )).retentionUntil.getTime(),
        deadline.getTime() + 1000
      );

      assert.equal(
        (await readReservation(
          'migration-invalid-deadline'
        )).state,
        'terminal'
      );

      console.log(
        'PASS: migration protects incorrect historical deadlines'
      );

      // 8. Conflicting terminal timestamps remain protected.

      const migrationConflictingDates =
        await createLegacyMigrationRecord(
          'migration-conflicting-dates',
          'completed',
          {
            completedAt: terminalAt,
            failedAt: terminalAt,
            retentionUntil: deadline,
            retentionReady: false,
          }
        );

      const migratedConflictingDates =
        await migrateRecord(
          migrationConflictingDates
        );

      assert.equal(
        migratedConflictingDates.retentionReady,
        false
      );

      assert.equal(
        migratedConflictingDates.requiresRetentionReview,
        true
      );

      console.log(
        'PASS: migration protects conflicting terminal timestamps'
      );

      // 9. Repeated migration preserves state and deadline.

      const repeatedMigration =
        await migrateRecord(
          migrationCompleted
        );

      assert.equal(
        repeatedMigration.reservationCreated,
        false
      );

      assert.equal(
        repeatedMigration.retentionReady,
        true
      );

      assert.equal(
        (await readOperation(
          migrationCompleted.operationId
        )).retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: repeated migration preserves terminal deadline'
      );

      // 10. Unknown operation does not create a reservation.

      const missingMigration =
        await repository.migrateLegacyOperation({
          operationId: 'missing-migration-operation',
        });

      assert.equal(
        missingMigration,
        null
      );

      console.log(
        'PASS: migration returns null for unknown operation'
      );

      // 11. Conflicting reservation ownership.

      const migrationConflict =
        await createLegacyMigrationRecord(
          'migration-reservation-conflict',
          'pending'
        );

      await reservations.reserve({
        idempotencyKey:
          migrationConflict.idempotencyKey,
        requestFingerprint:
          migrationConflict.requestFingerprint,
        type: migrationConflict.type,
      });

      await assert.rejects(
        migrateRecord(migrationConflict),
        {
          code: 'PROVISIONING_RESERVATION_MISMATCH',
        }
      );

      assert.equal(
        (await readOperation(
          migrationConflict.operationId
        )).status,
        'pending'
      );

      console.log(
        'PASS: migration rejects conflicting reservation ownership'
      );

      // 12. Concurrent migration preserves original identity.

      const migrationConcurrent =
        await createLegacyMigrationRecord(
          'migration-concurrent',
          'pending'
        );

      const concurrentMigrations =
        await Promise.all(
          Array.from(
            { length: 10 },
            () => migrateRecord(
              migrationConcurrent
            )
          )
        );

      assert.equal(
        concurrentMigrations.filter(
          (result) =>
            result.reservationCreated
        ).length,
        1
      );

      for (const result of concurrentMigrations) {
        assert.equal(
          result.operationId,
          migrationConcurrent.operationId
        );

        assert.equal(
          result.retentionReady,
          false
        );
      }

      assert.equal(
        (await readReservation(
          'migration-concurrent'
        )).operationId,
        migrationConcurrent.operationId
      );

      console.log(
        'PASS: concurrent migration preserves one reservation'
      );

      // Conflicting terminal timestamps must remain protected
      // through every synchronization entry point.

      await assert.rejects(
        repository.synchronizeTerminalReservation({
          operationId:
            migrationConflictingDates.operationId,
        }),
        {
          code: 'PROVISIONING_RETENTION_STATE_ERROR',
        }
      );

      assert.equal(
        (await readOperation(
          migrationConflictingDates.operationId
        )).retentionReady,
        false
      );

      console.log(
        'PASS: synchronization rejects conflicting completion timestamps'
      );

      const conflictingFailure =
        await createLegacyMigrationRecord(
          'migration-conflicting-failure-dates',
          'terminal_failed',
          {
            completedAt: terminalAt,
            failedAt: terminalAt,
            retentionUntil: deadline,
            retentionReady: false,
          }
        );

      const conflictingFailureMigration =
        await migrateRecord(conflictingFailure);

      assert.equal(
        conflictingFailureMigration
          .requiresRetentionReview,
        true
      );

      await assert.rejects(
        repository.synchronizeTerminalReservation({
          operationId:
            conflictingFailure.operationId,
        }),
        {
          code: 'PROVISIONING_RETENTION_STATE_ERROR',
        }
      );

      assert.equal(
        (await readOperation(
          conflictingFailure.operationId
        )).retentionReady,
        false
      );

      console.log(
        'PASS: synchronization rejects conflicting failure timestamps'
      );

      // Batch reconciliation must not bypass protection.

      const conflictingDatesBatch =
        await repository.reconcileTerminalReservations({
          limit: 1000,
        });

      for (const operationId of [
        migrationConflictingDates.operationId,
        conflictingFailure.operationId,
      ]) {
        assert.ok(
          conflictingDatesBatch.failures.some(
            (failure) =>
              failure.operationId === operationId &&
              failure.code ===
                'PROVISIONING_RETENTION_STATE_ERROR'
          )
        );

        const protectedRecord =
          await readOperation(operationId);

        assert.equal(
          protectedRecord.retentionReady,
          false
        );

        assert.equal(
          protectedRecord.retentionUntil.getTime(),
          deadline.getTime()
        );

        assert.equal(
          protectedRecord.completedAt.getTime(),
          terminalAt.getTime()
        );

        assert.equal(
          protectedRecord.failedAt.getTime(),
          terminalAt.getTime()
        );

        assert.equal(
          (await readReservation(
            protectedRecord.idempotencyKey
          )).state,
          'terminal'
        );
      }

      console.log(
        'PASS: batch reconciliation preserves conflicting historical records'
      );

      // Batch legacy migration verification.

      const batchMigrationPending =
        await createLegacyMigrationRecord(
          'batch-migration-new-pending',
          'pending'
        );

      const batchMigrationCompleted =
        await createLegacyMigrationRecord(
          'batch-migration-new-completed',
          'completed',
          {
            completedAt: terminalAt,
            retentionUntil: deadline,
            retentionReady: false,
            steps: [
              {
                name: 'create_identity',
                status: 'completed',
                attempts: 1,
                completedAt: terminalAt,
              },
            ],
          }
        );

      const batchMigrationHistorical =
        await createLegacyMigrationRecord(
          'batch-migration-new-historical',
          'completed'
        );

      const batchMigrationError =
        await createLegacyMigrationRecord(
          'batch-migration-new-error',
          'pending'
        );

      // 1. Reject invalid limits and cursors.

      for (const invalidLimit of [
        0,
        -1,
        1001,
        1.5,
        '10',
        null,
      ]) {
        await assert.rejects(
          repository.migrateLegacyOperations({
            limit: invalidLimit,
          }),
          RangeError
        );
      }

      for (const invalidCursor of [
        '',
        'invalid cursor',
        null,
        123,
      ]) {
        await assert.rejects(
          repository.migrateLegacyOperations({
            afterOperationId: invalidCursor,
          })
        );
      }

      console.log(
        'PASS: batch migration rejects invalid limits and cursors'
      );

      // 2. Inject a controlled migration failure.

      const originalAdoption =
        reservations.adoptExistingOperation;

      let migrationBatch;

      try {
        reservations.adoptExistingOperation =
          async (input) => {
            if (
              input.operationId ===
              batchMigrationError.operationId
            ) {
              throw new Error(
                'PRIVATE_MIGRATION_ERROR_DETAILS'
              );
            }

            return originalAdoption(input);
          };

        migrationBatch =
          await repository.migrateLegacyOperations({
            limit: 1000,
          });
      } finally {
        reservations.adoptExistingOperation =
          originalAdoption;
      }

      assert.equal(
        migrationBatch.scanned,
        migrationBatch.migrated +
          migrationBatch.skipped +
          migrationBatch.failed
      );

      assert.ok(
        migrationBatch.reservationsCreated >= 3
      );

      assert.equal(
        migrationBatch.nextCursor,
        null
      );

      assert.equal(
        (await readReservation(
          batchMigrationPending.idempotencyKey
        )).state,
        'active'
      );

      assert.equal(
        (await readOperation(
          batchMigrationPending.operationId
        )).status,
        'pending'
      );

      console.log(
        'PASS: batch migration adopts pending legacy operations'
      );

      // 3. Valid completed records become eligible.

      assert.equal(
        (await readReservation(
          batchMigrationCompleted.idempotencyKey
        )).state,
        'terminal'
      );

      const migratedBatchCompletion =
        await readOperation(
          batchMigrationCompleted.operationId
        );

      assert.equal(
        migratedBatchCompletion.retentionReady,
        true
      );

      assert.equal(
        migratedBatchCompletion.retentionUntil.getTime(),
        deadline.getTime()
      );

      console.log(
        'PASS: batch migration synchronizes valid terminal records'
      );

      // 4. Historical records remain protected.

      assert.ok(
        migrationBatch.reviewOperationIds.includes(
          batchMigrationHistorical.operationId
        )
      );

      assert.equal(
        migrationBatch.requiresRetentionReview,
        migrationBatch.reviewOperationIds.length
      );

      const protectedHistorical =
        await readOperation(
          batchMigrationHistorical.operationId
        );

      assert.equal(
        protectedHistorical.retentionReady,
        false
      );

      assert.equal(
        protectedHistorical.completedAt,
        undefined
      );

      assert.equal(
        protectedHistorical.retentionUntil,
        undefined
      );

      assert.equal(
        (await readReservation(
          batchMigrationHistorical.idempotencyKey
        )).state,
        'terminal'
      );

      console.log(
        'PASS: batch migration reports historical records for review'
      );

      // 5. Conflicting ownership is isolated.

      assert.ok(
        migrationBatch.failures.some(
          (failure) =>
            failure.operationId ===
              migrationConflict.operationId &&
            failure.code ===
              'PROVISIONING_RESERVATION_MISMATCH'
        )
      );

      assert.equal(
        (await readOperation(
          migrationConflict.operationId
        )).status,
        'pending'
      );

      console.log(
        'PASS: batch migration isolates reservation conflicts'
      );

      // 6. Unexpected errors are sanitized.

      assert.ok(
        migrationBatch.failures.some(
          (failure) =>
            failure.operationId ===
              batchMigrationError.operationId &&
            failure.code ===
              'PROVISIONING_MIGRATION_FAILED'
        )
      );

      assert.equal(
        JSON.stringify(migrationBatch).includes(
          'PRIVATE_MIGRATION_ERROR_DETAILS'
        ),
        false
      );

      assert.equal(
        await readReservation(
          batchMigrationError.idempotencyKey
        ),
        null
      );

      console.log(
        'PASS: batch migration sanitizes unexpected errors'
      );

      // 7. Retry after interruption.

      const retriedMigrationBatch =
        await repository.migrateLegacyOperations({
          limit: 1000,
        });

      assert.ok(
        retriedMigrationBatch.reservationsCreated >= 1
      );

      assert.equal(
        (await readReservation(
          batchMigrationError.idempotencyKey
        )).operationId,
        batchMigrationError.operationId
      );

      assert.equal(
        (await readReservation(
          batchMigrationError.idempotencyKey
        )).state,
        'active'
      );

      console.log(
        'PASS: repeated batch migration repairs interrupted adoption'
      );

      // 8. Repeated migration does not duplicate reservations.

      const repeatedMigrationBatch =
        await repository.migrateLegacyOperations({
          limit: 1000,
        });

      assert.equal(
        repeatedMigrationBatch.reservationsCreated,
        0
      );

      assert.equal(
        (await readOperation(
          batchMigrationCompleted.operationId
        )).retentionUntil.getTime(),
        deadline.getTime()
      );

      assert.equal(
        (await readOperation(
          batchMigrationHistorical.operationId
        )).retentionReady,
        false
      );

      console.log(
        'PASS: repeated batch migration preserves reservations and deadlines'
      );

      // 9. Bounded pagination across all existing operations.

      const migrationPageOne =
        await createLegacyMigrationRecord(
          'batch-migration-pagination-one',
          'pending'
        );

      const migrationPageTwo =
        await createLegacyMigrationRecord(
          'batch-migration-pagination-two',
          'failed'
        );

      const expectedMigrationRecords =
        await Operation.find({})
          .sort({ operationId: 1 })
          .lean();

      const migrationPageSize = 3;

      let migrationCursor;
      let migrationScanned = 0;
      let migrationPageCount = 0;

      do {
        const page =
          await repository.migrateLegacyOperations({
            limit: migrationPageSize,
            ...(migrationCursor
              ? {
                  afterOperationId:
                    migrationCursor,
                }
              : {}),
          });

        assert.ok(
          page.scanned <= migrationPageSize
        );

        assert.equal(
          page.scanned,
          page.migrated +
            page.skipped +
            page.failed
        );

        migrationScanned += page.scanned;
        migrationPageCount += 1;

        assert.ok(
          migrationPageCount <=
            Math.ceil(
              expectedMigrationRecords.length /
                migrationPageSize
            ) + 1
        );

        if (page.nextCursor) {
          assert.equal(
            page.nextCursor,
            expectedMigrationRecords[
              migrationScanned - 1
            ].operationId
          );
        }

        migrationCursor = page.nextCursor;
      } while (migrationCursor);

      assert.equal(
        migrationScanned,
        expectedMigrationRecords.length
      );

      for (const record of [
        migrationPageOne,
        migrationPageTwo,
      ]) {
        const reservation =
          await readReservation(
            record.idempotencyKey
          );

        assert.equal(
          reservation.operationId,
          record.operationId
        );

        assert.equal(
          reservation.state,
          'active'
        );

        assert.equal(
          (await readOperation(
            record.operationId
          )).retentionReady,
          false
        );
      }

      console.log(
        'PASS: bounded batch migration reaches all existing operations'
      );

      // Historical terminal replay compatibility.

      async function replayHistoricalOperation(record) {
        return repository.createOrGetReserved({
          idempotencyKey: record.idempotencyKey,
          requestFingerprint:
            record.requestFingerprint,
          type: record.type,
          steps: [
            { name: 'create_identity' },
          ],
        });
      }

      const historicalReplay =
        await replayHistoricalOperation(
          migrationHistorical
        );

      assert.equal(
        historicalReplay.created,
        false
      );

      assert.equal(
        historicalReplay.operation.operationId,
        migrationHistorical.operationId
      );

      assert.equal(
        historicalReplay.operation.status,
        'completed'
      );

      const historicalAfterReplay =
        await readOperation(
          migrationHistorical.operationId
        );

      assert.equal(
        historicalAfterReplay.retentionReady,
        false
      );

      assert.equal(
        historicalAfterReplay.completedAt,
        undefined
      );

      assert.equal(
        historicalAfterReplay.retentionUntil,
        undefined
      );

      console.log(
        'PASS: historical completion replay preserves retention protection'
      );

      // Historical terminal failure replay.

      const historicalFailedReplayRecord =
        await createLegacyMigrationRecord(
          'historical-failed-replay',
          'terminal_failed'
        );

      await migrateRecord(
        historicalFailedReplayRecord
      );

      const historicalFailedReplay =
        await replayHistoricalOperation(
          historicalFailedReplayRecord
        );

      assert.equal(
        historicalFailedReplay.created,
        false
      );

      assert.equal(
        historicalFailedReplay.operation.status,
        'terminal_failed'
      );

      assert.equal(
        historicalFailedReplay.operation.operationId,
        historicalFailedReplayRecord.operationId
      );

      assert.equal(
        (await readOperation(
          historicalFailedReplayRecord.operationId
        )).retentionReady,
        false
      );

      console.log(
        'PASS: historical terminal failure replay preserves original state'
      );

      // Invalid historical deadlines remain unchanged.

      const invalidDeadlineReplay =
        await replayHistoricalOperation(
          migrationInvalidDeadline
        );

      assert.equal(
        invalidDeadlineReplay.created,
        false
      );

      const invalidDeadlineAfterReplay =
        await readOperation(
          migrationInvalidDeadline.operationId
        );

      assert.equal(
        invalidDeadlineAfterReplay.retentionReady,
        false
      );

      assert.equal(
        invalidDeadlineAfterReplay
          .retentionUntil.getTime(),
        deadline.getTime() + 1000
      );

      console.log(
        'PASS: historical replay does not modify invalid retention deadlines'
      );

      // Conflicting historical timestamps remain protected.

      const conflictingHistoricalReplay =
        await replayHistoricalOperation(
          migrationConflictingDates
        );

      assert.equal(
        conflictingHistoricalReplay.created,
        false
      );

      const conflictingHistoricalAfterReplay =
        await readOperation(
          migrationConflictingDates.operationId
        );

      assert.equal(
        conflictingHistoricalAfterReplay.retentionReady,
        false
      );

      assert.equal(
        conflictingHistoricalAfterReplay
          .completedAt.getTime(),
        terminalAt.getTime()
      );

      assert.equal(
        conflictingHistoricalAfterReplay
          .failedAt.getTime(),
        terminalAt.getTime()
      );

      console.log(
        'PASS: historical replay preserves conflicting timestamps without enabling retention'
      );

      // Conflicting request intent remains rejected.

      await assert.rejects(
        repository.createOrGetReserved({
          idempotencyKey:
            migrationHistorical.idempotencyKey,
          requestFingerprint: 'b'.repeat(64),
          type: migrationHistorical.type,
          steps: [
            { name: 'create_identity' },
          ],
        }),
        {
          code: 'IDEMPOTENCY_CONFLICT',
        }
      );

      console.log(
        'PASS: historical replay rejects conflicting request intent'
      );

      // Concurrent historical replays cannot duplicate work.

      const concurrentHistoricalReplays =
        await Promise.all(
          Array.from(
            { length: 10 },
            () => replayHistoricalOperation(
              migrationHistorical
            )
          )
        );

      for (const result of concurrentHistoricalReplays) {
        assert.equal(result.created, false);

        assert.equal(
          result.operation.operationId,
          migrationHistorical.operationId
        );
      }

      assert.equal(
        await Operation.countDocuments({
          idempotencyKey:
            migrationHistorical.idempotencyKey,
        }),
        1
      );

      assert.equal(
        (await readOperation(
          migrationHistorical.operationId
        )).retentionReady,
        false
      );

      console.log(
        'PASS: concurrent historical replays preserve one protected operation'
      );

      // 9. TTL remains disabled.

      const indexes =
        await Operation.collection.listIndexes().toArray();

      assert.equal(
        indexes.some(
          (index) => index.expireAfterSeconds !== undefined
        ),
        false
      );

      console.log(
        'PASS: provisioning TTL remains disabled'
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
