
'use strict';

const { randomUUID } = require('node:crypto');

const {
  initializeProvisioningIndexes,
} = require('../database/provisioning-indexes');

const PROVISIONING_OPERATION_TYPES = [
  'new_tenant',
  'existing_tenant',
];

const PROVISIONING_OPERATION_STATUSES = [
  'pending',
  'in_progress',
  'failed',
  'completed',
  'terminal_failed',
];

const PROVISIONING_STEP_STATUSES = [
  'pending',
  'in_progress',
  'failed',
  'completed',
];

const LEASEABLE_OPERATION_STATUSES = [
  'pending',
  'in_progress',
  'failed',
];

const DEFAULT_RECOVERY_LIMIT = 50;
const PROVISIONING_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

function calculateRetentionUntil(now) {
  const retentionUntil = new Date(
    now.getTime() + PROVISIONING_RETENTION_MS
  );

  if (!Number.isFinite(retentionUntil.getTime())) {
    throw new RangeError('Invalid provisioning retention deadline');
  }

  return retentionUntil;
}

function createProvisioningOperationRepository({
  ProvisioningOperation,
  provisioningIdempotencyRepository,
  generateLeaseToken = randomUUID,
} = {}) {
  if (
    !ProvisioningOperation ||
    typeof ProvisioningOperation.findOne !== 'function' ||
    typeof ProvisioningOperation.findOneAndUpdate !== 'function' ||
    typeof ProvisioningOperation.create !== 'function' ||
    typeof ProvisioningOperation.find !== 'function'
  ) {
    throw new TypeError(
      'A valid ProvisioningOperation model is required'
    );
  }

  if (typeof generateLeaseToken !== 'function') {
    throw new TypeError('A valid lease token generator is required');
  }

  if (
    provisioningIdempotencyRepository !== undefined &&
    (
      !provisioningIdempotencyRepository ||
      typeof provisioningIdempotencyRepository.reserve !== 'function' ||
      typeof provisioningIdempotencyRepository.initialize !== 'function' ||
      typeof provisioningIdempotencyRepository.findByIdempotencyKey !== 'function' ||
      typeof provisioningIdempotencyRepository.markActive !== 'function' ||
      typeof provisioningIdempotencyRepository.markTerminal !== 'function'
    )
  ) {
    throw new TypeError(
      'A valid provisioning idempotency repository is required'
    );
  }

  function validateOperationId(operationId) {
    if (
      typeof operationId !== 'string' ||
      !/^\S{1,256}$/u.test(operationId)
    ) {
      throw new TypeError('A valid provisioning operation ID is required');
    }

    return operationId;
  }

  function validateIdempotencyKey(idempotencyKey) {
    if (
      typeof idempotencyKey !== 'string' ||
      !/^\S{1,256}$/u.test(idempotencyKey)
    ) {
      throw new TypeError('A valid idempotency key is required');
    }

    return idempotencyKey;
  }

  function validateFingerprint(requestFingerprint) {
    if (
      typeof requestFingerprint !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(requestFingerprint)
    ) {
      throw new TypeError('A valid request fingerprint is required');
    }

    return requestFingerprint;
  }

  function validateOperationType(type) {
    if (!PROVISIONING_OPERATION_TYPES.includes(type)) {
      throw new TypeError('A valid provisioning operation type is required');
    }

    return type;
  }

  function validateStepName(stepName) {
    if (
      typeof stepName !== 'string' ||
      !stepName.trim() ||
      stepName.trim().length > 100 ||
      /[\x00-\x1f\x7f]/u.test(stepName)
    ) {
      throw new TypeError('A valid provisioning step name is required');
    }

    return stepName.trim();
  }

  function validateWorkerId(workerId) {
    if (
      typeof workerId !== 'string' ||
      !/^\S{1,200}$/u.test(workerId)
    ) {
      throw new TypeError('A valid lease owner is required');
    }

    return workerId;
  }

  function validateLeaseToken(leaseToken) {
    if (
      typeof leaseToken !== 'string' ||
      !/^\S{1,256}$/u.test(leaseToken)
    ) {
      throw new TypeError('A valid lease token is required');
    }

    return leaseToken;
  }

  function validateLeaseDuration(leaseDurationMs) {
    if (
      !Number.isSafeInteger(leaseDurationMs) ||
      leaseDurationMs <= 0
    ) {
      throw new TypeError('A positive lease duration is required');
    }

    return leaseDurationMs;
  }

  function validateRecoveryLimit(limit) {
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new TypeError('A positive recovery limit is required');
    }

    return limit;
  }

  function validateNow(now) {
    return now === undefined
      ? new Date()
      : validateDate(now, 'current date');
  }

  function validateSteps(steps) {
    if (!Array.isArray(steps) || steps.length === 0) {
      throw new TypeError('At least one provisioning step is required');
    }

    const names = new Set();

    return steps.map((step) => {
      if (!step || typeof step !== 'object' || Array.isArray(step)) {
        throw new TypeError('Each provisioning step must be an object');
      }

      const name = validateStepName(step.name);

      if (names.has(name)) {
        throw new TypeError('Provisioning step names must be unique');
      }

      names.add(name);

      return { name };
    });
  }

  function validateOptionalId(id, fieldName) {
    if (id === undefined || id === null) {
      return undefined;
    }

    const normalized = String(id);

    if (!/^\S{1,256}$/u.test(normalized)) {
      throw new TypeError(`A valid ${fieldName} is required`);
    }

    return normalized;
  }

  function validateDate(value, fieldName) {
    const date = value instanceof Date
      ? new Date(value.getTime())
      : new Date(value);

    if (Number.isNaN(date.getTime())) {
      throw new TypeError(`A valid ${fieldName} is required`);
    }

    return date;
  }

  function normalizeError(error) {
    if (!error || typeof error !== 'object') {
      throw new TypeError('A valid provisioning error is required');
    }

    const code =
      typeof error.code === 'string' && error.code.trim()
        ? error.code.trim().slice(0, 100)
        : undefined;

    const message =
      typeof error.message === 'string' && error.message.trim()
        ? error.message.trim().slice(0, 1000)
        : undefined;

    if (!code && !message) {
      throw new TypeError(
        'A provisioning error requires a code or message'
      );
    }

    return {
      ...(code ? { code } : {}),
      ...(message ? { message } : {}),
      occurredAt: error.occurredAt
        ? validateDate(error.occurredAt, 'error occurrence date')
        : new Date(),
    };
  }

  function toErrorRecord(error) {
    if (!error) {
      return undefined;
    }

    return {
      ...(error.code ? { code: String(error.code) } : {}),
      ...(error.message ? { message: String(error.message) } : {}),
      ...(error.occurredAt
        ? { occurredAt: new Date(error.occurredAt) }
        : {}),
    };
  }

  function toProvisioningOperationRecord(
    operation,
    { includeLeaseToken = false } = {}
  ) {
    if (!operation) {
      return null;
    }

    const source =
      typeof operation.toObject === 'function'
        ? operation.toObject()
        : operation;

    try {
      if (
        typeof source.operationId !== 'string' ||
        !source.operationId.trim() ||
        typeof source.idempotencyKey !== 'string' ||
        !source.idempotencyKey.trim() ||
        typeof source.requestFingerprint !== 'string' ||
        !/^[a-f0-9]{64}$/u.test(source.requestFingerprint) ||
        !PROVISIONING_OPERATION_TYPES.includes(source.type) ||
        !PROVISIONING_OPERATION_STATUSES.includes(source.status) ||
        !Array.isArray(source.steps)
      ) {
        throw new TypeError('Invalid operation fields');
      }

      const steps = source.steps.map((step) => {
        if (
          !step ||
          typeof step.name !== 'string' ||
          !step.name.trim() ||
          !PROVISIONING_STEP_STATUSES.includes(step.status) ||
          !Number.isInteger(step.attempts) ||
          step.attempts < 0
        ) {
          throw new TypeError('Invalid provisioning step');
        }

        return {
          name: step.name,
          status: step.status,
          attempts: step.attempts,
          ...(step.startedAt
            ? { startedAt: new Date(step.startedAt) }
            : {}),
          ...(step.completedAt
            ? { completedAt: new Date(step.completedAt) }
            : {}),
          ...(step.lastError
            ? { lastError: toErrorRecord(step.lastError) }
            : {}),
        };
      });

      return {
        operationId: source.operationId,
        idempotencyKey: source.idempotencyKey,
        requestFingerprint: source.requestFingerprint,
        type: source.type,
        status: source.status,
        ...(source.completedAt
          ? { completedAt: new Date(source.completedAt) }
          : {}),
        ...(source.failedAt
          ? { failedAt: new Date(source.failedAt) }
          : {}),
        ...(source.retentionUntil
          ? { retentionUntil: new Date(source.retentionUntil) }
          : {}),
        ...(source.currentStep
          ? { currentStep: source.currentStep }
          : {}),
        steps,
        ...(source.identityId
          ? { identityId: String(source.identityId) }
          : {}),
        ...(source.tenantId
          ? { tenantId: String(source.tenantId) }
          : {}),
        ...(source.failure
          ? { failure: toErrorRecord(source.failure) }
          : {}),
        ...(source.leaseOwner
          ? { leaseOwner: source.leaseOwner }
          : {}),
        ...(includeLeaseToken && source.leaseToken
          ? { leaseToken: source.leaseToken }
          : {}),
        ...(source.leaseExpiresAt
          ? { leaseExpiresAt: new Date(source.leaseExpiresAt) }
          : {}),
        ...(source.createdAt
          ? { createdAt: new Date(source.createdAt) }
          : {}),
        ...(source.updatedAt
          ? { updatedAt: new Date(source.updatedAt) }
          : {}),
      };
    } catch (error) {
      const malformedError = new Error(
        'Malformed provisioning operation record'
      );

      malformedError.code = 'INVALID_PROVISIONING_OPERATION_RECORD';
      malformedError.cause = error;

      throw malformedError;
    }
  }

  async function findRawByIdempotencyKey(idempotencyKey) {
    return ProvisioningOperation.findOne({ idempotencyKey }).lean();
  }

  async function createOrGet(input = {}) {
    return createOrGetReserved(input);
  }

  let operationIndexInitializationPromise = null;

  async function initializeOperationIndexes() {
    if (!operationIndexInitializationPromise) {
      operationIndexInitializationPromise =
        Promise.resolve().then(async () => {
          if (
            typeof ProvisioningOperation.createIndexes !==
            'function'
          ) {
            throw new TypeError(
              'ProvisioningOperation index initialization is unavailable'
            );
          }

          await initializeProvisioningIndexes(ProvisioningOperation);
        });
    }

    return operationIndexInitializationPromise;
  }

  async function ensureReservationActivated(reservation) {
    if (
      reservation.state === 'active' ||
      reservation.state === 'terminal'
    ) {
      return;
    }

    if (reservation.state === 'reserved') {
      const activated =
        await provisioningIdempotencyRepository.markActive({
          idempotencyKey: reservation.idempotencyKey,
          operationId: reservation.operationId,
        });

      if (activated) {
        return;
      }

      const current =
        await provisioningIdempotencyRepository.findByIdempotencyKey({
          idempotencyKey: reservation.idempotencyKey,
        });

      if (
        current &&
        current.operationId === reservation.operationId &&
        current.requestFingerprint === reservation.requestFingerprint &&
        current.type === reservation.type &&
        (
          current.state === 'active' ||
          current.state === 'terminal'
        )
      ) {
        return;
      }
    }

    const error = new Error(
      'Provisioning reservation could not be activated'
    );

    error.code = 'PROVISIONING_RESERVATION_STATE_ERROR';

    throw error;
  }

  async function createOrGetReserved({
    idempotencyKey,
    requestFingerprint,
    type,
    steps,
    identityId,
    tenantId,
  } = {}) {
    if (!provisioningIdempotencyRepository) {
      throw new TypeError(
        'Persistent provisioning idempotency is not configured'
      );
    }

    const validatedKey =
      validateIdempotencyKey(idempotencyKey);

    const validatedFingerprint =
      validateFingerprint(requestFingerprint);

    const validatedType =
      validateOperationType(type);

    const validatedSteps = validateSteps(steps);

    const validatedIdentityId =
      validateOptionalId(identityId, 'identity ID');

    const validatedTenantId =
      validateOptionalId(tenantId, 'tenant ID');

    await initializeOperationIndexes();
    await provisioningIdempotencyRepository.initialize();

    const legacyOperation =
      await findRawByIdempotencyKey(validatedKey);

    const existingReservation =
      await provisioningIdempotencyRepository.findByIdempotencyKey({
        idempotencyKey: validatedKey,
      });

    if (legacyOperation && !existingReservation) {
      const error = new Error(
        'Existing provisioning operation requires reservation migration'
      );

      error.code = 'PROVISIONING_MIGRATION_REQUIRED';

      throw error;
    }

    const { reservation, created } =
      await provisioningIdempotencyRepository.reserve({
        idempotencyKey: validatedKey,
        requestFingerprint: validatedFingerprint,
        type: validatedType,
      });

    if (!created) {
      const existing =
        await findRawByIdempotencyKey(validatedKey);

      if (!existing) {
        const error = new Error(
          reservation.state === 'terminal'
            ? 'The original provisioning operation is no longer retained'
            : 'The original provisioning operation is unavailable'
        );

        error.code =
          reservation.state === 'terminal'
            ? 'PROVISIONING_OPERATION_EXPIRED'
            : 'PROVISIONING_OPERATION_UNAVAILABLE';

        throw error;
      }

      if (
        existing.operationId !== reservation.operationId
      ) {
        const error = new Error(
          'Provisioning reservation does not match its operation'
        );

        error.code = 'PROVISIONING_RESERVATION_MISMATCH';

        throw error;
      }

      const result = getExistingOrReject(
        existing,
        validatedFingerprint,
        validatedType
      );

      if (
        existing.status === 'completed' ||
        existing.status === 'terminal_failed'
      ) {
        // Historical terminal operations may lack reliable
        // retention metadata. Their permanent reservation
        // still prevents duplicate provisioning.
        if (
          reservation.state === 'terminal' &&
          existing.retentionReady !== true
        ) {
          const migrated =
            await migrateLegacyOperation({
              operationId: existing.operationId,
            });

          if (
            migrated &&
            migrated.requiresRetentionReview
          ) {
            const historical =
              await findRawByIdempotencyKey(
                validatedKey
              );

            if (
              historical &&
              historical.operationId ===
                reservation.operationId &&
              historical.status === existing.status &&
              historical.retentionReady !== true
            ) {
              return getExistingOrReject(
                historical,
                validatedFingerprint,
                validatedType
              );
            }
          }
        }

        const synchronized =
          await synchronizeTerminalReservation({
            operationId: existing.operationId,
          });

        if (!synchronized) {
          const error = new Error(
            'Terminal provisioning operation is unavailable'
          );

          error.code = 'PROVISIONING_OPERATION_UNAVAILABLE';

          throw error;
        }

        return {
          operation: synchronized,
          created: false,
        };
      }

      if (reservation.state === 'terminal') {
        const error = new Error(
          'Terminal reservation has a nonterminal operation snapshot'
        );

        error.code = 'PROVISIONING_RESERVATION_STATE_ERROR';

        throw error;
      }

      await ensureReservationActivated(reservation);

      return result;
    }

    const operation = await ProvisioningOperation.create({
      operationId: reservation.operationId,
      idempotencyKey: validatedKey,
      requestFingerprint: validatedFingerprint,
      type: validatedType,
      status: 'pending',
      steps: validatedSteps,
      ...(validatedIdentityId
        ? { identityId: validatedIdentityId }
        : {}),
      ...(validatedTenantId
        ? { tenantId: validatedTenantId }
        : {}),
    });

    await ensureReservationActivated(reservation);

    return {
      operation: toProvisioningOperationRecord(operation),
      created: true,
    };
  }

  function getExistingOrReject(
    existing,
    requestFingerprint,
    type
  ) {
    const record = toProvisioningOperationRecord(existing);

    if (
      record.requestFingerprint !== requestFingerprint ||
      record.type !== type
    ) {
      const conflictError = new Error(
        'Idempotency key was already used for a different registration request'
      );

      conflictError.code = 'IDEMPOTENCY_CONFLICT';

      throw conflictError;
    }

    return {
      operation: record,
      created: false,
    };
  }

  async function findByOperationId({ operationId } = {}) {
    const validatedId = validateOperationId(operationId);

    const operation = await ProvisioningOperation.findOne({
      operationId: validatedId,
    }).lean();

    return toProvisioningOperationRecord(operation);
  }

  async function findByIdempotencyKey({ idempotencyKey } = {}) {
    const validatedKey = validateIdempotencyKey(idempotencyKey);

    const operation = await findRawByIdempotencyKey(validatedKey);

    return toProvisioningOperationRecord(operation);
  }

  async function findRecoverable({
    now,
    limit = DEFAULT_RECOVERY_LIMIT,
  } = {}) {
    const validatedNow = validateNow(now);
    const validatedLimit = validateRecoveryLimit(limit);

    const operations = await ProvisioningOperation.find({
      status: { $in: LEASEABLE_OPERATION_STATUSES },
      $or: [
        { leaseExpiresAt: { $exists: false } },
        { leaseExpiresAt: null },
        { leaseExpiresAt: { $lte: validatedNow } },
      ],
    })
      .sort({ updatedAt: 1 })
      .limit(validatedLimit)
      .lean();

    return operations.map((operation) =>
      toProvisioningOperationRecord(operation)
    );
  }

  async function acquireLease({
    operationId,
    leaseOwner,
    now,
    leaseDurationMs = 30000,
  } = {}) {
    const validatedId = validateOperationId(operationId);
    const validatedOwner = validateWorkerId(leaseOwner);
    const validatedNow = validateNow(now);
    const validatedDuration = validateLeaseDuration(leaseDurationMs);
    const leaseToken = validateLeaseToken(generateLeaseToken());

    const leaseExpiresAt = new Date(
      validatedNow.getTime() + validatedDuration
    );

    const operation = await ProvisioningOperation.findOneAndUpdate(
      {
        operationId: validatedId,
        status: { $in: LEASEABLE_OPERATION_STATUSES },
        $or: [
          { leaseExpiresAt: { $exists: false } },
          { leaseExpiresAt: null },
          { leaseExpiresAt: { $lte: validatedNow } },
        ],
      },
      {
        $set: {
          status: 'in_progress',
          leaseOwner: validatedOwner,
          leaseToken,
          leaseExpiresAt,
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

    return toProvisioningOperationRecord(operation, {
      includeLeaseToken: true,
    });
  }

  async function renewLease({
    operationId,
    leaseOwner,
    leaseToken,
    now,
    leaseDurationMs = 30000,
  } = {}) {
    const validatedId = validateOperationId(operationId);
    const validatedOwner = validateWorkerId(leaseOwner);
    const validatedToken = validateLeaseToken(leaseToken);
    const validatedNow = validateNow(now);
    const validatedDuration = validateLeaseDuration(leaseDurationMs);

    const leaseExpiresAt = new Date(
      validatedNow.getTime() + validatedDuration
    );

    const operation = await ProvisioningOperation.findOneAndUpdate(
      {
        operationId: validatedId,
        status: { $in: LEASEABLE_OPERATION_STATUSES },
        leaseOwner: validatedOwner,
        leaseToken: validatedToken,
        leaseExpiresAt: { $gt: validatedNow },
      },
      {
        $set: {
          leaseExpiresAt,
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

    return toProvisioningOperationRecord(operation, {
      includeLeaseToken: true,
    });
  }

  async function releaseLease({
    operationId,
    leaseOwner,
    leaseToken,
    now,
  } = {}) {
    const validatedId = validateOperationId(operationId);
    const validatedOwner = validateWorkerId(leaseOwner);
    const validatedToken = validateLeaseToken(leaseToken);
    const validatedNow = validateNow(now);

    const operation = await ProvisioningOperation.findOneAndUpdate(
      {
        operationId: validatedId,
        status: { $in: LEASEABLE_OPERATION_STATUSES },
        leaseOwner: validatedOwner,
        leaseToken: validatedToken,
        leaseExpiresAt: { $gt: validatedNow },
      },
      {
        $unset: {
          leaseOwner: '',
          leaseToken: '',
          leaseExpiresAt: '',
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

    return toProvisioningOperationRecord(operation);
  }

  async function updateStep({
    operationId,
    stepName,
    status,
    leaseOwner,
    leaseToken,
    now,
    error,
  } = {}) {
    const validatedId = validateOperationId(operationId);
    const validatedStepName = validateStepName(stepName);
    const validatedOwner = validateWorkerId(leaseOwner);
    const validatedToken = validateLeaseToken(leaseToken);
    const validatedNow = validateNow(now);

    if (!PROVISIONING_STEP_STATUSES.includes(status)) {
      throw new TypeError('A valid provisioning step status is required');
    }

    if (status === 'pending') {
      throw new TypeError(
        'A provisioning step cannot be reset to pending'
      );
    }

    const filter = {
      operationId: validatedId,
      status: { $ne: 'completed' },
      leaseOwner: validatedOwner,
      leaseToken: validatedToken,
      leaseExpiresAt: { $gt: validatedNow },
      steps: {
        $elemMatch: {
          name: validatedStepName,
          ...(status === 'in_progress'
            ? { status: { $in: ['pending', 'failed', 'in_progress'] } }
            : { status: 'in_progress' }),
        },
      },
    };

    const update = {
      $set: {},
      $unset: {},
    };

    if (status === 'in_progress') {
      update.$set['steps.$.status'] = 'in_progress';
      update.$set['steps.$.startedAt'] = validatedNow;
      update.$set.status = 'in_progress';
      update.$set.currentStep = validatedStepName;
      update.$inc = {
        'steps.$.attempts': 1,
      };
      update.$unset.failure = '';
      update.$unset['steps.$.lastError'] = '';
    } else if (status === 'completed') {
      update.$set['steps.$.status'] = 'completed';
      update.$set['steps.$.completedAt'] = validatedNow;
      update.$unset['steps.$.lastError'] = '';
      update.$unset.currentStep = '';
    } else if (status === 'failed') {
      const validatedError = normalizeError(error);

      update.$set['steps.$.status'] = 'failed';
      update.$set['steps.$.lastError'] = validatedError;
      update.$set.status = 'failed';
      update.$set.failure = validatedError;
      update.$unset.currentStep = '';
    }

    const operation = await ProvisioningOperation.findOneAndUpdate(
      filter,
      update,
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

    return toProvisioningOperationRecord(operation, {
      includeLeaseToken: true,
    });
  }

  async function markStepInProgress({
    operationId,
    stepName,
    leaseOwner,
    leaseToken,
    now,
  } = {}) {
    return updateStep({
      operationId,
      stepName,
      status: 'in_progress',
      leaseOwner,
      leaseToken,
      now,
    });
  }

  async function markStepCompleted({
    operationId,
    stepName,
    leaseOwner,
    leaseToken,
    now,
  } = {}) {
    return updateStep({
      operationId,
      stepName,
      status: 'completed',
      leaseOwner,
      leaseToken,
      now,
    });
  }

  async function markStepFailed({
    operationId,
    stepName,
    leaseOwner,
    leaseToken,
    now,
    error,
  } = {}) {
    return updateStep({
      operationId,
      stepName,
      status: 'failed',
      leaseOwner,
      leaseToken,
      now,
      error,
    });
  }

  async function saveResourceIds({
    operationId,
    identityId,
    tenantId,
    leaseOwner,
    leaseToken,
    now,
  } = {}) {
    const validatedId = validateOperationId(operationId);
    const validatedOwner = validateWorkerId(leaseOwner);
    const validatedToken = validateLeaseToken(leaseToken);
    const validatedNow = validateNow(now);

    const validatedIdentityId = validateOptionalId(
      identityId,
      'identity ID'
    );
    const validatedTenantId = validateOptionalId(
      tenantId,
      'tenant ID'
    );

    if (!validatedIdentityId && !validatedTenantId) {
      throw new TypeError(
        'At least one resource ID must be provided'
      );
    }

    const filter = {
      operationId: validatedId,
      status: { $in: LEASEABLE_OPERATION_STATUSES },
      leaseOwner: validatedOwner,
      leaseToken: validatedToken,
      leaseExpiresAt: { $gt: validatedNow },
      $and: [],
    };

    const update = {
      $set: {},
    };

    if (validatedIdentityId) {
      filter.$and.push({
        $or: [
          { identityId: { $exists: false } },
          { identityId: null },
          { identityId: validatedIdentityId },
        ],
      });

      update.$set.identityId = validatedIdentityId;
    }

    if (validatedTenantId) {
      filter.$and.push({
        $or: [
          { tenantId: { $exists: false } },
          { tenantId: null },
          { tenantId: validatedTenantId },
        ],
      });

      update.$set.tenantId = validatedTenantId;
    }

    const operation = await ProvisioningOperation.findOneAndUpdate(
      filter,
      update,
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

    return toProvisioningOperationRecord(operation, {
      includeLeaseToken: true,
    });
  }

  async function synchronizeTerminalReservation({
    operationId,
  } = {}) {
    const validatedId = validateOperationId(operationId);

    if (!provisioningIdempotencyRepository) {
      throw new TypeError(
        'Persistent provisioning idempotency is not configured'
      );
    }

    await provisioningIdempotencyRepository.initialize();

    const operation = await ProvisioningOperation.findOne({
      operationId: validatedId,
    }).lean();

    if (!operation) {
      return null;
    }

    if (
      operation.status !== 'completed' &&
      operation.status !== 'terminal_failed'
    ) {
      return null;
    }

    const terminalAt =
      operation.status === 'completed'
        ? operation.completedAt
        : operation.failedAt;

    if (
      (operation.status === 'completed' &&
        operation.failedAt != null) ||
      (operation.status === 'terminal_failed' &&
        operation.completedAt != null) ||
      !(terminalAt instanceof Date) ||
      !Number.isFinite(terminalAt.getTime()) ||
      !(operation.retentionUntil instanceof Date) ||
      !Number.isFinite(operation.retentionUntil.getTime()) ||
      operation.retentionUntil.getTime() !==
        calculateRetentionUntil(terminalAt).getTime()
    ) {
      const error = new Error(
        'Provisioning operation has invalid retention metadata'
      );

      error.code = 'PROVISIONING_RETENTION_STATE_ERROR';

      throw error;
    }

    function assertMatchingReservation(reservation) {
      if (
        !reservation ||
        reservation.idempotencyKey !== operation.idempotencyKey ||
        reservation.operationId !== operation.operationId ||
        reservation.requestFingerprint !== operation.requestFingerprint ||
        reservation.type !== operation.type
      ) {
        const error = new Error(
          'Provisioning reservation does not match its operation'
        );

        error.code = 'PROVISIONING_RESERVATION_MISMATCH';

        throw error;
      }

      return reservation;
    }

    const reservation = assertMatchingReservation(
      await provisioningIdempotencyRepository.findByIdempotencyKey({
        idempotencyKey: operation.idempotencyKey,
      })
    );

    await ensureReservationActivated(reservation);

    let current = assertMatchingReservation(
      await provisioningIdempotencyRepository.findByIdempotencyKey({
        idempotencyKey: operation.idempotencyKey,
      })
    );

    if (current.state === 'active') {
      await provisioningIdempotencyRepository.markTerminal({
        idempotencyKey: operation.idempotencyKey,
        operationId: operation.operationId,
      });

      current = assertMatchingReservation(
        await provisioningIdempotencyRepository.findByIdempotencyKey({
          idempotencyKey: operation.idempotencyKey,
        })
      );
    }

    if (current.state !== 'terminal') {
      const error = new Error(
        'Provisioning reservation could not be finalized'
      );

      error.code = 'PROVISIONING_RESERVATION_STATE_ERROR';

      throw error;
    }

    if (operation.retentionReady === true) {
      return toProvisioningOperationRecord(operation);
    }

    const synchronized =
      await ProvisioningOperation.findOneAndUpdate(
        {
          operationId: validatedId,
          idempotencyKey: operation.idempotencyKey,
          requestFingerprint: operation.requestFingerprint,
          type: operation.type,
          status: operation.status,
          retentionUntil: operation.retentionUntil,
          ...(operation.status === 'completed'
            ? { completedAt: terminalAt }
            : { failedAt: terminalAt }),
          retentionReady: { $ne: true },
        },
        {
          $set: {
            retentionReady: true,
          },
        },
        {
          returnDocument: 'after',
          runValidators: true,
        }
      ).lean();

    if (synchronized) {
      return toProvisioningOperationRecord(synchronized);
    }

    const latest = await ProvisioningOperation.findOne({
      operationId: validatedId,
      idempotencyKey: operation.idempotencyKey,
      requestFingerprint: operation.requestFingerprint,
      type: operation.type,
      status: operation.status,
      retentionUntil: operation.retentionUntil,
      ...(operation.status === 'completed'
        ? { completedAt: terminalAt }
        : { failedAt: terminalAt }),
      retentionReady: true,
    }).lean();

    return toProvisioningOperationRecord(latest);
  }

  async function migrateLegacyOperation({
    operationId,
  } = {}) {
    const validatedId =
      validateOperationId(operationId);

    if (
      !provisioningIdempotencyRepository ||
      typeof provisioningIdempotencyRepository
        .adoptExistingOperation !== 'function'
    ) {
      throw new TypeError(
        'Persistent provisioning migration is not configured'
      );
    }

    await provisioningIdempotencyRepository.initialize();

    const operation =
      await ProvisioningOperation.findOne({
        operationId: validatedId,
      }).lean();

    if (!operation) {
      return null;
    }

    const terminal =
      operation.status === 'completed' ||
      operation.status === 'terminal_failed';

    if (
      !terminal &&
      !LEASEABLE_OPERATION_STATUSES.includes(
        operation.status
      )
    ) {
      const error = new Error(
        'Unsupported provisioning migration state'
      );

      error.code =
        'PROVISIONING_MIGRATION_STATE_ERROR';

      throw error;
    }

    const {
      reservation,
      created,
    } =
      await provisioningIdempotencyRepository
        .adoptExistingOperation({
          operationId: operation.operationId,
          idempotencyKey: operation.idempotencyKey,
          requestFingerprint:
            operation.requestFingerprint,
          type: operation.type,
        });

    if (!terminal) {
      if (
        reservation.state === 'terminal' ||
        operation.retentionReady === true
      ) {
        const error = new Error(
          'Nonterminal operation has inconsistent retention state'
        );

        error.code =
          'PROVISIONING_MIGRATION_STATE_ERROR';

        throw error;
      }

      await ensureReservationActivated(
        reservation
      );

      return {
        operationId: validatedId,
        reservationCreated: created,
        status: operation.status,
        retentionReady: false,
        requiresRetentionReview: false,
      };
    }

    const terminalAt =
      operation.status === 'completed'
        ? operation.completedAt
        : operation.failedAt;

    const oppositeTerminalAt =
      operation.status === 'completed'
        ? operation.failedAt
        : operation.completedAt;

    let validRetention = false;

    if (
      terminalAt instanceof Date &&
      Number.isFinite(terminalAt.getTime()) &&
      oppositeTerminalAt == null &&
      operation.retentionUntil instanceof Date &&
      Number.isFinite(
        operation.retentionUntil.getTime()
      )
    ) {
      try {
        validRetention =
          operation.retentionUntil.getTime() ===
          calculateRetentionUntil(
            terminalAt
          ).getTime();
      } catch (error) {
        if (!(error instanceof RangeError)) {
          throw error;
        }
      }
    }

    if (!validRetention) {
      if (operation.retentionReady === true) {
        const error = new Error(
          'Retention eligibility has invalid historical metadata'
        );

        error.code =
          'PROVISIONING_MIGRATION_STATE_ERROR';

        throw error;
      }

      await ensureReservationActivated(
        reservation
      );

      let current =
        await provisioningIdempotencyRepository
          .findByIdempotencyKey({
            idempotencyKey: operation.idempotencyKey,
          });

      function verifyReservation(record) {
        if (
          !record ||
          record.operationId !== operation.operationId ||
          record.idempotencyKey !== operation.idempotencyKey ||
          record.requestFingerprint !==
            operation.requestFingerprint ||
          record.type !== operation.type
        ) {
          const error = new Error(
            'Migrated reservation does not match its operation'
          );

          error.code =
            'PROVISIONING_RESERVATION_MISMATCH';

          throw error;
        }
      }

      verifyReservation(current);

      if (current.state === 'active') {
        await provisioningIdempotencyRepository
          .markTerminal({
            idempotencyKey: operation.idempotencyKey,
            operationId: operation.operationId,
          });

        current =
          await provisioningIdempotencyRepository
            .findByIdempotencyKey({
              idempotencyKey: operation.idempotencyKey,
            });

        verifyReservation(current);
      }

      if (current.state !== 'terminal') {
        const error = new Error(
          'Migrated terminal reservation could not be finalized'
        );

        error.code =
          'PROVISIONING_RESERVATION_STATE_ERROR';

        throw error;
      }

      return {
        operationId: validatedId,
        reservationCreated: created,
        status: operation.status,
        retentionReady: false,
        requiresRetentionReview: true,
      };
    }

    const synchronized =
      await synchronizeTerminalReservation({
        operationId: validatedId,
      });

    if (!synchronized) {
      const error = new Error(
        'Migrated operation could not be synchronized'
      );

      error.code =
        'PROVISIONING_MIGRATION_STATE_ERROR';

      throw error;
    }

    return {
      operationId: validatedId,
      reservationCreated: created,
      status: operation.status,
      retentionReady: true,
      requiresRetentionReview: false,
    };
  }

  async function migrateLegacyOperations({
    limit = 100,
    afterOperationId,
  } = {}) {
    if (
      !provisioningIdempotencyRepository ||
      typeof provisioningIdempotencyRepository
        .adoptExistingOperation !== 'function'
    ) {
      throw new TypeError(
        'Persistent provisioning migration is not configured'
      );
    }

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 1000
    ) {
      throw new RangeError(
        'Migration limit must be between 1 and 1000'
      );
    }

    const cursor =
      afterOperationId === undefined
        ? undefined
        : validateOperationId(afterOperationId);

    await provisioningIdempotencyRepository.initialize();

    const operations =
      await ProvisioningOperation.find(
        cursor
          ? { operationId: { $gt: cursor } }
          : {}
      )
        .sort({ operationId: 1 })
        .limit(limit)
        .lean();

    const result = {
      scanned: operations.length,
      migrated: 0,
      reservationsCreated: 0,
      retentionEligible: 0,
      requiresRetentionReview: 0,
      skipped: 0,
      failed: 0,
      reviewOperationIds: [],
      failures: [],
      nextCursor: null,
    };

    const safeErrorCodes = new Set([
      'IDEMPOTENCY_CONFLICT',
      'PROVISIONING_RESERVATION_MISMATCH',
      'PROVISIONING_RESERVATION_STATE_ERROR',
      'PROVISIONING_RETENTION_STATE_ERROR',
      'PROVISIONING_MIGRATION_STATE_ERROR',
    ]);

    for (const operation of operations) {
      try {
        const migrated =
          await migrateLegacyOperation({
            operationId: operation.operationId,
          });

        if (!migrated) {
          result.skipped += 1;
          continue;
        }

        result.migrated += 1;

        if (migrated.reservationCreated) {
          result.reservationsCreated += 1;
        }

        if (migrated.retentionReady) {
          result.retentionEligible += 1;
        }

        if (migrated.requiresRetentionReview) {
          result.requiresRetentionReview += 1;

          result.reviewOperationIds.push(
            migrated.operationId
          );
        }
      } catch (error) {
        result.failed += 1;

        result.failures.push({
          operationId: operation.operationId,
          code: safeErrorCodes.has(error?.code)
            ? error.code
            : 'PROVISIONING_MIGRATION_FAILED',
        });
      }
    }

    if (operations.length === limit) {
      result.nextCursor =
        operations[operations.length - 1].operationId;
    }

    return result;
  }

  async function activateRetentionTTL({
    confirmWritersStopped = false,
  } = {}) {
    if (confirmWritersStopped !== true) {
      throw new Error(
        'TTL activation requires offline maintenance confirmation'
      );
    }

    const Reservation =
      ProvisioningOperation.db?.models?.ProvisioningIdempotency;

    if (!provisioningIdempotencyRepository || !Reservation) {
      throw new Error(
        'Persistent provisioning idempotency is required'
      );
    }

    await initializeOperationIndexes();
    await provisioningIdempotencyRepository.initialize();

    const operations = ProvisioningOperation.collection;
    const reservations = Reservation.collection;

    const name = 'provisioning_terminal_retention_ttl';

    const partialFilterExpression = {
      retentionReady: true,
      status: {
        $in: ['completed', 'terminal_failed'],
      },
    };

    const reservationIndexes =
      await reservations.listIndexes().toArray();

    if (
      reservationIndexes.some(
        (index) => index.expireAfterSeconds !== undefined
      )
    ) {
      throw new Error(
        'Permanent reservations must not have TTL indexes'
      );
    }

    for (const field of ['idempotencyKey', 'operationId']) {
      if (
        !reservationIndexes.some(
          (index) =>
            index.unique === true &&
            Object.keys(index.key).length === 1 &&
            index.key[field] === 1 &&
            !index.sparse &&
            !index.partialFilterExpression
        )
      ) {
        throw new Error(
          'Permanent reservation uniqueness is not enforced'
        );
      }
    }

    const indexes =
      await operations.listIndexes().toArray();

    const { isDeepStrictEqual } = require('node:util');

    for (const index of indexes) {
      if (
        index.name === name ||
        index.expireAfterSeconds !== undefined
      ) {
        if (
          index.name !== name ||
          index.expireAfterSeconds !== 0 ||
          !isDeepStrictEqual(index.key, {
            retentionUntil: 1,
          }) ||
          !isDeepStrictEqual(
            index.partialFilterExpression,
            partialFilterExpression
          )
        ) {
          throw new Error(
            'Unexpected provisioning TTL index configuration'
          );
        }
      }
    }

    const cursor = operations.find({
      retentionReady: true,
    });

    try {
      for await (const operation of cursor) {
        const completed = operation.status === 'completed';

        const terminalAt = completed
          ? operation.completedAt
          : operation.failedAt;

        if (
          operation.retentionReady !== true ||
          (
            !completed &&
            operation.status !== 'terminal_failed'
          ) ||
          (completed && operation.failedAt != null) ||
          (!completed && operation.completedAt != null) ||
          !(terminalAt instanceof Date) ||
          !Number.isFinite(terminalAt.getTime()) ||
          !(operation.retentionUntil instanceof Date) ||
          !Number.isFinite(
            operation.retentionUntil.getTime()
          ) ||
          operation.retentionUntil.getTime() !==
            calculateRetentionUntil(terminalAt).getTime()
        ) {
          throw new Error(
            'Invalid provisioning retention metadata'
          );
        }

        const reservation =
          await reservations.findOne({
            idempotencyKey: operation.idempotencyKey,
          });

        if (
          !reservation ||
          reservation.state !== 'terminal' ||
          reservation.idempotencyKey !== operation.idempotencyKey ||
          reservation.operationId !== operation.operationId ||
          reservation.requestFingerprint !== operation.requestFingerprint ||
          reservation.type !== operation.type
        ) {
          throw new Error(
            'Retention candidate lacks a matching terminal reservation'
          );
        }
      }
    } finally {
      await cursor.close();
    }

    return operations.createIndex(
      {
        retentionUntil: 1,
      },
      {
        name,
        expireAfterSeconds: 0,
        partialFilterExpression,
      }
    );
  }

  async function reconcileTerminalReservations({
    limit = 100,
    afterOperationId,
  } = {}) {
    if (!provisioningIdempotencyRepository) {
      throw new TypeError(
        'Persistent provisioning idempotency is not configured'
      );
    }

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 1000
    ) {
      throw new RangeError(
        'Reconciliation limit must be between 1 and 1000'
      );
    }

    const cursor =
      afterOperationId === undefined
        ? undefined
        : validateOperationId(afterOperationId);

    await provisioningIdempotencyRepository.initialize();

    const operations = await ProvisioningOperation.find({
      status: {
        $in: ['completed', 'terminal_failed'],
      },
      retentionReady: {
        $ne: true,
      },
      ...(cursor
        ? { operationId: { $gt: cursor } }
        : {}),
    })
      .sort({ operationId: 1 })
      .limit(limit)
      .lean();

    const result = {
      scanned: operations.length,
      synchronized: 0,
      skipped: 0,
      failed: 0,
      failures: [],
      nextCursor: null,
    };

    const safeErrorCodes = new Set([
      'PROVISIONING_RESERVATION_MISMATCH',
      'PROVISIONING_RESERVATION_STATE_ERROR',
      'PROVISIONING_RETENTION_STATE_ERROR',
    ]);

    for (const operation of operations) {
      try {
        const reservation =
          await provisioningIdempotencyRepository.findByIdempotencyKey({
            idempotencyKey: operation.idempotencyKey,
          });

        // Legacy operations require migration first.
        if (!reservation) {
          result.skipped += 1;
          continue;
        }

        const synchronized =
          await synchronizeTerminalReservation({
            operationId: operation.operationId,
          });

        if (synchronized) {
          result.synchronized += 1;
        } else {
          result.skipped += 1;
        }
      } catch (error) {
        result.failed += 1;

        result.failures.push({
          operationId: operation.operationId,
          code: safeErrorCodes.has(error?.code)
            ? error.code
            : 'PROVISIONING_RECONCILIATION_FAILED',
        });
      }
    }

    if (operations.length === limit) {
      result.nextCursor =
        operations[operations.length - 1].operationId;
    }

    return result;
  }

  async function finalizeTerminalOperation(operation) {
    if (!operation) {
      return null;
    }

    const record =
      toProvisioningOperationRecord(operation);

    if (!provisioningIdempotencyRepository) {
      return record;
    }

    const reservation =
      await provisioningIdempotencyRepository.findByIdempotencyKey({
        idempotencyKey: operation.idempotencyKey,
      });

    // Legacy operations remain protected until migration.
    if (!reservation) {
      return record;
    }

    const synchronized =
      await synchronizeTerminalReservation({
        operationId: operation.operationId,
      });

    if (!synchronized) {
      const error = new Error(
        'Terminal provisioning synchronization is incomplete'
      );

      error.code = 'PROVISIONING_RETENTION_STATE_ERROR';

      throw error;
    }

    return synchronized;
  }

  async function markTerminalFailed({
    operationId,
    leaseOwner,
    leaseToken,
    now,
    error,
  } = {}) {
    const validatedId = validateOperationId(operationId);
    const validatedOwner = validateWorkerId(leaseOwner);
    const validatedToken = validateLeaseToken(leaseToken);
    const validatedNow = validateNow(now);
    const failure = normalizeError(error);
    const retentionUntil = calculateRetentionUntil(validatedNow);

    const operation = await ProvisioningOperation.findOneAndUpdate(
      {
        operationId: validatedId,
        status: 'failed',
        leaseOwner: validatedOwner,
        leaseToken: validatedToken,
        leaseExpiresAt: { $gt: validatedNow },
      },
      {
        $set: {
          status: 'terminal_failed',
          failedAt: validatedNow,
          retentionUntil,
          retentionReady: false,
          failure,
        },
        $unset: {
          currentStep: '',
          completedAt: '',
          leaseOwner: '',
          leaseToken: '',
          leaseExpiresAt: '',
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

    return finalizeTerminalOperation(operation);
  }

  async function markCompleted({
    operationId,
    leaseOwner,
    leaseToken,
    now,
  } = {}) {
    const validatedId = validateOperationId(operationId);
    const validatedOwner = validateWorkerId(leaseOwner);
    const validatedToken = validateLeaseToken(leaseToken);
    const validatedNow = validateNow(now);

    const operation = await ProvisioningOperation.findOneAndUpdate(
      {
        operationId: validatedId,
        status: { $in: LEASEABLE_OPERATION_STATUSES },
        leaseOwner: validatedOwner,
        leaseToken: validatedToken,
        leaseExpiresAt: { $gt: validatedNow },
        'steps.0': { $exists: true },
        steps: {
          $not: {
            $elemMatch: {
              status: { $ne: 'completed' },
            },
          },
        },
      },
      {
        $set: {
          status: 'completed',
          completedAt: validatedNow,
          retentionUntil: calculateRetentionUntil(validatedNow),
          retentionReady: false,
        },
        $unset: {
          currentStep: '',
          failure: '',
          failedAt: '',
          leaseOwner: '',
          leaseToken: '',
          leaseExpiresAt: '',
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

    return finalizeTerminalOperation(operation);
  }

  return {
    createOrGet,
    createOrGetReserved,
    initializeOperationIndexes,
    findByOperationId,
    findByIdempotencyKey,
    findRecoverable,
    acquireLease,
    renewLease,
    releaseLease,
    markStepInProgress,
    markStepCompleted,
    markStepFailed,
    saveResourceIds,
    markCompleted,
    markTerminalFailed,
    synchronizeTerminalReservation,
    activateRetentionTTL,
    reconcileTerminalReservations,
    migrateLegacyOperation,
    migrateLegacyOperations,
  };
}

module.exports = {
  createProvisioningOperationRepository,
};
