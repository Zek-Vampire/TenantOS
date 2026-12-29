'use strict';

const mongoose = require('mongoose');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  membershipSchema,
} = require('../../src/models/membership.model');

const {
  sessionSchema,
} = require('../../src/models/session.model');

const {
  createTenantAuthModelRegistry,
} = require('../../src/models/tenant-auth-model-registry');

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

test('registers all five authentication and RBAC models', () => {
  const registry = createTenantAuthModelRegistry();
  const connection = createFakeConnection();

  const models = registry.getModels(connection);

  assert.ok(models.Membership);
  assert.ok(models.Session);

  assert.strictEqual(models.Membership.schema, membershipSchema);
  assert.strictEqual(models.Session.schema, sessionSchema);

  assert.deepEqual(
    connection.registrations,
    ['Membership', 'Session', 'Role', 'Permission', 'RolePermission']
  );
});

test('registers separate auth models for different tenant connections', () => {
  const registry = createTenantAuthModelRegistry();

  const tenantAConnection = createFakeConnection();
  const tenantBConnection = createFakeConnection();

  const tenantAModels = registry.getModels(tenantAConnection);
  const tenantBModels = registry.getModels(tenantBConnection);

  assert.notStrictEqual(
    tenantAModels.Membership,
    tenantBModels.Membership
  );

  assert.notStrictEqual(
    tenantAModels.Session,
    tenantBModels.Session
  );

  assert.strictEqual(
    tenantAModels.Membership.connection,
    tenantAConnection
  );

  assert.strictEqual(
    tenantAModels.Session.connection,
    tenantAConnection
  );

  assert.strictEqual(
    tenantBModels.Membership.connection,
    tenantBConnection
  );

  assert.strictEqual(
    tenantBModels.Session.connection,
    tenantBConnection
  );
});

test('reuses auth models for the same tenant connection', () => {
  const registry = createTenantAuthModelRegistry();
  const connection = createFakeConnection();

  const first = registry.getModels(connection);
  const second = registry.getModels(connection);

  assert.strictEqual(first, second);
  assert.strictEqual(first.Membership, second.Membership);
  assert.strictEqual(first.Session, second.Session);

  assert.equal(connection.registrations.length, 5);
});

test('reuses auth models already registered on the connection', () => {
  const connection = createFakeConnection();

  const existingMembership = connection.model(
    'Membership',
    { name: 'ExistingMembershipSchema' }
  );

  const existingSession = connection.model(
    'Session',
    { name: 'ExistingSessionSchema' }
  );

  const registry = createTenantAuthModelRegistry();
  const models = registry.getModels(connection);

  assert.strictEqual(models.Membership, existingMembership);
  assert.strictEqual(models.Session, existingSession);

  assert.equal(connection.registrations.length, 5);
});

test('rejects an invalid tenant connection', () => {
  const registry = createTenantAuthModelRegistry();

  assert.throws(
    () => registry.getModels(null),
    /valid tenant database connection/
  );
});

test('registers real Mongoose auth models on separate connections', async (t) => {
  const registry = createTenantAuthModelRegistry();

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
    tenantAModels.Membership,
    tenantBModels.Membership
  );

  assert.notStrictEqual(
    tenantAModels.Session,
    tenantBModels.Session
  );

  assert.strictEqual(
    tenantAModels.Membership.db,
    tenantAConnection
  );

  assert.strictEqual(
    tenantAModels.Session.db,
    tenantAConnection
  );

  assert.strictEqual(
    tenantBModels.Membership.db,
    tenantBConnection
  );

  assert.strictEqual(
    tenantBModels.Session.db,
    tenantBConnection
  );

  assert.strictEqual(
    tenantAModels.Membership.schema,
    membershipSchema
  );

  assert.strictEqual(
    tenantAModels.Session.schema,
    sessionSchema
  );
});

test('registers exactly five real Mongoose models per tenant connection', async (t) => {
  const connection = mongoose.createConnection();

  t.after(async () => {
    await connection.close();
  });

  const registry = createTenantAuthModelRegistry();

  const first = registry.getModels(connection);
  const second = registry.getModels(connection);

  assert.strictEqual(first.Membership, second.Membership);
  assert.strictEqual(first.Session, second.Session);
  assert.deepEqual(
    connection.modelNames().sort(),
    ['Membership', 'Permission', 'Role', 'RolePermission', 'Session']
  );
});

test('RBAC models are tenant-local and reused within one connection', async (t) => {
  const registry = createTenantAuthModelRegistry();

  const tenantA = mongoose.createConnection();
  const tenantB = mongoose.createConnection();

  t.after(async () => {
    await Promise.all([
      tenantA.close(),
      tenantB.close(),
    ]);
  });

  const first = registry.getModels(tenantA);
  const repeated = registry.getModels(tenantA);
  const second = registry.getModels(tenantB);

  assert.strictEqual(first, repeated);

  const names = [
    'Membership',
    'Session',
    'Role',
    'Permission',
    'RolePermission',
  ];

  for (const name of names) {
    assert.ok(first[name]);
    assert.ok(second[name]);

    assert.strictEqual(first[name], repeated[name]);
    assert.notStrictEqual(first[name], second[name]);

    assert.strictEqual(first[name].db, tenantA);
    assert.strictEqual(second[name].db, tenantB);
  }

  assert.deepEqual(
    tenantA.modelNames().sort(),
    [...names].sort()
  );

  assert.deepEqual(
    tenantB.modelNames().sort(),
    [...names].sort()
  );
});
