'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  membershipSchema,
  createMembershipModel,
} = require('../../src/models/membership.model');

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

test('Membership schema defines required fields', () => {
  const paths = membershipSchema.paths;

  assert.equal(paths.userId.isRequired, true);
  assert.equal(paths.role.isRequired, true);
  assert.equal(paths.status.isRequired, true);
});

test('Membership userId has a maximum length', () => {
  assert.equal(
    membershipSchema.paths.userId.options.maxlength,
    256
  );
});

test('Membership role is a required string with length limits', () => {
  const role = membershipSchema.paths.role;

  assert.equal(role.instance, 'String');
  assert.equal(role.options.required, true);
  assert.equal(role.options.minlength, 1);
  assert.equal(role.options.maxlength, 64);
});

test('Membership status accepts active and suspended values', () => {
  assert.deepEqual(
    membershipSchema.paths.status.enumValues,
    ['active', 'suspended']
  );
});

test('Membership userId has a unique index', () => {
  const userIndex = membershipSchema.indexes().find(
    ([fields]) => fields.userId === 1
  );

  assert.ok(userIndex);
  assert.equal(userIndex[1].unique, true);
});

test('Membership schema enables timestamps and strict mode', () => {
  assert.equal(membershipSchema.options.timestamps, true);
  assert.equal(membershipSchema.options.strict, true);
});

test('creates a Membership model on the tenant connection', () => {
  const connection = createFakeConnection();

  const Membership = createMembershipModel(connection);

  assert.equal(Membership.modelName, 'Membership');
  assert.strictEqual(Membership.schema, membershipSchema);
  assert.strictEqual(connection.models.Membership, Membership);
});

test('reuses an existing Membership model on the tenant connection', () => {
  const connection = createFakeConnection();

  const first = createMembershipModel(connection);
  const second = createMembershipModel(connection);

  assert.strictEqual(first, second);
});

test('rejects an invalid tenant connection', () => {
  assert.throws(
    () => createMembershipModel(null),
    /valid tenant database connection/
  );
});
