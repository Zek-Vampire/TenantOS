
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const database = require('../../src');

const expectedFunctions = [
  'createBillingStore',
  'createBillingPersistence',
  'createBillingTenantModelRegistry',
  'createTenantBillingModelRegistry',
  'createCompositeTenantModelRegistry',
  'createMasterTransactionRunner',
  'createRecoveryCredentialModel',
  'createRecoveryCredentialRepository',
  'createGenerationAuthRepository',
  'findAuthenticationIdentity',
  'createSecurityAuditEventModel',
  'createSecurityAuditRepository',
  'createSecurityPersistenceProvider',
  'connectMasterDatabase',
  'getMasterConnection',
  'closeMasterDatabase',
  'createMasterDatabaseProvider',
  'createTenantConnectionManager',
  'createTenantDatabaseProvider',
  'withRegistration',
  'createTenantModel',
  'createTenantBrandingModel',
  'createUserModel',
  'createIdentityModel',
  'createProvisioningIdempotencyModel',
  'createProvisioningIdempotencyRepository',
  'createProvisioningOperationModel',
  'createMembershipModel',
  'createSessionModel',
  'createTenantModelRegistry',
  'createTenantAuthModelRegistry',
  'createTenantRepository',
  'createTenantBrandingRepository',
  'createUserRepository',
  'createIdentityRepository',
  'createProvisioningOperationRepository',
  'createMembershipRepository',
  'createSessionRepository',
  'createRoleModel',
  'createPermissionModel',
  'createRolePermissionModel',
  'createRoleRepository',
  'createPermissionRepository',
  'createRolePermissionRepository',
  'initializeTenantRbac',
];

const expectedExports = [
  ...expectedFunctions,
  'authModelDefinitions',
  'billingModelDefinitions',
];

test('exports every public database function', () => {
  for (const exportName of expectedFunctions) {
    assert.equal(
      typeof database[exportName],
      'function',
      `${exportName} must be exported as a function`
    );
  }
});

test('exports exactly the expected public API', () => {
  assert.deepEqual(
    Object.keys(database).sort(),
    [...expectedExports].sort()
  );
});

test('exports all five authentication and RBAC model definitions', () => {
  assert.equal(Array.isArray(database.authModelDefinitions), true);

  assert.deepEqual(
    database.authModelDefinitions.map(({ name }) => name),
    ['Membership', 'Session', 'Role', 'Permission', 'RolePermission']
  );

  for (const definition of database.authModelDefinitions) {
    assert.ok(definition.schema instanceof mongoose.Schema);
  }
});

test('auth model definitions reuse the existing model schemas', () => {
  const membership = require('../../src/models/membership.model');
  const session = require('../../src/models/session.model');

  assert.equal(
    database.authModelDefinitions[0].schema,
    membership.membershipSchema
  );

  assert.equal(
    database.authModelDefinitions[1].schema,
    session.sessionSchema
  );
});

test('RBAC model definitions reuse the canonical schemas', () => {
  const expected = {
    Role: require('../../src/models/role.model').roleSchema,
    Permission:
      require('../../src/models/permission.model').permissionSchema,
    RolePermission:
      require('../../src/models/role-permission.model')
        .rolePermissionSchema,
  };

  for (const [name, schema] of Object.entries(expected)) {
    assert.ok(schema instanceof mongoose.Schema);

    const definition = database.authModelDefinitions.find(
      (entry) => entry.name === name
    );

    assert.ok(definition);
    assert.strictEqual(definition.schema, schema);
  }
});

test('exports all eight billing model definitions separately', () => {
  assert.equal(
    Array.isArray(database.billingModelDefinitions),
    true
  );

  assert.deepEqual(
    database.billingModelDefinitions.map(
      ({ name }) => name
    ),
    [
      'BillingAccountState',
      'Subscription',
      'SubscriptionPeriod',
      'UsageRecord',
      'UsageBatch',
      'WebhookEvent',
      'Invoice',
      'Payment',
    ]
  );

  for (const definition of database.billingModelDefinitions) {
    assert.ok(
      definition.schema instanceof mongoose.Schema
    );
  }
});

test('billing registry composition retains existing authentication models', async () => {
  const connection = mongoose.createConnection();

  try {
    const registry =
      database.createBillingTenantModelRegistry();

    const models = registry.getModels(connection);

    assert.equal(Object.keys(models).length, 13);

    for (const definition of [
      ...database.authModelDefinitions,
      ...database.billingModelDefinitions,
    ]) {
      assert.equal(
        models[definition.name].schema,
        definition.schema
      );

      assert.equal(
        models[definition.name].db,
        connection
      );
    }
  } finally {
    await connection.destroy();
  }
});

test('composite registry rejects duplicate model definitions', async () => {
  const connection = mongoose.createConnection();

  try {
    const existing =
      database.createTenantAuthModelRegistry();

    const composite =
      database.createCompositeTenantModelRegistry({
        registries: [
          existing,
          existing,
        ],
      });

    assert.throws(
      () => composite.getModels(connection),
      /Duplicate tenant model/
    );
  } finally {
    await connection.destroy();
  }
});
