
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  tenantSchema,
  createTenantModel,
  normalizeFrontendOrigin,
} = require('../../src/models/tenant.model');

test('defines the expected Tenant fields', () => {
  const paths = tenantSchema.paths;

  assert.ok(paths.slug);
  assert.ok(paths.name);
  assert.ok(paths.frontendOrigin);
  assert.ok(paths.status);
  assert.ok(paths.provisioningOperationId);
  assert.ok(paths['_internal.database']);

  assert.equal(paths.slug.options.required, true);
  assert.equal(paths.slug.options.immutable, true);
  assert.equal(paths.name.options.required, true);
  assert.equal(paths.frontendOrigin.options.required, false);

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

test('normalizes valid frontend origins', () => {
  assert.equal(
    normalizeFrontendOrigin(' HTTPS://ACME.EXAMPLE.COM/ '),
    'https://acme.example.com'
  );

  assert.equal(
    normalizeFrontendOrigin('http://localhost:5173/'),
    'http://localhost:5173'
  );

  assert.equal(
    normalizeFrontendOrigin('https://portal.example.com'),
    'https://portal.example.com'
  );
});

test('returns null for invalid frontend origins', () => {
  const invalidOrigins = [
    '',
    '   ',
    'not-a-url',
    'ftp://acme.example.com',
    'https://user:password@acme.example.com',
    'https://@acme.example.com',
    'https://:@acme.example.com',
    'https://acme.example.com/dashboard',
    'https://acme.example.com/?tenant=alpha',
    'https://acme.example.com/#section',
    'https://*.example.com',
    'https://acme.*.com',
  ];

  for (const origin of invalidOrigins) {
    assert.equal(
      normalizeFrontendOrigin(origin),
      null,
      `Expected ${origin} to be rejected`
    );
  }
});

test('normalizes a frontend origin when assigning it to a Tenant', () => {
  const Tenant = mongoose.model(
    'TenantFrontendOriginNormalizationTest',
    tenantSchema
  );

  try {
    const tenant = new Tenant({
      slug: 'frontend-origin-test',
      name: 'Frontend Origin Test',
      frontendOrigin: ' HTTPS://ACME.EXAMPLE.COM/ ',
    });

    assert.equal(
      tenant.frontendOrigin,
      'https://acme.example.com'
    );

    assert.equal(tenant.validateSync(), undefined);
  } finally {
    mongoose.deleteModel('TenantFrontendOriginNormalizationTest');
  }
});

test('rejects invalid frontend origins during schema validation', () => {
  const Tenant = mongoose.model(
    'TenantFrontendOriginValidationTest',
    tenantSchema
  );

  try {
    const invalidOrigins = [
      'ftp://acme.example.com',
      'https://acme.example.com/dashboard',
      'https://user:password@acme.example.com',
      'https://@acme.example.com',
      'https://:@acme.example.com',
      'https://acme.example.com/?tenant=alpha',
      'https://*.example.com',
    ];

    for (const frontendOrigin of invalidOrigins) {
      const tenant = new Tenant({
        slug: 'frontend-origin-invalid',
        name: 'Frontend Origin Invalid',
        frontendOrigin,
      });

      const error = tenant.validateSync();

      assert.ok(
        error,
        `Expected ${frontendOrigin} to fail validation`
      );

      assert.ok(error.errors.frontendOrigin);
    }
  } finally {
    mongoose.deleteModel('TenantFrontendOriginValidationTest');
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
