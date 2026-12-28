
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantBrandingRepository,
} = require('../../src/repositories/tenant-branding.repository');

function createTenantBrandingModelMock(
  result,
  expectedTenantId = 'tenant-acme-001'
) {
  return {
    findOne(query) {
      assert.deepEqual(query, { tenantId: expectedTenantId });

      return {
        lean() {
          return Promise.resolve(result);
        },
      };
    },
  };
}

test('findByTenantId returns branding for the requested tenant', async () => {
  const TenantBranding = createTenantBrandingModelMock({
    tenantId: 'tenant-acme-001',
    branding: {
      displayName: 'Acme Corporation',
      primaryColor: '#4F46E5',
      secondaryColor: '#0EA5E9',
      logoUrl: 'https://example.com/logo.png',
      supportEmail: 'support@example.com',
    },
  });

  const repository = createTenantBrandingRepository({ TenantBranding });
  const result = await repository.findByTenantId('tenant-acme-001');

  assert.deepEqual(result, {
    tenantId: 'tenant-acme-001',
    branding: {
      displayName: 'Acme Corporation',
      primaryColor: '#4F46E5',
      secondaryColor: '#0EA5E9',
      logoUrl: 'https://example.com/logo.png',
      supportEmail: 'support@example.com',
    },
  });
});

test('findByTenantId returns null when branding does not exist', async () => {
  const TenantBranding = createTenantBrandingModelMock(null);
  const repository = createTenantBrandingRepository({ TenantBranding });

  const result = await repository.findByTenantId('tenant-acme-001');

  assert.equal(result, null);
});

test('findByTenantId rejects an empty tenant ID', async () => {
  const TenantBranding = {
    findOne() {
      assert.fail('Database query should not execute');
    },
  };

  const repository = createTenantBrandingRepository({ TenantBranding });

  await assert.rejects(
    repository.findByTenantId(''),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});

test('findByTenantId rejects a whitespace-only tenant ID', async () => {
  const TenantBranding = {
    findOne() {
      assert.fail('Database query should not execute');
    },
  };

  const repository = createTenantBrandingRepository({ TenantBranding });

  await assert.rejects(
    repository.findByTenantId('   '),
    {
      name: 'TypeError',
      message: 'A valid tenant ID is required',
    }
  );
});

test('repository rejects an invalid model dependency', () => {
  assert.throws(
    () => createTenantBrandingRepository({ TenantBranding: null }),
    {
      name: 'TypeError',
      message: 'A valid TenantBranding model is required',
    }
  );
});

test('findByTenantId propagates database errors', async () => {
  const databaseError = new Error('MongoDB query failed');

  const TenantBranding = {
    findOne() {
      return {
        lean() {
          return Promise.reject(databaseError);
        },
      };
    },
  };

  const repository = createTenantBrandingRepository({ TenantBranding });

  await assert.rejects(
    repository.findByTenantId('tenant-acme-001'),
    (error) => error === databaseError
  );
});

test('findByTenantId returns only the five permitted branding fields', async () => {
  const TenantBranding = createTenantBrandingModelMock({
    tenantId: 'tenant-acme-001',
    branding: {
      displayName: 'Acme',
      primaryColor: '#4F46E5',
      secondaryColor: '#0EA5E9',
      logoUrl: '',
      supportEmail: '',
      secret: 'should-not-be-returned',
    },
    internal: {
      database: 'private_database',
    },
  });

  const repository = createTenantBrandingRepository({ TenantBranding });
  const result = await repository.findByTenantId('tenant-acme-001');

  assert.deepEqual(Object.keys(result), ['tenantId', 'branding']);
  assert.deepEqual(Object.keys(result.branding), [
    'displayName',
    'primaryColor',
    'secondaryColor',
    'logoUrl',
    'supportEmail',
  ]);

  assert.equal(result.branding.secret, undefined);
  assert.equal(result.internal, undefined);
});

test('findByTenantId trims the requested tenant ID before querying', async () => {
  const TenantBranding = createTenantBrandingModelMock({
    tenantId: 'tenant-acme-001',
    branding: {
      displayName: 'Acme',
      primaryColor: '#4F46E5',
      secondaryColor: '#0EA5E9',
      logoUrl: '',
      supportEmail: '',
    },
  });

  const repository = createTenantBrandingRepository({ TenantBranding });
  const result = await repository.findByTenantId(' tenant-acme-001 ');

  assert.equal(result.tenantId, 'tenant-acme-001');
});

test('findByTenantId preserves a missing tenant ID instead of converting it to a string', async () => {
  const TenantBranding = createTenantBrandingModelMock({
    branding: {
      displayName: 'Acme',
      primaryColor: '#4F46E5',
      secondaryColor: '#0EA5E9',
      logoUrl: '',
      supportEmail: '',
    },
  });

  const repository = createTenantBrandingRepository({ TenantBranding });
  const result = await repository.findByTenantId('tenant-acme-001');

  assert.equal(result.tenantId, undefined);
  assert.notEqual(result.tenantId, 'undefined');
});

test('findByTenantId rejects a record belonging to another tenant', async () => {
  const TenantBranding = createTenantBrandingModelMock({
    tenantId: 'tenant-other-001',
    branding: {
      displayName: 'Other Corporation',
      primaryColor: '#4F46E5',
      secondaryColor: '#0EA5E9',
      logoUrl: '',
      supportEmail: '',
    },
  });

  const repository = createTenantBrandingRepository({ TenantBranding });

  await assert.rejects(
    repository.findByTenantId('tenant-acme-001'),
    error => error.code === 'INVALID_TENANT_BRANDING_RECORD'
  );
});
