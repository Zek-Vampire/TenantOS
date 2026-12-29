'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  createProvisioningOperationModel,
} = require('../../src/models/provisioning-operation.model');

const {
  createProvisioningOperationRepository,
} = require('../../src/repositories/provisioning-operation.repository');

const {
  createProvisioningIdempotencyModel,
} = require('../../src/models/provisioning-idempotency.model');

const {
  createProvisioningIdempotencyRepository,
} = require('../../src/repositories/provisioning-idempotency.repository');

const TEST_URI = process.env.TENANTOS_TEST_MONGODB_URI;
const TEST_ENABLED = TEST_URI === 'mongodb://127.0.0.1:27018';

const TEST_DB = 'tenantos_it_provisioning_leases';

test(
  'real MongoDB integration: provisioning leases prevent concurrent and stale worker updates and support recovery',
  {
    skip: TEST_ENABLED
      ? false
      : 'Set TENANTOS_TEST_MONGODB_URI to the dedicated local test MongoDB URI',
  },
  async () => {
    let connection;

    try {
      connection = await mongoose.createConnection(
        TEST_URI,
        {
          dbName: TEST_DB,
          autoIndex: false,
        }
      ).asPromise();

      await connection.dropDatabase();

      const ProvisioningOperation =
        createProvisioningOperationModel(connection);

      await ProvisioningOperation.init();

      const ProvisioningIdempotency =
        createProvisioningIdempotencyModel(connection);

      const provisioningIdempotencyRepository =
        createProvisioningIdempotencyRepository({
          ProvisioningIdempotency,
        });

      const repository = createProvisioningOperationRepository({
        ProvisioningOperation,
        provisioningIdempotencyRepository,
      });

      const baseTime = new Date('2026-12-21T12:00:00.000Z');

      // Create an operation for simultaneous worker acquisition.
      const created = await repository.createOrGet({
        idempotencyKey: 'integration-concurrent-lease',
        requestFingerprint: 'a'.repeat(64),
        type: 'new_tenant',
        steps: [
          { name: 'create_identity' },
          { name: 'create_tenant' },
        ],
      });

      assert.equal(created.created, true);

      const operationId = created.operation.operationId;

      // Two workers attempt to acquire the same operation.
      const competingResults = await Promise.all([
        repository.acquireLease({
          operationId,
          leaseOwner: 'worker-one',
          now: baseTime,
          leaseDurationMs: 30000,
        }),
        repository.acquireLease({
          operationId,
          leaseOwner: 'worker-two',
          now: baseTime,
          leaseDurationMs: 30000,
        }),
      ]);

      const successfulLeases = competingResults.filter(Boolean);

      assert.equal(
        successfulLeases.length,
        1,
        'Exactly one worker must acquire the active lease'
      );

      const firstLease = successfulLeases[0];

      assert.ok(firstLease.leaseToken);
      assert.ok(firstLease.leaseExpiresAt);

      // Verify the winning worker can start a step.
      const started = await repository.markStepInProgress({
        operationId,
        stepName: 'create_identity',
        leaseOwner: firstLease.leaseOwner,
        leaseToken: firstLease.leaseToken,
        now: baseTime,
      });

      assert.ok(started);
      assert.equal(started.steps[0].status, 'in_progress');
      assert.equal(started.steps[0].attempts, 1);

      // Verify that the winning worker can renew its lease.
      const renewed = await repository.renewLease({
        operationId,
        leaseOwner: firstLease.leaseOwner,
        leaseToken: firstLease.leaseToken,
        now: new Date(baseTime.getTime() + 5000),
        leaseDurationMs: 60000,
      });

      assert.ok(renewed);
      assert.equal(
        renewed.leaseExpiresAt.getTime(),
        baseTime.getTime() + 65000
      );

      // Release the lease, then let another worker acquire it.
      const released = await repository.releaseLease({
        operationId,
        leaseOwner: firstLease.leaseOwner,
        leaseToken: firstLease.leaseToken,
        now: new Date(baseTime.getTime() + 6000),
      });

      assert.ok(released);
      assert.equal(released.leaseToken, undefined);

      const secondLease = await repository.acquireLease({
        operationId,
        leaseOwner: 'worker-three',
        now: new Date(baseTime.getTime() + 6000),
        leaseDurationMs: 30000,
      });

      assert.ok(secondLease);
      assert.notEqual(
        secondLease.leaseToken,
        firstLease.leaseToken
      );

      // The old worker must not update a step using its stale token.
      const staleUpdate = await repository.markStepCompleted({
        operationId,
        stepName: 'create_identity',
        leaseOwner: firstLease.leaseOwner,
        leaseToken: firstLease.leaseToken,
        now: new Date(baseTime.getTime() + 7000),
      });

      assert.equal(staleUpdate, null);

      // The current worker can resume and complete the step.
      const resumed = await repository.markStepInProgress({
        operationId,
        stepName: 'create_identity',
        leaseOwner: secondLease.leaseOwner,
        leaseToken: secondLease.leaseToken,
        now: new Date(baseTime.getTime() + 7000),
      });

      assert.ok(resumed);
      assert.equal(resumed.steps[0].attempts, 2);

      const completed = await repository.markStepCompleted({
        operationId,
        stepName: 'create_identity',
        leaseOwner: secondLease.leaseOwner,
        leaseToken: secondLease.leaseToken,
        now: new Date(baseTime.getTime() + 8000),
      });

      assert.ok(completed);
      assert.equal(completed.steps[0].status, 'completed');

      // Create another operation to verify expiry-based recovery.
      const expiryOperation = await repository.createOrGet({
        idempotencyKey: 'integration-expired-lease',
        requestFingerprint: 'b'.repeat(64),
        type: 'existing_tenant',
        steps: [
          { name: 'create_membership' },
        ],
      });

      const expiryOperationId =
        expiryOperation.operation.operationId;

      const originalLease = await repository.acquireLease({
        operationId: expiryOperationId,
        leaseOwner: 'worker-old',
        now: baseTime,
        leaseDurationMs: 10000,
      });

      assert.ok(originalLease);

      // At the exact expiry time, another worker may take over.
      const recoveredLease = await repository.acquireLease({
        operationId: expiryOperationId,
        leaseOwner: 'worker-recovery',
        now: new Date(baseTime.getTime() + 10000),
        leaseDurationMs: 30000,
      });

      assert.ok(recoveredLease);
      assert.equal(recoveredLease.leaseOwner, 'worker-recovery');
      assert.notEqual(
        recoveredLease.leaseToken,
        originalLease.leaseToken
      );

      // The expired worker cannot renew its old lease.
      const staleRenewal = await repository.renewLease({
        operationId: expiryOperationId,
        leaseOwner: originalLease.leaseOwner,
        leaseToken: originalLease.leaseToken,
        now: new Date(baseTime.getTime() + 10000),
      });

      assert.equal(staleRenewal, null);

      // Verify the persisted database state.
      const storedOperation =
        await repository.findByOperationId({
          operationId,
        });

      assert.equal(storedOperation.steps[0].status, 'completed');
      assert.equal(storedOperation.steps[0].attempts, 2);

      const storedExpiryOperation =
        await repository.findByOperationId({
          operationId: expiryOperationId,
        });

      assert.equal(
        storedExpiryOperation.leaseOwner,
        'worker-recovery'
      );

      // Read the raw persisted document because repository lookups
      // intentionally redact lease tokens from generic results.
      const persistedExpiryOperation =
        await ProvisioningOperation.findOne({
          operationId: expiryOperationId,
        }).lean();

      assert.ok(persistedExpiryOperation);

      assert.equal(
        persistedExpiryOperation.leaseToken,
        recoveredLease.leaseToken
      );

      // Create an operation that can be completed after all steps finish.
      const completionOperation = await repository.createOrGet({
        idempotencyKey: 'integration-completion',
        requestFingerprint: 'c'.repeat(64),
        type: 'new_tenant',
        steps: [
          { name: 'create_identity' },
          { name: 'create_membership' },
        ],
      });

      const completionOperationId =
        completionOperation.operation.operationId;

      const completionLease = await repository.acquireLease({
        operationId: completionOperationId,
        leaseOwner: 'worker-completion',
        now: baseTime,
        leaseDurationMs: 30000,
      });

      assert.ok(completionLease);

      for (const stepName of [
        'create_identity',
        'create_membership',
      ]) {
        const stepStarted = await repository.markStepInProgress({
          operationId: completionOperationId,
          stepName,
          leaseOwner: completionLease.leaseOwner,
          leaseToken: completionLease.leaseToken,
          now: baseTime,
        });

        assert.ok(stepStarted);

        const stepCompleted = await repository.markStepCompleted({
          operationId: completionOperationId,
          stepName,
          leaseOwner: completionLease.leaseOwner,
          leaseToken: completionLease.leaseToken,
          now: new Date(baseTime.getTime() + 1000),
        });

        assert.ok(stepCompleted);
      }

      const completedOperation = await repository.markCompleted({
        operationId: completionOperationId,
        leaseOwner: completionLease.leaseOwner,
        leaseToken: completionLease.leaseToken,
        now: new Date(baseTime.getTime() + 2000),
      });

      assert.ok(completedOperation);
      assert.equal(completedOperation.status, 'completed');
      assert.equal(completedOperation.leaseOwner, undefined);
      assert.equal(completedOperation.leaseToken, undefined);
      assert.equal(completedOperation.leaseExpiresAt, undefined);

      // Create a pending operation with no lease.
      const pendingRecovery = await repository.createOrGet({
        idempotencyKey: 'integration-recovery-pending',
        requestFingerprint: 'd'.repeat(64),
        type: 'new_tenant',
        steps: [
          { name: 'create_identity' },
        ],
      });

      // Create an operation with an active lease.
      const activeRecovery = await repository.createOrGet({
        idempotencyKey: 'integration-recovery-active',
        requestFingerprint: 'e'.repeat(64),
        type: 'new_tenant',
        steps: [
          { name: 'create_tenant' },
        ],
      });

      const activeRecoveryLease = await repository.acquireLease({
        operationId: activeRecovery.operation.operationId,
        leaseOwner: 'worker-active',
        now: baseTime,
        leaseDurationMs: 30000,
      });

      assert.ok(activeRecoveryLease);

      // Create a failed operation and release its lease.
      const failedRecovery = await repository.createOrGet({
        idempotencyKey: 'integration-recovery-failed',
        requestFingerprint: 'f'.repeat(64),
        type: 'existing_tenant',
        steps: [
          { name: 'create_membership' },
        ],
      });

      const failedRecoveryLease = await repository.acquireLease({
        operationId: failedRecovery.operation.operationId,
        leaseOwner: 'worker-failed',
        now: baseTime,
        leaseDurationMs: 30000,
      });

      assert.ok(failedRecoveryLease);

      const failedStepStarted = await repository.markStepInProgress({
        operationId: failedRecovery.operation.operationId,
        stepName: 'create_membership',
        leaseOwner: failedRecoveryLease.leaseOwner,
        leaseToken: failedRecoveryLease.leaseToken,
        now: baseTime,
      });

      assert.ok(failedStepStarted);

      const failedStep = await repository.markStepFailed({
        operationId: failedRecovery.operation.operationId,
        stepName: 'create_membership',
        leaseOwner: failedRecoveryLease.leaseOwner,
        leaseToken: failedRecoveryLease.leaseToken,
        now: new Date(baseTime.getTime() + 1000),
        error: {
          name: 'ProvisioningError',
          message: 'Integration test failure',
        },
      });

      assert.ok(failedStep);
      assert.equal(failedStep.status, 'failed');

      const failedLeaseReleased = await repository.releaseLease({
        operationId: failedRecovery.operation.operationId,
        leaseOwner: failedRecoveryLease.leaseOwner,
        leaseToken: failedRecoveryLease.leaseToken,
        now: new Date(baseTime.getTime() + 1000),
      });

      assert.ok(failedLeaseReleased);
      assert.equal(failedLeaseReleased.leaseToken, undefined);

      // Create an operation with an expired lease that is available for recovery.
      const expiredRecovery = await repository.createOrGet({
        idempotencyKey: 'integration-recovery-expired',
        requestFingerprint: '1'.repeat(64),
        type: 'new_tenant',
        steps: [
          { name: 'create_tenant' },
        ],
      });

      const expiredRecoveryLease = await repository.acquireLease({
        operationId: expiredRecovery.operation.operationId,
        leaseOwner: 'worker-expired',
        now: baseTime,
        leaseDurationMs: 10000,
      });

      assert.ok(expiredRecoveryLease);

      // Find recoverable operations at the exact expiry time.
      const recoveryNow = new Date(baseTime.getTime() + 10000);

      const recoverableOperations = await repository.findRecoverable({
        now: recoveryNow,
        limit: 50,
      });

      const recoverableIds = new Set(
        recoverableOperations.map((operation) => operation.operationId)
      );

      assert.ok(
        recoverableIds.has(pendingRecovery.operation.operationId),
        'Pending operations without leases should be recoverable'
      );

      assert.ok(
        recoverableIds.has(failedRecovery.operation.operationId),
        'Failed operations without leases should be recoverable'
      );

      assert.ok(
        recoverableIds.has(expiredRecovery.operation.operationId),
        'Operations with expired leases should be recoverable'
      );

      assert.equal(
        recoverableIds.has(activeRecovery.operation.operationId),
        false,
        'Operations with active leases must not be recoverable'
      );

      assert.equal(
        recoverableIds.has(completionOperationId),
        false,
        'Completed operations must not be recoverable'
      );

      // Verify the recovery query respects its result limit.
      const limitedRecoveryResults = await repository.findRecoverable({
        now: recoveryNow,
        limit: 2,
      });

      assert.ok(limitedRecoveryResults.length <= 2);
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
