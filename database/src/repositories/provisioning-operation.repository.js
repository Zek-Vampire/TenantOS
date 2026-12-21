
'use strict';

const { randomUUID } = require('node:crypto');

const PROVISIONING_OPERATION_TYPES = [
  'new_tenant',
  'existing_tenant',
];

const PROVISIONING_OPERATION_STATUSES = [
  'pending',
  'in_progress',
  'failed',
  'completed',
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

function createProvisioningOperationRepository({
  ProvisioningOperation,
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

  async function createOrGet({
    idempotencyKey,
    requestFingerprint,
    type,
    steps,
    identityId,
    tenantId,
  } = {}) {
    const validatedKey = validateIdempotencyKey(idempotencyKey);
    const validatedFingerprint = validateFingerprint(
      requestFingerprint
    );
    const validatedType = validateOperationType(type);
    const validatedSteps = validateSteps(steps);
    const validatedIdentityId = validateOptionalId(
      identityId,
      'identity ID'
    );
    const validatedTenantId = validateOptionalId(
      tenantId,
      'tenant ID'
    );

    const existing = await findRawByIdempotencyKey(validatedKey);

    if (existing) {
      return getExistingOrReject(
        existing,
        validatedFingerprint,
        validatedType
      );
    }

    const data = {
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
    };

    try {
      const created = await ProvisioningOperation.create(data);

      return {
        operation: toProvisioningOperationRecord(created),
        created: true,
      };
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }

      const concurrentExisting =
        await findRawByIdempotencyKey(validatedKey);

      if (!concurrentExisting) {
        const duplicateError = new Error(
          'Provisioning operation already exists'
        );

        duplicateError.code = 'DUPLICATE';
        duplicateError.cause = error;

        throw duplicateError;
      }

      return getExistingOrReject(
        concurrentExisting,
        validatedFingerprint,
        validatedType
      );
    }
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
        },
        $unset: {
          currentStep: '',
          failure: '',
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

  return {
    createOrGet,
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
  };
}

module.exports = {
  createProvisioningOperationRepository,
};
