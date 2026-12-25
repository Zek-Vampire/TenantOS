
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createProvisioningOperationRepository,
} = require('../../src/repositories/provisioning-operation.repository');

const FINGERPRINT = 'a'.repeat(64);
const OTHER_FINGERPRINT = 'b'.repeat(64);
const NOW = new Date('2026-12-22T10:00:00.000Z');

function clone(value) {
  return value === undefined
    ? undefined
    : structuredClone(value);
}

function getPath(object, path) {
  return path.split('.').reduce((value, key) => {
    if (value === null || value === undefined) {
      return undefined;
    }

    return value[key];
  }, object);
}

function setPath(object, path, value) {
  const parts = path.split('.');
  let current = object;

  for (const part of parts.slice(0, -1)) {
    if (
      !current[part] ||
      typeof current[part] !== 'object'
    ) {
      current[part] = {};
    }

    current = current[part];
  }

  current[parts[parts.length - 1]] = value;
}

function unsetPath(object, path) {
  const parts = path.split('.');
  let current = object;

  for (const part of parts.slice(0, -1)) {
    current = current?.[part];

    if (!current || typeof current !== 'object') {
      return;
    }
  }

  delete current[parts[parts.length - 1]];
}

function matchesCondition(value, condition) {
  if (
    condition === null ||
    typeof condition !== 'object' ||
    condition instanceof Date ||
    Array.isArray(condition)
  ) {
    return value instanceof Date && condition instanceof Date
      ? value.getTime() === condition.getTime()
      : value === condition;
  }

  for (const [operator, expected] of Object.entries(condition)) {
    switch (operator) {
      case '$in':
        if (!expected.includes(value)) {
          return false;
        }
        break;

      case '$ne':
        if (value === expected) {
          return false;
        }
        break;

      case '$exists': {
        const exists = value !== undefined;

        if (exists !== expected) {
          return false;
        }
        break;
      }

      case '$lte':
        if (value === undefined || value > expected) {
          return false;
        }
        break;

      case '$gt':
        if (value === undefined || value <= expected) {
          return false;
        }
        break;

      case '$elemMatch':
        if (
          !Array.isArray(value) ||
          !value.some((item) => matchesFilter(item, expected))
        ) {
          return false;
        }
        break;

      case '$not':
        if (matchesCondition(value, expected)) {
          return false;
        }
        break;

      default:
        throw new Error(`Unsupported mock query operator: ${operator}`);
    }
  }

  return true;
}

function matchesFilter(document, filter = {}) {
  for (const [field, condition] of Object.entries(filter)) {
    if (field === '$or') {
      if (!condition.some((item) => matchesFilter(document, item))) {
        return false;
      }

      continue;
    }

    if (field === '$and') {
      if (!condition.every((item) => matchesFilter(document, item))) {
        return false;
      }

      continue;
    }

    const value = getPath(document, field);

    if (!matchesCondition(value, condition)) {
      return false;
    }
  }

  return true;
}

function applyUpdate(document, update, filter) {
  const result = clone(document);

  let positionalIndex = -1;

  if (filter.steps?.$elemMatch) {
    positionalIndex = result.steps.findIndex((step) =>
      matchesFilter(step, filter.steps.$elemMatch)
    );
  }

  for (const [field, value] of Object.entries(update.$set || {})) {
    const resolvedField = field.replace(
      'steps.$.',
      `steps.${positionalIndex}.`
    );

    setPath(result, resolvedField, clone(value));
  }

  for (const [field, value] of Object.entries(update.$unset || {})) {
    const resolvedField = field.replace(
      'steps.$.',
      `steps.${positionalIndex}.`
    );

    unsetPath(result, resolvedField);
  }

  for (const [field, amount] of Object.entries(update.$inc || {})) {
    const resolvedField = field.replace(
      'steps.$.',
      `steps.${positionalIndex}.`
    );

    const current = getPath(result, resolvedField) || 0;
    setPath(result, resolvedField, current + amount);
  }

  result.updatedAt = new Date(NOW.getTime() + 1);

  return result;
}

function createStoredOperation(overrides = {}) {
  return {
    operationId: 'operation-1',
    idempotencyKey: 'registration-1',
    requestFingerprint: FINGERPRINT,
    type: 'new_tenant',
    status: 'pending',
    steps: [
      {
        name: 'create_identity',
        status: 'pending',
        attempts: 0,
      },
      {
        name: 'create_tenant',
        status: 'pending',
        attempts: 0,
      },
    ],
    createdAt: new Date('2026-12-22T09:00:00.000Z'),
    updatedAt: new Date('2026-12-22T09:00:00.000Z'),
    ...clone(overrides),
  };
}

function createMockModel(initialOperations = []) {
  let operations = initialOperations.map(clone);
  let nextOperationId = 1;

  const model = {
    async create(data) {
      if (
        operations.some(
          (operation) =>
            operation.idempotencyKey === data.idempotencyKey
        )
      ) {
        const error = new Error('Duplicate idempotency key');
        error.code = 11000;
        throw error;
      }

      const operation = {
        operationId: `generated-${nextOperationId++}`,
        ...clone(data),
        steps: (data.steps || []).map((step) => ({
          status: 'pending',
          attempts: 0,
          ...clone(step),
        })),
        createdAt: new Date(NOW),
        updatedAt: new Date(NOW),
      };

      operations.push(operation);

      return clone(operation);
    },

    findOne(filter) {
      return {
        lean: async () => {
          const result = operations.find((operation) =>
            matchesFilter(operation, filter)
          );

          return clone(result || null);
        },
      };
    },

    findOneAndUpdate(filter, update) {
      return {
        lean: async () => {
          const index = operations.findIndex((operation) =>
            matchesFilter(operation, filter)
          );

          if (index === -1) {
            return null;
          }

          const updated = applyUpdate(
            operations[index],
            update,
            filter
          );

          operations[index] = updated;

          return clone(updated);
        },
      };
    },

    find(filter) {
      let results = operations.filter((operation) =>
        matchesFilter(operation, filter)
      );

      const query = {
        sort(sortFields) {
          const [[field, direction]] = Object.entries(sortFields);

          results = [...results].sort((left, right) => {
            const a = getPath(left, field);
            const b = getPath(right, field);

            const comparison = a < b ? -1 : a > b ? 1 : 0;

            return comparison * direction;
          });

          return query;
        },

        limit(maximum) {
          results = results.slice(0, maximum);
          return query;
        },

        lean: async () => clone(results),
      };

      return query;
    },

    getOperations() {
      return clone(operations);
    },

    replaceOperations(nextOperations) {
      operations = nextOperations.map(clone);
    },
  };

  return model;
}

function createRepository({
  operations = [],
  generateLeaseToken = () => 'lease-token-1',
  model,
} = {}) {
  const ProvisioningOperation =
    model || createMockModel(operations);

  return {
    model: ProvisioningOperation,
    repository: createProvisioningOperationRepository({
      ProvisioningOperation,
      generateLeaseToken,
    }),
  };
}

function createProtectedRepository({
  operations = [],
  generateLeaseToken = () => 'lease-token-1',
  model,
} = {}) {
  const { createProvisioningIdempotencyRepository } = require(
    '../../src/repositories/provisioning-idempotency.repository'
  );

  const ProvisioningOperation =
    model || createMockModel(operations);

  ProvisioningOperation.createIndexes = async () => {};

  const records = ProvisioningOperation.getOperations();

  const reservations = records.map((operation) => ({
    idempotencyKey: operation.idempotencyKey,
    requestFingerprint: operation.requestFingerprint,
    operationId: operation.operationId,
    type: operation.type,
    state: 'active',
  }));

  const matches = (record, filter) =>
    Object.entries(filter).every(
      ([key, value]) => record[key] === value
    );

  const ProvisioningIdempotency = {
    async createIndexes() {},

    findOne(filter) {
      return {
        async lean() {
          const record = reservations.find(
            (item) => matches(item, filter)
          );

          return record ? clone(record) : null;
        },
      };
    },

    async create(data) {
      if (
        reservations.some(
          (record) =>
            record.idempotencyKey === data.idempotencyKey ||
            record.operationId === data.operationId
        )
      ) {
        const error = new Error('Duplicate reservation');
        error.code = 11000;
        throw error;
      }

      const record = clone(data);
      reservations.push(record);

      return clone(record);
    },

    findOneAndUpdate(filter, update) {
      return {
        async lean() {
          const record = reservations.find(
            (item) => matches(item, filter)
          );

          if (!record) {
            return null;
          }

          Object.assign(record, update.$set);

          return clone(record);
        },
      };
    },
  };

  const provisioningIdempotencyRepository =
    createProvisioningIdempotencyRepository({
      ProvisioningIdempotency,
    });

  return {
    model: ProvisioningOperation,
    repository: createProvisioningOperationRepository({
      ProvisioningOperation,
      provisioningIdempotencyRepository,
      generateLeaseToken,
    }),
  };
}

function validInput(overrides = {}) {
  return {
    idempotencyKey: 'registration-1',
    requestFingerprint: FINGERPRINT,
    type: 'new_tenant',
    steps: [
      { name: 'create_identity' },
      { name: 'create_tenant' },
    ],
    ...overrides,
  };
}

function validLeaseInput(overrides = {}) {
  return {
    operationId: 'operation-1',
    leaseOwner: 'worker-1',
    leaseToken: 'lease-token-1',
    now: NOW,
    ...overrides,
  };
}

async function createLeasedOperation({
  operationOverrides = {},
  leaseToken = 'lease-token-1',
  leaseOwner = 'worker-1',
} = {}) {
  const operation = createStoredOperation({
    ...operationOverrides,
    status: 'pending',
  });

  const { model, repository } = createRepository({
    operations: [operation],
    generateLeaseToken: () => leaseToken,
  });

  const leased = await repository.acquireLease({
    operationId: operation.operationId,
    leaseOwner,
    now: NOW,
  });

  return {
    model,
    repository,
    operation: leased,
    leaseInput: {
      operationId: operation.operationId,
      leaseOwner,
      leaseToken,
      now: NOW,
    },
  };
}

// Repository construction

test('requires a valid ProvisioningOperation model', () => {
  assert.throws(
    () => createProvisioningOperationRepository(),
    /valid ProvisioningOperation model/
  );

  assert.throws(
    () =>
      createProvisioningOperationRepository({
        ProvisioningOperation: {
          findOne() {},
          findOneAndUpdate() {},
          create() {},
        },
      }),
    /valid ProvisioningOperation model/
  );
});

test('requires a valid lease token generator', () => {
  const model = createMockModel();

  assert.throws(
    () =>
      createProvisioningOperationRepository({
        ProvisioningOperation: model,
        generateLeaseToken: 'invalid',
      }),
    /lease token generator/
  );
});

// Creation and idempotency

test('creates a provisioning operation', async () => {
  const { repository } = createProtectedRepository();

  const result = await repository.createOrGet(validInput());

  assert.equal(result.created, true);
  assert.equal(result.operation.idempotencyKey, 'registration-1');
  assert.equal(result.operation.requestFingerprint, FINGERPRINT);
  assert.equal(result.operation.type, 'new_tenant');
  assert.equal(result.operation.status, 'pending');
  assert.deepEqual(
    result.operation.steps.map((step) => step.name),
    ['create_identity', 'create_tenant']
  );
});

test('returns the existing operation for the same idempotency key and intent', async () => {
  const existing = createStoredOperation();

  const { repository } = createProtectedRepository({
    operations: [existing],
  });

  const result = await repository.createOrGet(validInput());

  assert.equal(result.created, false);
  assert.equal(result.operation.operationId, existing.operationId);
});

test('rejects an idempotency key reused with a different fingerprint', async () => {
  const { repository } = createProtectedRepository({
    operations: [createStoredOperation()],
  });

  await assert.rejects(
    repository.createOrGet(
      validInput({ requestFingerprint: OTHER_FINGERPRINT })
    ),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );
});

test('rejects an idempotency key reused for a different operation type', async () => {
  const { repository } = createProtectedRepository({
    operations: [createStoredOperation()],
  });

  await assert.rejects(
    repository.createOrGet(
      validInput({ type: 'existing_tenant' })
    ),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );
});

test('handles a duplicate-key race when the same operation was created concurrently', async () => {
  const existing = createStoredOperation();

  const model = createMockModel([existing]);

  const originalFindOne = model.findOne.bind(model);
  let firstLookup = true;

  model.findOne = (filter) => {
    if (firstLookup) {
      firstLookup = false;

      return {
        lean: async () => null,
      };
    }

    return originalFindOne(filter);
  };

  const { repository } = createProtectedRepository({ model });

  const result = await repository.createOrGet(validInput());

  assert.equal(result.created, false);
  assert.equal(result.operation.operationId, existing.operationId);
});

test('reports a duplicate-key error when the competing operation cannot be found', async () => {
  const model = createMockModel();

  model.create = async () => {
    const error = new Error('Duplicate');
    error.code = 11000;
    throw error;
  };

  const { repository } = createProtectedRepository({ model });

  await assert.rejects(
    repository.createOrGet(validInput()),
    { code: 11000 }
  );

  await assert.rejects(
    repository.createOrGet(validInput()),
    { code: 'PROVISIONING_OPERATION_UNAVAILABLE' }
  );
});

test('does not hide non-duplicate database errors during creation', async () => {
  const model = createMockModel();

  model.create = async () => {
    throw new Error('Database unavailable');
  };

  const { repository } = createProtectedRepository({ model });

  await assert.rejects(
    repository.createOrGet(validInput()),
    /Database unavailable/
  );
});

test('stores optional identity and tenant IDs', async () => {
  const { repository } = createProtectedRepository();

  const result = await repository.createOrGet(
    validInput({
      identityId: 'identity-1',
      tenantId: 'tenant-1',
    })
  );

  assert.equal(result.operation.identityId, 'identity-1');
  assert.equal(result.operation.tenantId, 'tenant-1');
});

// Lookup

test('finds an operation by operation ID', async () => {
  const operation = createStoredOperation();

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.findByOperationId({
    operationId: operation.operationId,
  });

  assert.equal(result.operationId, operation.operationId);
});

test('returns null when an operation ID does not exist', async () => {
  const { repository } = createRepository();

  const result = await repository.findByOperationId({
    operationId: 'missing-operation',
  });

  assert.equal(result, null);
});

test('finds an operation by idempotency key', async () => {
  const operation = createStoredOperation();

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.findByIdempotencyKey({
    idempotencyKey: operation.idempotencyKey,
  });

  assert.equal(result.operationId, operation.operationId);
});

test('returns null when an idempotency key does not exist', async () => {
  const { repository } = createRepository();

  const result = await repository.findByIdempotencyKey({
    idempotencyKey: 'missing-key',
  });

  assert.equal(result, null);
});

// Recovery

test('finds pending operations with no lease', async () => {
  const operation = createStoredOperation();

  const { repository } = createRepository({
    operations: [operation],
  });

  const results = await repository.findRecoverable({
    now: NOW,
  });

  assert.equal(results.length, 1);
  assert.equal(results[0].operationId, operation.operationId);
});

test('finds operations whose leases have expired', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    leaseOwner: 'old-worker',
    leaseToken: 'old-token',
    leaseExpiresAt: new Date(NOW.getTime() - 1000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const results = await repository.findRecoverable({
    now: NOW,
  });

  assert.equal(results.length, 1);
});

test('does not return operations with active leases', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    leaseOwner: 'worker-1',
    leaseToken: 'token-1',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const results = await repository.findRecoverable({
    now: NOW,
  });

  assert.equal(results.length, 0);
});

test('does not return completed operations for recovery', async () => {
  const operation = createStoredOperation({
    status: 'completed',
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const results = await repository.findRecoverable({
    now: NOW,
  });

  assert.equal(results.length, 0);
});

test('sorts recoverable operations by oldest update first', async () => {
  const older = createStoredOperation({
    operationId: 'older',
    updatedAt: new Date('2026-12-20T10:00:00.000Z'),
  });

  const newer = createStoredOperation({
    operationId: 'newer',
    idempotencyKey: 'newer-key',
    updatedAt: new Date('2026-12-21T10:00:00.000Z'),
  });

  const { repository } = createRepository({
    operations: [newer, older],
  });

  const results = await repository.findRecoverable({
    now: NOW,
  });

  assert.deepEqual(
    results.map((operation) => operation.operationId),
    ['older', 'newer']
  );
});

test('applies the recovery result limit', async () => {
  const operations = Array.from({ length: 4 }, (_, index) =>
    createStoredOperation({
      operationId: `operation-${index}`,
      idempotencyKey: `key-${index}`,
      updatedAt: new Date(NOW.getTime() + index),
    })
  );

  const { repository } = createRepository({ operations });

  const results = await repository.findRecoverable({
    now: NOW,
    limit: 2,
  });

  assert.equal(results.length, 2);
});

// Lease acquisition and renewal

test('acquires a lease for an operation without an existing lease', async () => {
  const { repository } = createRepository({
    operations: [createStoredOperation()],
    generateLeaseToken: () => 'new-lease-token',
  });

  const result = await repository.acquireLease({
    operationId: 'operation-1',
    leaseOwner: 'worker-1',
    now: NOW,
    leaseDurationMs: 10_000,
  });

  assert.equal(result.status, 'in_progress');
  assert.equal(result.leaseOwner, 'worker-1');
  assert.equal(result.leaseToken, 'new-lease-token');
  assert.equal(
    result.leaseExpiresAt.getTime(),
    NOW.getTime() + 10_000
  );
});

test('does not acquire a lease when another worker has an active lease', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    leaseOwner: 'worker-1',
    leaseToken: 'existing-token',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.acquireLease({
    operationId: operation.operationId,
    leaseOwner: 'worker-2',
    now: NOW,
  });

  assert.equal(result, null);
});

test('allows a new worker to acquire an expired lease', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    leaseOwner: 'old-worker',
    leaseToken: 'old-token',
    leaseExpiresAt: new Date(NOW.getTime() - 1000),
  });

  const { repository } = createRepository({
    operations: [operation],
    generateLeaseToken: () => 'new-token',
  });

  const result = await repository.acquireLease({
    operationId: operation.operationId,
    leaseOwner: 'new-worker',
    now: NOW,
  });

  assert.equal(result.leaseOwner, 'new-worker');
  assert.equal(result.leaseToken, 'new-token');
});

test('renews an active lease owned by the matching worker and token', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.renewLease({
    ...leaseInput,
    leaseDurationMs: 20_000,
  });

  assert.equal(result.leaseOwner, 'worker-1');
  assert.equal(result.leaseToken, 'lease-token-1');
  assert.equal(
    result.leaseExpiresAt.getTime(),
    NOW.getTime() + 20_000
  );
});

test('does not renew an expired lease', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.renewLease({
    ...leaseInput,
    now: new Date(NOW.getTime() + 30_000),
  });

  assert.equal(result, null);
});

test('does not renew a lease with the wrong worker', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.renewLease({
    ...leaseInput,
    leaseOwner: 'different-worker',
  });

  assert.equal(result, null);
});

test('does not renew a lease with the wrong token', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.renewLease({
    ...leaseInput,
    leaseToken: 'wrong-token',
  });

  assert.equal(result, null);
});

// Lease release

test('releases a lease owned by the matching worker and token', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.releaseLease(leaseInput);

  assert.equal(result.leaseOwner, undefined);
  assert.equal(result.leaseExpiresAt, undefined);
});

test('does not release an expired lease', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.releaseLease({
    ...leaseInput,
    now: new Date(NOW.getTime() + 30_000),
  });

  assert.equal(result, null);
});

test('does not release a lease owned by another worker', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.releaseLease({
    ...leaseInput,
    leaseOwner: 'another-worker',
  });

  assert.equal(result, null);
});

test('does not release a lease with a stale token', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.releaseLease({
    ...leaseInput,
    leaseToken: 'stale-token',
  });

  assert.equal(result, null);
});

// Step lifecycle

test('marks a pending step as in progress and increments attempts', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.markStepInProgress({
    ...leaseInput,
    stepName: 'create_identity',
  });

  assert.equal(result.status, 'in_progress');
  assert.equal(result.currentStep, 'create_identity');
  assert.equal(result.steps[0].status, 'in_progress');
  assert.equal(result.steps[0].attempts, 1);
});

test('allows an in-progress step to be resumed after a lease takeover', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    steps: [
      {
        name: 'create_identity',
        status: 'in_progress',
        attempts: 1,
      },
    ],
    leaseOwner: 'old-worker',
    leaseToken: 'old-token',
    leaseExpiresAt: new Date(NOW.getTime() - 1000),
  });

  const { repository } = createRepository({
    operations: [operation],
    generateLeaseToken: () => 'new-token',
  });

  await repository.acquireLease({
    operationId: operation.operationId,
    leaseOwner: 'new-worker',
    now: NOW,
  });

  const result = await repository.markStepInProgress({
    operationId: operation.operationId,
    stepName: 'create_identity',
    leaseOwner: 'new-worker',
    leaseToken: 'new-token',
    now: NOW,
  });

  assert.equal(result.steps[0].status, 'in_progress');
  assert.equal(result.steps[0].attempts, 2);
});

test('does not allow a stale worker to update a step after lease takeover', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    leaseOwner: 'new-worker',
    leaseToken: 'new-token',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.markStepInProgress({
    operationId: operation.operationId,
    stepName: 'create_identity',
    leaseOwner: 'old-worker',
    leaseToken: 'old-token',
    now: NOW,
  });

  assert.equal(result, null);
});

test('marks an in-progress step as completed', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    currentStep: 'create_identity',
    steps: [
      {
        name: 'create_identity',
        status: 'in_progress',
        attempts: 1,
        startedAt: NOW,
      },
    ],
    leaseOwner: 'worker-1',
    leaseToken: 'lease-token-1',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.markStepCompleted({
    ...validLeaseInput(),
    stepName: 'create_identity',
  });

  assert.equal(result.steps[0].status, 'completed');
  assert.ok(result.steps[0].completedAt instanceof Date);
  assert.equal(result.currentStep, undefined);
});

test('does not complete a step that is not in progress', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.markStepCompleted({
    ...leaseInput,
    stepName: 'create_identity',
  });

  assert.equal(result, null);
});

test('marks an in-progress step as failed and records the error', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    currentStep: 'create_identity',
    steps: [
      {
        name: 'create_identity',
        status: 'in_progress',
        attempts: 1,
      },
    ],
    leaseOwner: 'worker-1',
    leaseToken: 'lease-token-1',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.markStepFailed({
    ...validLeaseInput(),
    stepName: 'create_identity',
    error: {
      code: 'IDENTITY_CREATE_FAILED',
      message: 'Identity creation failed',
    },
  });

  assert.equal(result.status, 'failed');
  assert.equal(result.steps[0].status, 'failed');
  assert.equal(
    result.steps[0].lastError.code,
    'IDENTITY_CREATE_FAILED'
  );
  assert.equal(result.failure.message, 'Identity creation failed');
  assert.equal(result.currentStep, undefined);
  assert.equal(result.failedAt, undefined);
  assert.equal(result.retentionUntil, undefined);
});

function createTerminalFailureFixture(overrides = {}) {
  const operation = createStoredOperation({
    status: 'failed',
    steps: [
      {
        name: 'create_identity',
        status: 'failed',
        attempts: 1,
      },
    ],
    leaseOwner: 'worker-1',
    leaseToken: 'lease-token-1',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
    ...overrides,
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const input = {
    ...validLeaseInput(),
    error: {
      code: 'PROVISIONING_TERMINAL_FAILURE',
      message: 'Provisioning cannot continue',
      occurredAt: NOW,
    },
  };

  return { operation, repository, input };
}

test('records terminal failure and its 90-day retention deadline', async () => {
  const { operation, repository, input } =
    createTerminalFailureFixture();

  const result = await repository.markTerminalFailed(input);

  const expectedRetentionUntil = new Date(
    NOW.getTime() + 90 * 24 * 60 * 60 * 1000
  );

  assert.equal(result.status, 'terminal_failed');
  assert.deepEqual(result.failedAt, NOW);
  assert.deepEqual(result.retentionUntil, expectedRetentionUntil);
  assert.equal(result.completedAt, undefined);
  assert.equal(result.currentStep, undefined);
  assert.equal(result.leaseOwner, undefined);
  assert.equal(result.leaseToken, undefined);
  assert.equal(result.leaseExpiresAt, undefined);
  assert.equal(
    result.failure.code,
    'PROVISIONING_TERMINAL_FAILURE'
  );

  const persisted = await repository.findByOperationId({
    operationId: operation.operationId,
  });

  assert.equal(persisted.status, 'terminal_failed');
  assert.deepEqual(persisted.failedAt, NOW);
  assert.deepEqual(
    persisted.retentionUntil,
    expectedRetentionUntil
  );
});

test('rejects terminal failure with the wrong lease owner', async () => {
  const { repository, input } =
    createTerminalFailureFixture();

  const result = await repository.markTerminalFailed({
    ...input,
    leaseOwner: 'worker-2',
  });

  assert.equal(result, null);
});

test('rejects terminal failure with a stale lease token', async () => {
  const { repository, input } =
    createTerminalFailureFixture();

  const result = await repository.markTerminalFailed({
    ...input,
    leaseToken: 'stale-token',
  });

  assert.equal(result, null);
});

test('rejects terminal failure after lease expiration', async () => {
  const { repository, input } =
    createTerminalFailureFixture();

  const result = await repository.markTerminalFailed({
    ...input,
    now: new Date(NOW.getTime() + 60_000),
  });

  assert.equal(result, null);
});

test('does not terminally fail an operation still in progress', async () => {
  const { repository, input } =
    createTerminalFailureFixture({
      status: 'in_progress',
    });

  assert.equal(
    await repository.markTerminalFailed(input),
    null
  );
});

test('does not terminally fail a completed operation', async () => {
  const { repository, input } =
    createTerminalFailureFixture({
      status: 'completed',
    });

  assert.equal(
    await repository.markTerminalFailed(input),
    null
  );
});

test('does not reset the retention deadline on repeated terminal failure', async () => {
  const { operation, repository, input } =
    createTerminalFailureFixture();

  const first = await repository.markTerminalFailed(input);

  const repeated = await repository.markTerminalFailed({
    ...input,
    now: new Date(NOW.getTime() + 1000),
  });

  assert.equal(repeated, null);

  const persisted = await repository.findByOperationId({
    operationId: operation.operationId,
  });

  assert.deepEqual(persisted.failedAt, first.failedAt);
  assert.deepEqual(
    persisted.retentionUntil,
    first.retentionUntil
  );
});

test('does not update a step after the lease expires', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.markStepInProgress({
    ...leaseInput,
    now: new Date(NOW.getTime() + 30_000),
    stepName: 'create_identity',
  });

  assert.equal(result, null);
});

test('does not update an operation that is already completed', async () => {
  const operation = createStoredOperation({
    status: 'completed',
    leaseOwner: 'worker-1',
    leaseToken: 'lease-token-1',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.markStepInProgress({
    ...validLeaseInput(),
    stepName: 'create_identity',
  });

  assert.equal(result, null);
});

test('excludes terminally failed operations from recovery', async () => {
  const { repository, input } =
    createTerminalFailureFixture();

  const terminal = await repository.markTerminalFailed(input);

  assert.equal(terminal.status, 'terminal_failed');

  const results = await repository.findRecoverable({
    now: NOW,
  });

  assert.equal(results.length, 0);
});

test('does not acquire a new lease for a terminally failed operation', async () => {
  const { operation, repository, input } =
    createTerminalFailureFixture();

  const terminal = await repository.markTerminalFailed(input);

  assert.equal(terminal.status, 'terminal_failed');

  const result = await repository.acquireLease({
    operationId: operation.operationId,
    leaseOwner: 'worker-2',
    now: new Date(NOW.getTime() + 1000),
    leaseDurationMs: 10_000,
  });

  assert.equal(result, null);
});

test('does not renew a lease after terminal failure', async () => {
  const { repository, input } =
    createTerminalFailureFixture();

  const terminal = await repository.markTerminalFailed(input);

  assert.equal(terminal.status, 'terminal_failed');

  const result = await repository.renewLease({
    ...validLeaseInput(),
    leaseDurationMs: 10_000,
  });

  assert.equal(result, null);
});

test('does not modify steps after terminal failure', async () => {
  const { operation, repository, input } =
    createTerminalFailureFixture();

  const terminal = await repository.markTerminalFailed(input);

  assert.equal(terminal.status, 'terminal_failed');

  const result = await repository.markStepInProgress({
    ...validLeaseInput(),
    stepName: 'create_identity',
  });

  assert.equal(result, null);

  const persisted = await repository.findByOperationId({
    operationId: operation.operationId,
  });

  assert.equal(persisted.status, 'terminal_failed');
  assert.equal(persisted.steps[0].status, 'failed');
  assert.deepEqual(
    persisted.retentionUntil,
    terminal.retentionUntil
  );
});

test('rejects terminal failure when the retention deadline overflows', async () => {
  const { operation, repository, input } =
    createTerminalFailureFixture();

  await assert.rejects(
    () => repository.markTerminalFailed({
      ...input,
      now: new Date(8_640_000_000_000_000),
    }),
    /Invalid provisioning retention deadline/
  );

  const persisted = await repository.findByOperationId({
    operationId: operation.operationId,
  });

  assert.equal(persisted.status, 'failed');
  assert.equal(persisted.retentionUntil, undefined);
  assert.equal(persisted.failedAt, undefined);
});

// Overall completion

test('marks an operation completed when every step is completed', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    steps: [
      {
        name: 'create_identity',
        status: 'completed',
        attempts: 1,
      },
      {
        name: 'create_tenant',
        status: 'completed',
        attempts: 1,
      },
    ],
    leaseOwner: 'worker-1',
    leaseToken: 'lease-token-1',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.markCompleted(validLeaseInput());

  assert.equal(result.status, 'completed');
  assert.equal(result.leaseOwner, undefined);
  assert.equal(result.leaseExpiresAt, undefined);

  const expectedRetentionUntil = new Date(
    NOW.getTime() + 90 * 24 * 60 * 60 * 1000
  );

  assert.deepEqual(result.completedAt, NOW);
  assert.deepEqual(
    result.retentionUntil,
    expectedRetentionUntil
  );
  assert.equal(result.failedAt, undefined);

  const persisted = await repository.findByOperationId({
    operationId: operation.operationId,
  });

  assert.deepEqual(persisted.completedAt, NOW);
  assert.deepEqual(
    persisted.retentionUntil,
    expectedRetentionUntil
  );

  const repeatedCompletion =
    await repository.markCompleted(validLeaseInput());

  assert.equal(repeatedCompletion, null);

  const unchanged = await repository.findByOperationId({
    operationId: operation.operationId,
  });

  assert.deepEqual(unchanged.completedAt, NOW);
  assert.deepEqual(
    unchanged.retentionUntil,
    expectedRetentionUntil
  );
});

test('does not complete an operation while any step remains unfinished', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    steps: [
      {
        name: 'create_identity',
        status: 'completed',
        attempts: 1,
      },
      {
        name: 'create_tenant',
        status: 'pending',
        attempts: 0,
      },
    ],
    leaseOwner: 'worker-1',
    leaseToken: 'lease-token-1',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.markCompleted(validLeaseInput());

  assert.equal(result, null);
});

test('does not complete an operation with an expired lease', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    steps: [
      {
        name: 'create_identity',
        status: 'completed',
        attempts: 1,
      },
    ],
    leaseOwner: 'worker-1',
    leaseToken: 'lease-token-1',
    leaseExpiresAt: new Date(NOW.getTime() - 1000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.markCompleted(validLeaseInput());

  assert.equal(result, null);
});

// Lease-token redaction

test('does not expose lease tokens in generic operation lookups', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    leaseOwner: 'worker-1',
    leaseToken: 'secret-token',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const byId = await repository.findByOperationId({
    operationId: operation.operationId,
  });

  const byKey = await repository.findByIdempotencyKey({
    idempotencyKey: operation.idempotencyKey,
  });

  assert.equal(byId.leaseToken, undefined);
  assert.equal(byKey.leaseToken, undefined);
  assert.equal(byId.leaseOwner, 'worker-1');
});

test('does not expose lease tokens in recovery results', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    leaseOwner: 'worker-1',
    leaseToken: 'secret-token',
    leaseExpiresAt: new Date(NOW.getTime() - 1000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const results = await repository.findRecoverable({
    now: NOW,
  });

  assert.equal(results.length, 1);
  assert.equal(results[0].leaseToken, undefined);
});

test('returns the lease token to the worker that acquires the lease', async () => {
  const { repository } = createRepository({
    operations: [createStoredOperation()],
    generateLeaseToken: () => 'private-lease-token',
  });

  const result = await repository.acquireLease({
    operationId: 'operation-1',
    leaseOwner: 'worker-1',
    now: NOW,
  });

  assert.equal(result.leaseToken, 'private-lease-token');
});

test('returns the lease token when the worker renews its lease', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.renewLease(leaseInput);

  assert.equal(result.leaseToken, 'lease-token-1');
});

test('returns the lease token to the worker updating a step', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.markStepInProgress({
    ...leaseInput,
    stepName: 'create_identity',
  });

  assert.equal(result.leaseToken, 'lease-token-1');
});

test('does not expose the lease token after releasing a lease', async () => {
  const { repository, leaseInput } =
    await createLeasedOperation();

  const result = await repository.releaseLease(leaseInput);

  assert.equal(result.leaseToken, undefined);
});

test('does not expose the lease token after completing an operation', async () => {
  const operation = createStoredOperation({
    status: 'in_progress',
    steps: [
      {
        name: 'create_identity',
        status: 'completed',
        attempts: 1,
      },
    ],
    leaseOwner: 'worker-1',
    leaseToken: 'secret-token',
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
  });

  const { repository } = createRepository({
    operations: [operation],
  });

  const result = await repository.markCompleted(
    validLeaseInput({ leaseToken: 'secret-token' })
  );

  assert.equal(result.leaseToken, undefined);
});

// Input validation

test('rejects an invalid operation ID', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.findByOperationId({ operationId: ' ' }),
    /operation ID/
  );
});

test('rejects an invalid idempotency key', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.findByIdempotencyKey({ idempotencyKey: ' ' }),
    /idempotency key/
  );
});

test('rejects an invalid request fingerprint', async () => {
  const { repository } = createProtectedRepository();

  await assert.rejects(
    repository.createOrGet(
      validInput({ requestFingerprint: 'invalid' })
    ),
    /request fingerprint/
  );
});

test('rejects an invalid operation type', async () => {
  const { repository } = createProtectedRepository();

  await assert.rejects(
    repository.createOrGet(validInput({ type: 'unknown' })),
    /operation type/
  );
});

test('rejects an empty list of provisioning steps', async () => {
  const { repository } = createProtectedRepository();

  await assert.rejects(
    repository.createOrGet(validInput({ steps: [] })),
    /At least one provisioning step/
  );
});

test('rejects duplicate provisioning step names', async () => {
  const { repository } = createProtectedRepository();

  await assert.rejects(
    repository.createOrGet(
      validInput({
        steps: [
          { name: 'create_identity' },
          { name: 'create_identity' },
        ],
      })
    ),
    /unique/
  );
});

test('rejects an invalid provisioning step name', async () => {
  const { repository } = createProtectedRepository();

  await assert.rejects(
    repository.createOrGet(
      validInput({
        steps: [{ name: '   ' }],
      })
    ),
    /step name/
  );
});

test('rejects an invalid lease owner', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.acquireLease({
      operationId: 'operation-1',
      leaseOwner: ' ',
      now: NOW,
    }),
    /lease owner/
  );
});

test('rejects an invalid generated lease token', async () => {
  const { repository } = createRepository({
    generateLeaseToken: () => ' ',
  });

  await assert.rejects(
    repository.acquireLease({
      operationId: 'operation-1',
      leaseOwner: 'worker-1',
      now: NOW,
    }),
    /lease token/
  );
});

test('rejects an invalid lease duration', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.acquireLease({
      operationId: 'operation-1',
      leaseOwner: 'worker-1',
      now: NOW,
      leaseDurationMs: 0,
    }),
    /lease duration/
  );
});

test('rejects an invalid recovery limit', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.findRecoverable({ limit: 0 }),
    /recovery limit/
  );
});

test('rejects an invalid current date', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.findRecoverable({ now: 'not-a-date' }),
    /current date/
  );
});

test('rejects a failed step without a valid error', async () => {
  const { repository } = createRepository();

  await assert.rejects(
    repository.markStepFailed({
      operationId: 'operation-1',
      stepName: 'create_identity',
      leaseOwner: 'worker-1',
      leaseToken: 'token-1',
      now: NOW,
      error: {},
    }),
    /code or message/
  );
});
