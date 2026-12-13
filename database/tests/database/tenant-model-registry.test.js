
'use strict';
const mongoose = require('mongoose');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantModelRegistry,
} = require('../../src/models/tenant-model-registry');

function createFakeConnection() {
  const connection = {
    models: {},
    registrations: [],

    model(name, schema, collection) {
      const model = {
        modelName: name,
        schema,
        collection,
        connection: this,
      };

      this.models[name] = model;
      this.registrations.push(name);

      return model;
    },
  };

  return connection;
}

test('registers models separately for different tenant connections', () => {
  const userSchema = { name: 'UserSchema' };

  const registry = createTenantModelRegistry({
    modelDefinitions: [
      {
        name: 'User',
        schema: userSchema,
      },
    ],
  });

  const tenantAConnection = createFakeConnection();
  const tenantBConnection = createFakeConnection();

  const tenantAModels = registry.getModels(tenantAConnection);
  const tenantBModels = registry.getModels(tenantBConnection);

  assert.notStrictEqual(
    tenantAModels.User,
    tenantBModels.User
  );

  assert.strictEqual(
    tenantAModels.User.connection,
    tenantAConnection
  );

  assert.strictEqual(
    tenantBModels.User.connection,
    tenantBConnection
  );
});

test('reuses registered models for the same tenant connection', () => {
  const registry = createTenantModelRegistry({
    modelDefinitions: [
      {
        name: 'User',
        schema: { name: 'UserSchema' },
      },
    ],
  });

  const connection = createFakeConnection();

  const firstResult = registry.getModels(connection);
  const secondResult = registry.getModels(connection);

  assert.strictEqual(firstResult, secondResult);
  assert.strictEqual(firstResult.User, secondResult.User);

  assert.equal(connection.registrations.length, 1);
});

test('reuses a model already registered on the connection', () => {
  const connection = createFakeConnection();

  const existingModel = connection.model(
    'User',
    { name: 'ExistingSchema' }
  );

  const registry = createTenantModelRegistry({
    modelDefinitions: [
      {
        name: 'User',
        schema: { name: 'NewSchema' },
      },
    ],
  });

  const models = registry.getModels(connection);

  assert.strictEqual(models.User, existingModel);
  assert.equal(connection.registrations.length, 1);
});

test('rejects an invalid tenant connection', () => {
  const registry = createTenantModelRegistry({
    modelDefinitions: [],
  });

  assert.throws(
    () => registry.getModels(null),
    /valid tenant database connection/
  );
});

test('rejects invalid model definitions', () => {
  const registry = createTenantModelRegistry({
    modelDefinitions: [
      {
        name: '',
        schema: {},
      },
    ],
  });

  const connection = createFakeConnection();

  assert.throws(
    () => registry.getModels(connection),
    /Each model definition requires a name and schema/
  );
});

test('requires model definitions to be an array', () => {
  assert.throws(
    () => createTenantModelRegistry({
      modelDefinitions: {},
    }),
    /Model definitions must be an array/
  );
});

test('registers real Mongoose models on separate connections', async (t) => {
  const schema = new mongoose.Schema({
    name: {
      type: String,
      required: true,
    },
  });

  const registry = createTenantModelRegistry({
    modelDefinitions: [
      {
        name: 'User',
        schema,
      },
    ],
  });

  const tenantAConnection = mongoose.createConnection();
  const tenantBConnection = mongoose.createConnection();

  t.after(async () => {
    await Promise.all([
      tenantAConnection.close(),
      tenantBConnection.close(),
    ]);
  });

  const tenantAModels = registry.getModels(tenantAConnection);
  const tenantBModels = registry.getModels(tenantBConnection);

  assert.notStrictEqual(
    tenantAModels.User,
    tenantBModels.User
  );

  assert.strictEqual(
    tenantAModels.User.db,
    tenantAConnection
  );

  assert.strictEqual(
    tenantBModels.User.db,
    tenantBConnection
  );

  assert.strictEqual(
    tenantAModels.User.schema,
    schema
  );
});

test('registers only one real Mongoose model per connection', async (t) => {
  const connection = mongoose.createConnection();

  t.after(async () => {
    await connection.close();
  });

  const registry = createTenantModelRegistry({
    modelDefinitions: [
      {
        name: 'User',
        schema: new mongoose.Schema({
          name: String,
        }),
      },
    ],
  });

  const first = registry.getModels(connection);
  const second = registry.getModels(connection);

  assert.strictEqual(first.User, second.User);
  assert.strictEqual(connection.modelNames().length, 1);
});
