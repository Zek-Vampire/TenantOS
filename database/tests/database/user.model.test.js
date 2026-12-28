
'use strict';

const mongoose = require('mongoose');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  userSchema,
  createUserModel,
} = require('../../src/models/user.model');

function createFakeConnection() {
  return {
    models: {},

    model(name, schema) {
      const model = {
        modelName: name,
        schema,
      };

      this.models[name] = model;
      return model;
    },
  };
}

test('User schema defines required identity and authentication fields', () => {
  const paths = userSchema.paths;

  assert.equal(paths.email.isRequired, true);
  assert.equal(paths.name.isRequired, true);
  assert.equal(paths.passwordHash.isRequired, true);
  assert.equal(paths.status.isRequired, true);
});

test('User email is normalized and has a maximum length', () => {
  const email = userSchema.paths.email;

  assert.equal(email.options.lowercase, true);
  assert.equal(email.options.trim, true);
  assert.equal(email.options.maxlength, 254);
});

test('passwordHash is excluded from normal queries', () => {
  assert.equal(
    userSchema.paths.passwordHash.options.select,
    false
  );
});

test('User status accepts active and suspended values', () => {
  assert.deepEqual(
    userSchema.paths.status.enumValues,
    ['active', 'suspended']
  );
});

test('User email has a unique index', () => {
  const emailIndex = userSchema.indexes().find(
    ([fields]) => fields.email === 1
  );

  assert.ok(emailIndex);
  assert.equal(emailIndex[1].unique, true);
});

test('creates a User model on the tenant connection', () => {
  const connection = createFakeConnection();

  const User = createUserModel(connection);

  assert.equal(User.modelName, 'User');
  assert.strictEqual(User.schema, userSchema);
  assert.strictEqual(connection.models.User, User);
});

test('reuses an existing User model on the tenant connection', () => {
  const connection = createFakeConnection();

  const first = createUserModel(connection);
  const second = createUserModel(connection);

  assert.strictEqual(first, second);
});

test('rejects an invalid tenant connection', () => {
  assert.throws(
    () => createUserModel(null),
    /valid tenant database connection/
  );
});
