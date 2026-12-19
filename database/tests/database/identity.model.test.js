'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  identitySchema,
  createIdentityModel,
} = require('../../src/models/identity.model');

test('defines the expected Identity fields', () => {
  const paths = identitySchema.paths;

  assert.ok(paths.email);
  assert.ok(paths.name);
  assert.ok(paths.passwordHash);
  assert.ok(paths.status);

  assert.equal(paths.email.options.required, true);
  assert.equal(paths.email.options.lowercase, true);
  assert.equal(paths.email.options.trim, true);
  assert.equal(paths.email.options.maxlength, 254);

  assert.equal(paths.passwordHash.options.required, true);
  assert.equal(paths.passwordHash.options.select, false);

  assert.deepEqual(paths.status.enumValues, ['active', 'suspended']);
  assert.equal(paths.status.defaultValue, 'active');
});

test('defines a unique index on normalized email', () => {
  const emailIndex = identitySchema.indexes().find(
    ([fields]) => fields.email === 1
  );

  assert.ok(emailIndex);
  assert.equal(emailIndex[1].unique, true);
});

test('uses timestamps and strict schema validation', () => {
  assert.equal(identitySchema.options.timestamps, true);
  assert.equal(identitySchema.options.versionKey, false);
  assert.equal(identitySchema.options.strict, true);
});

test('registers Identity on the master connection', () => {
  const connection = mongoose.createConnection();

  try {
    const Identity = createIdentityModel(connection);

    assert.equal(Identity.modelName, 'Identity');
    assert.strictEqual(Identity.schema, identitySchema);
    assert.strictEqual(connection.models.Identity, Identity);
  } finally {
    connection.destroy();
  }
});

test('reuses an existing Identity model', () => {
  const connection = mongoose.createConnection();

  try {
    const first = createIdentityModel(connection);
    const second = createIdentityModel(connection);

    assert.strictEqual(first, second);
  } finally {
    connection.destroy();
  }
});

test('rejects an invalid master connection', () => {
  assert.throws(
    () => createIdentityModel(null),
    {
      name: 'TypeError',
      message: 'A valid master database connection is required',
    }
  );
});
