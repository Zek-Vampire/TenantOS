
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  PROVISIONING_OPERATION_TYPES,
  PROVISIONING_OPERATION_STATUSES,
  PROVISIONING_STEP_STATUSES,
  provisioningOperationSchema,
  createProvisioningOperationModel,
} = require('../../src/models/provisioning-operation.model');

const ValidationModel = mongoose.model(
  'ProvisioningOperationValidationTest',
  provisioningOperationSchema
);

const VALID_FINGERPRINT = 'a'.repeat(64);

function createValidOperation(overrides = {}) {
  return new ValidationModel({
    idempotencyKey: 'registration-request-001',
    requestFingerprint: VALID_FINGERPRINT,
    type: 'new_tenant',
    ...overrides,
  });
}

test('defines the expected ProvisioningOperation fields', () => {
  const paths = provisioningOperationSchema.paths;

  for (const field of [
    'operationId',
    'idempotencyKey',
    'requestFingerprint',
    'type',
    'status',
    'currentStep',
    'leaseOwner',
    'leaseToken',
    'leaseExpiresAt',
    'steps',
    'identityId',
    'tenantId',
    'failure',
    'completedAt',
    'failedAt',
    'retentionUntil',
  ]) {
    assert.ok(paths[field], `Expected ${field} schema path`);
  }

  assert.equal(paths.operationId.options.required, true);
  assert.equal(paths.operationId.options.immutable, true);
  assert.equal(paths.idempotencyKey.options.required, true);
  assert.equal(paths.idempotencyKey.options.immutable, true);
  assert.equal(paths.requestFingerprint.options.required, true);
  assert.equal(paths.requestFingerprint.options.immutable, true);
  assert.equal(paths.type.options.required, true);
  assert.equal(paths.type.options.immutable, true);

  assert.equal(paths.leaseOwner.options.maxlength, 200);
  assert.equal(paths.leaseToken.options.maxlength, 256);
  assert.equal(paths.leaseExpiresAt.instance, 'Date');
});

test('defines the supported operation types and statuses', () => {
  assert.deepEqual(
    PROVISIONING_OPERATION_TYPES,
    ['new_tenant', 'existing_tenant']
  );

  assert.deepEqual(
    PROVISIONING_OPERATION_STATUSES,
    ['pending', 'in_progress', 'failed', 'completed', 'terminal_failed']
  );

  assert.deepEqual(
    PROVISIONING_STEP_STATUSES,
    ['pending', 'in_progress', 'failed', 'completed']
  );

  assert.deepEqual(
    provisioningOperationSchema.path('type').enumValues,
    PROVISIONING_OPERATION_TYPES
  );

  assert.deepEqual(
    provisioningOperationSchema.path('status').enumValues,
    PROVISIONING_OPERATION_STATUSES
  );
});

test('defines the expected workflow step fields', () => {
  const stepSchema = provisioningOperationSchema.path('steps').schema;
  const paths = stepSchema.paths;

  assert.ok(paths.name);
  assert.ok(paths.status);
  assert.ok(paths.attempts);
  assert.ok(paths.startedAt);
  assert.ok(paths.completedAt);
  assert.ok(paths.lastError);

  assert.equal(paths.name.options.required, true);
  assert.equal(paths.status.options.required, true);
  assert.equal(paths.status.defaultValue, 'pending');
  assert.equal(paths.attempts.options.default, 0);
  assert.equal(paths._id, undefined);
});

test('defines safe provisioning error fields', () => {
  const stepSchema = provisioningOperationSchema.path('steps').schema;
  const errorSchema = stepSchema.path('lastError').schema;

  assert.ok(errorSchema);
  assert.ok(errorSchema.paths.code);
  assert.ok(errorSchema.paths.message);
  assert.ok(errorSchema.paths.occurredAt);

  assert.equal(errorSchema.paths.code.options.maxlength, 100);
  assert.equal(errorSchema.paths.message.options.maxlength, 1000);
});

test('generates an operation ID and applies default statuses', () => {
  const operation = createValidOperation({
    steps: [
      {
        name: 'create_identity',
      },
    ],
  });

  assert.match(
    operation.operationId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );

  assert.equal(operation.status, 'pending');
  assert.equal(operation.steps[0].status, 'pending');
  assert.equal(operation.steps[0].attempts, 0);
});

test('generates a different operation ID for each operation', () => {
  const first = createValidOperation({
    idempotencyKey: 'registration-request-002',
  });

  const second = createValidOperation({
    idempotencyKey: 'registration-request-003',
  });

  assert.notEqual(first.operationId, second.operationId);
});

test('accepts a valid new-tenant provisioning operation', async () => {
  const operation = createValidOperation({
    status: 'in_progress',
    currentStep: 'create_identity',
    steps: [
      {
        name: 'create_identity',
        status: 'completed',
        attempts: 1,
        startedAt: new Date(),
        completedAt: new Date(),
      },
      {
        name: 'create_tenant',
        status: 'in_progress',
        attempts: 1,
        startedAt: new Date(),
      },
    ],
  });

  await assert.doesNotReject(operation.validate());
});

test('accepts a valid existing-tenant provisioning operation', async () => {
  const operation = createValidOperation({
    type: 'existing_tenant',
    steps: [
      {
        name: 'create_membership',
        status: 'pending',
      },
    ],
  });

  await assert.doesNotReject(operation.validate());
});

test('accepts a valid active operation lease', async () => {
  const operation = createValidOperation({
    status: 'in_progress',
    leaseOwner: 'worker-01',
    leaseToken: 'lease-token-001',
    leaseExpiresAt: new Date(Date.now() + 60_000),
  });

  await assert.doesNotReject(operation.validate());
});

test('allows an operation without an active lease', async () => {
  const operation = createValidOperation();

  await assert.doesNotReject(operation.validate());

  assert.equal(operation.leaseOwner, undefined);
  assert.equal(operation.leaseToken, undefined);
  assert.equal(operation.leaseExpiresAt, undefined);
});

test('rejects an empty lease owner', async () => {
  const operation = createValidOperation({
    leaseOwner: '   ',
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects an empty lease token', async () => {
  const operation = createValidOperation({
    leaseToken: '   ',
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects an invalid lease expiration date', async () => {
  const operation = createValidOperation({
    leaseExpiresAt: 'not-a-date',
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects a missing idempotency key', async () => {
  const operation = createValidOperation({
    idempotencyKey: undefined,
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects a missing request fingerprint', async () => {
  const operation = createValidOperation({
    requestFingerprint: undefined,
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects a malformed request fingerprint', async () => {
  const operation = createValidOperation({
    requestFingerprint: 'not-a-sha256-fingerprint',
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects an unsupported operation type', async () => {
  const operation = createValidOperation({
    type: 'unknown',
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects an unsupported operation status', async () => {
  const operation = createValidOperation({
    status: 'cancelled',
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects an unsupported workflow step status', async () => {
  const operation = createValidOperation({
    steps: [
      {
        name: 'create_identity',
        status: 'skipped',
      },
    ],
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects a workflow step without a name', async () => {
  const operation = createValidOperation({
    steps: [
      {
        status: 'pending',
      },
    ],
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('rejects a negative workflow step attempt count', async () => {
  const operation = createValidOperation({
    steps: [
      {
        name: 'create_identity',
        attempts: -1,
      },
    ],
  });

  await assert.rejects(operation.validate(), {
    name: 'ValidationError',
  });
});

test('defines unique indexes for operation ID and idempotency key', () => {
  const indexes = provisioningOperationSchema.indexes();

  const operationIdIndex = indexes.find(
    ([fields]) => fields.operationId === 1
  );

  const idempotencyIndex = indexes.find(
    ([fields]) => fields.idempotencyKey === 1
  );

  assert.ok(operationIdIndex);
  assert.equal(operationIdIndex[1].unique, true);

  assert.ok(idempotencyIndex);
  assert.equal(idempotencyIndex[1].unique, true);
});

test('defines an index for finding recoverable operations', () => {
  const indexes = provisioningOperationSchema.indexes();

  const recoveryIndex = indexes.find(
    ([fields]) =>
      fields.status === 1 &&
      fields.updatedAt === 1
  );

  assert.ok(recoveryIndex);
  assert.equal(recoveryIndex[1].name, 'provisioning_status_updated_at');
});

test('defines an index for lease recovery', () => {
  const indexes = provisioningOperationSchema.indexes();

  const leaseIndex = indexes.find(
    ([fields]) =>
      fields.status === 1 &&
      fields.leaseExpiresAt === 1
  );

  assert.ok(leaseIndex);
  assert.equal(leaseIndex[1].name, 'provisioning_lease_recovery');
});

test('uses timestamps and strict schema validation', () => {
  assert.equal(provisioningOperationSchema.options.timestamps, true);
  assert.equal(provisioningOperationSchema.options.versionKey, false);
  assert.equal(provisioningOperationSchema.options.strict, true);
});

test('registers ProvisioningOperation on the master connection', () => {
  const connection = mongoose.createConnection();

  try {
    const ProvisioningOperation =
      createProvisioningOperationModel(connection);

    assert.equal(
      ProvisioningOperation.modelName,
      'ProvisioningOperation'
    );

    assert.strictEqual(
      ProvisioningOperation.schema,
      provisioningOperationSchema
    );

    assert.strictEqual(
      connection.models.ProvisioningOperation,
      ProvisioningOperation
    );
  } finally {
    connection.destroy();
  }
});

test('reuses an existing ProvisioningOperation model', () => {
  const connection = mongoose.createConnection();

  try {
    const first = createProvisioningOperationModel(connection);
    const second = createProvisioningOperationModel(connection);

    assert.strictEqual(first, second);
  } finally {
    connection.destroy();
  }
});

test('rejects an invalid master connection', () => {
  assert.throws(
    () => createProvisioningOperationModel(null),
    {
      name: 'TypeError',
      message: 'A valid master database connection is required',
    }
  );
});


test('defines the retention safety field', () => {
  const {
    provisioningOperationSchema,
  } = require('../../src/models/provisioning-operation.model');

  const field =
    provisioningOperationSchema.path('retentionReady');

  assert.ok(field);
  assert.equal(field.instance, 'Boolean');
  assert.equal(field.options.required, true);
  assert.equal(field.options.default, false);
});

test('defaults provisioning retention eligibility to false', () => {
  const mongoose = require('mongoose');

  const {
    createProvisioningOperationModel,
  } = require('../../src/models/provisioning-operation.model');

  const connection = mongoose.createConnection();

  const Model =
    createProvisioningOperationModel(connection);

  const operation = new Model({
    idempotencyKey: 'retention-default-test',
    requestFingerprint: 'a'.repeat(64),
    type: 'new_tenant',
    steps: [
      { name: 'create_identity' },
    ],
  });

  assert.equal(operation.retentionReady, false);
  assert.equal(operation.retentionUntil, undefined);
  assert.equal(operation.completedAt, undefined);
  assert.equal(operation.failedAt, undefined);

  assert.equal(operation.validateSync(), undefined);
});

test('terminal status alone does not enable retention eligibility', () => {
  const mongoose = require('mongoose');

  const {
    createProvisioningOperationModel,
  } = require('../../src/models/provisioning-operation.model');

  const connection = mongoose.createConnection();

  const Model =
    createProvisioningOperationModel(connection);

  for (const status of ['completed', 'terminal_failed']) {
    const operation = new Model({
      idempotencyKey: `retention-${status}`,
      requestFingerprint: 'a'.repeat(64),
      type: 'new_tenant',
      status,
      retentionUntil: new Date('2027-03-25T00:00:00Z'),
      steps: [
        { name: 'create_identity' },
      ],
    });

    assert.equal(operation.retentionReady, false);
  }
});

test('recoverable failure remains ineligible for retention by default', () => {
  const mongoose = require('mongoose');

  const {
    createProvisioningOperationModel,
  } = require('../../src/models/provisioning-operation.model');

  const connection = mongoose.createConnection();

  const Model =
    createProvisioningOperationModel(connection);

  const operation = new Model({
    idempotencyKey: 'retention-recoverable-failure',
    requestFingerprint: 'a'.repeat(64),
    type: 'new_tenant',
    status: 'failed',
    steps: [
      {
        name: 'create_identity',
        status: 'failed',
        attempts: 1,
      },
    ],
  });

  assert.equal(operation.retentionReady, false);
  assert.equal(operation.retentionUntil, undefined);
});

test('requires a non-null retention safety field', () => {
  const mongoose = require('mongoose');

  const {
    createProvisioningOperationModel,
  } = require('../../src/models/provisioning-operation.model');

  const connection = mongoose.createConnection();

  const Model =
    createProvisioningOperationModel(connection);

  const operation = new Model({
    idempotencyKey: 'retention-invalid-flag',
    requestFingerprint: 'a'.repeat(64),
    type: 'new_tenant',
    retentionReady: null,
  });

  const error = operation.validateSync();

  assert.ok(error);
  assert.ok(error.errors.retentionReady);
});
