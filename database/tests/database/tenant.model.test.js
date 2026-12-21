'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  tenantSchema,
  createTenantModel,
} = require('../../src/models/tenant.model');

test('defines the expected Tenant fields', () => {
  const paths = tenantSchema.paths;

  assert.ok(paths.slug);
  assert.ok(paths.name);
  assert.ok(paths.status);
  assert.ok(paths.provisioningOperationId);
  assert.ok(paths['_internal.database']);

  assert.equal(paths.slug.options.required, true);
  assert.equal(paths.slug.options.immutable, true);
  assert.equal(paths.name.options.required, true);

  assert.deepEqual(
    paths.status.enumValues,
    ['active', 'suspended', 'provisioning']
  );

  assert.equal(
    paths.provisioningOperationId.options.immutable,
    true
  );

  assert.equal(
    paths.provisioningOperationId.options.required,
    undefined
  );

  assert.equal(paths['_internal.database'].options.select, false);
  assert.equal(paths['_internal.database'].options.trim, true);
});

test('trims whitespace from assigned tenant database names', () => {
  const Tenant = mongoose.model(
    'TenantDatabaseNormalizationTest',
    tenantSchema
  );

  try {
    const tenant = new Tenant({
      slug: 'normalization-test',
      name: 'Normalization Test',
      status: 'active',
      _internal: {
        database: ' tenantos_alpha ',
      },
    });

    assert.equal(
      tenant._internal.database,
      'tenantos_alpha'
    );
  } finally {
    mongoose.deleteModel('TenantDatabaseNormalizationTest');
  }
});

test('defines unique indexes on slug, provisioning operation ID and assigned tenant database', () => {
  const indexes = tenantSchema.indexes();

  const slugIndex = indexes.find(
    ([fields]) => fields.slug === 1
  );

  const operationIndex = indexes.find(
    ([fields]) => fields.provisioningOperationId === 1
  );

  const databaseIndex = indexes.find(
    ([fields]) => fields['_internal.database'] === 1
  );

  assert.ok(slugIndex);
  assert.equal(slugIndex[1].unique, true);

  assert.ok(operationIndex);
  assert.equal(operationIndex[1].unique, true);
  assert.deepEqual(
    operationIndex[1].partialFilterExpression,
    {
      provisioningOperationId: { $type: 'string' },
    }
  );

  assert.ok(databaseIndex);
  assert.equal(databaseIndex[1].unique, true);
  assert.deepEqual(
    databaseIndex[1].partialFilterExpression,
    {
      '_internal.database': { $type: 'string' },
    }
  );
});

test('uses timestamps and strict schema validation', () => {
  assert.equal(tenantSchema.options.timestamps, true);
  assert.equal(tenantSchema.options.versionKey, false);
  assert.equal(tenantSchema.options.strict, true);
});

test('registers Tenant on the master connection', () => {
  const connection = mongoose.createConnection();

  try {
    const Tenant = createTenantModel(connection);

    assert.equal(Tenant.modelName, 'Tenant');
    assert.strictEqual(Tenant.schema, tenantSchema);
    assert.strictEqual(connection.models.Tenant, Tenant);
  } finally {
    connection.destroy();
  }
});

test('reuses an existing Tenant model', () => {
  const connection = mongoose.createConnection();

  try {
    const first = createTenantModel(connection);
    const second = createTenantModel(connection);

    assert.strictEqual(first, second);
  } finally {
    connection.destroy();
  }
});

test('rejects an invalid master connection', () => {
  assert.throws(
    () => createTenantModel(null),
    {
      name: 'TypeError',
      message: 'A valid master database connection is required',
    }
  );
});

test('accepts a tenant associated with a provisioning operation', () => {
  const Tenant = mongoose.model(
    'TenantProvisioningOperationTest',
    tenantSchema
  );

  try {
    const tenant = new Tenant({
      slug: 'provisioning-test',
      name: 'Provisioning Test',
      provisioningOperationId: 'operation-001',
    });

    assert.equal(
      tenant.provisioningOperationId,
      'operation-001'
    );
  } finally {
    mongoose.deleteModel('TenantProvisioningOperationTest');
  }
});