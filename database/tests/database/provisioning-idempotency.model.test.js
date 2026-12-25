'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  PROVISIONING_IDEMPOTENCY_STATES,
  provisioningIdempotencySchema,
  createProvisioningIdempotencyModel,
} = require('../../src/models/provisioning-idempotency.model');

const ValidationModel = mongoose.model(
  'ProvisioningIdempotencyValidation',
  provisioningIdempotencySchema
);

function createReservation(overrides = {}) {
  return new ValidationModel({
    idempotencyKey: 'registration-key-1',
    requestFingerprint: 'a'.repeat(64),
    operationId: 'operation-1',
    type: 'new_tenant',
    ...overrides,
  });
}

test('creates a valid reservation with reserved state', async () => {
  const reservation = createReservation();

  await reservation.validate();

  assert.equal(reservation.state, 'reserved');
});

test('defines the expected reservation states', () => {
  assert.deepEqual(PROVISIONING_IDEMPOTENCY_STATES, [
    'reserved',
    'active',
    'terminal',
  ]);
});

test('accepts all supported reservation states', async () => {
  for (const state of PROVISIONING_IDEMPOTENCY_STATES) {
    await createReservation({ state }).validate();
  }
});

test('rejects unsupported reservation states', async () => {
  await assert.rejects(
    createReservation({ state: 'unknown' }).validate(),
    { name: 'ValidationError' }
  );
});

test('requires the original idempotency key', async () => {
  await assert.rejects(
    createReservation({
      idempotencyKey: undefined,
    }).validate(),
    { name: 'ValidationError' }
  );
});

test('rejects malformed idempotency keys', async () => {
  for (const idempotencyKey of [
    '',
    'contains spaces',
    'a'.repeat(257),
  ]) {
    await assert.rejects(
      createReservation({ idempotencyKey }).validate(),
      { name: 'ValidationError' }
    );
  }
});

test('rejects malformed request fingerprints', async () => {
  for (const requestFingerprint of [
    undefined,
    'invalid',
    'A'.repeat(64),
    'a'.repeat(63),
  ]) {
    await assert.rejects(
      createReservation({ requestFingerprint }).validate(),
      { name: 'ValidationError' }
    );
  }
});

test('requires a valid original operation ID', async () => {
  for (const operationId of [
    undefined,
    '',
    'invalid operation',
    'a'.repeat(257),
  ]) {
    await assert.rejects(
      createReservation({ operationId }).validate(),
      { name: 'ValidationError' }
    );
  }
});

test('accepts both supported provisioning types', async () => {
  for (const type of ['new_tenant', 'existing_tenant']) {
    await createReservation({ type }).validate();
  }
});

test('rejects an unsupported provisioning type', async () => {
  await assert.rejects(
    createReservation({ type: 'unknown' }).validate(),
    { name: 'ValidationError' }
  );
});

test('declares immutable request identity fields', () => {
  for (const field of [
    'idempotencyKey',
    'requestFingerprint',
    'operationId',
    'type',
  ]) {
    assert.equal(
      provisioningIdempotencySchema.path(field).options.immutable,
      true
    );
  }
});

test('declares exactly two unique reservation indexes', () => {
  const indexes = provisioningIdempotencySchema.indexes();

  assert.equal(indexes.length, 2);

  assert.ok(
    indexes.some(
      ([fields, options]) =>
        fields.idempotencyKey === 1 &&
        options.unique === true &&
        options.name === 'provisioning_reservation_key_unique'
    )
  );

  assert.ok(
    indexes.some(
      ([fields, options]) =>
        fields.operationId === 1 &&
        options.unique === true &&
        options.name === 'provisioning_reservation_operation_unique'
    )
  );
});

test('does not declare any TTL index', () => {
  assert.equal(
    provisioningIdempotencySchema.indexes().some(
      ([, options]) =>
        options.expireAfterSeconds !== undefined
    ),
    false
  );
});

test('enables timestamps and strict schema handling', () => {
  assert.equal(
    provisioningIdempotencySchema.options.timestamps,
    true
  );

  assert.equal(
    provisioningIdempotencySchema.options.strict,
    true
  );

  assert.equal(
    provisioningIdempotencySchema.options.versionKey,
    false
  );
});

test('does not store undeclared request data', () => {
  const reservation = createReservation({
    passwordHash: 'must-not-be-stored',
    requestPayload: { email: 'user@example.com' },
  });

  const stored = reservation.toObject();

  assert.equal(stored.passwordHash, undefined);
  assert.equal(stored.requestPayload, undefined);
});

test('rejects an invalid master connection', () => {
  assert.throws(
    () => createProvisioningIdempotencyModel(),
    /valid master database connection/
  );
});

test('registers and reuses the model on the master connection', async () => {
  const connection = mongoose.createConnection();

  try {
    const first = createProvisioningIdempotencyModel(connection);
    const second = createProvisioningIdempotencyModel(connection);

    assert.equal(first.modelName, 'ProvisioningIdempotency');
    assert.strictEqual(first, second);
    assert.strictEqual(first.db, connection);

    assert.strictEqual(
      connection.models.ProvisioningIdempotency,
      first
    );
  } finally {
    await connection.close();
  }
});
