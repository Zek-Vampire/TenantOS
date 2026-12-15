'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createServices } = require('../src/services');
const { ServiceError } = require('../src/utils/service-error');

const tenant = {
  id: 'tenant-1',
  slug: 'acme',
  name: 'Acme',
  status: 'active',
  _internal: { database: 'test_acme' },
};

test('composition delegates missing repository checks to service factories', () => {
  for (const repositories of [undefined, null, {}, { tenantRepository: { async findBySlug() {} } }]) {
    assert.throws(() => createServices(repositories), {
      name: 'ServiceError', code: 'SERVICE_CONFIGURATION_ERROR', statusCode: 500,
    });
  }
});

test('one verified lookup drives public configuration and preserves private connection data internally', async () => {
  const calls = [];
  const { tenantService, brandingService, tenantConfigService } = createServices({
    tenantRepository: {
      async findBySlug(slug) {
        calls.push(slug);
        return tenant;
      },
    },
    brandingRepository: {
      async findByTenantId(id) {
        calls.push(id);
        return null;
      },
    },
  });

  const config = await tenantConfigService.getPublicTenantConfig('acme');
  assert.deepEqual(calls, ['acme', 'tenant-1']);
  assert.deepEqual(config, {
    slug: 'acme',
    name: 'Acme',
    status: 'active',
    branding: await brandingService.getTenantBranding('acme'),
  });
  assert.deepEqual(await tenantService.getActiveTenant('acme'), tenant);
  assert.deepEqual(await tenantService.getPublicTenantContext('acme'), {
    slug: 'acme', name: 'Acme', status: 'active',
  });
});

test('invalid identities cannot reach branding through the composed services', async () => {
  let lookups = 0;
  let brandingQueries = 0;
  const { tenantConfigService } = createServices({
    tenantRepository: {
      async findBySlug() {
        lookups++;
        return tenant;
      },
    },
    brandingRepository: {
      async findByTenantId() {
        brandingQueries++;
        return null;
      },
    },
  });
  const getConfig = tenantConfigService.getPublicTenantConfig;
  await assert.rejects(getConfig({ ...tenant }), { code: 'INVALID_TENANT_SLUG' });
  assert.equal(lookups, 0);
  await assert.rejects(getConfig('another'), { code: 'INVALID_TENANT_RECORD' });
  assert.equal(brandingQueries, 0);
});

test('ServiceError keeps causes internal and serializes only the public message', () => {
  const cause = new Error('internal detail');
  const error = new ServiceError({
    code: 'FAILURE', message: cause.message, publicMessage: 'Unavailable', cause,
  });
  assert.equal(error.cause, cause);
  assert.equal(error.message, 'Unavailable');
  assert.equal(error.getPublicMessage(), 'Unavailable');
  assert.deepEqual(JSON.parse(JSON.stringify(error)), {
    success: false, error: { code: 'FAILURE', message: 'Unavailable' },
  });
});

test('production modules do not import test code or fixtures', () => {
  const src = join(__dirname, '../src');
  for (const file of readdirSync(src, { recursive: true })) {
    if (!file.endsWith('.js')) continue;
    const source = readFileSync(join(src, file), 'utf8');
    assert.doesNotMatch(source, /(?:require|import)\s*\(\s*['"`][^'"`]*(?:tests|fixtures)\//, file);
  }
});

test('identity and configuration share only verified public fields without a database assignment', async () => {
  const record = Object.freeze({
    id: 'tenant-1', _id: 'private', slug: 'acme', name: 'Acme', status: 'active',
    credentials: { password: 'private' }, plan: 'private', featureFlags: { private: true },
    toJSON() { throw new Error('Raw tenant must never be serialized'); },
  });
  const { tenantService, tenantConfigService } = createServices({
    tenantRepository: { async findBySlug() { return record; } },
    brandingRepository: { async findByTenantId() { return null; } },
  });
  const identity = await tenantService.getPublicTenantContext('acme');
  const { branding, ...configIdentity } = await tenantConfigService.getPublicTenantConfig('acme');
  assert.deepEqual(identity, { slug: 'acme', name: 'Acme', status: 'active' });
  assert.deepEqual(configIdentity, identity);
  assert.equal(branding.displayName, 'Acme');
  assert.notEqual(identity, record);
});

test('both public services reject invalid tenant identity before branding', async () => {
  let brandingQueries = 0;
  const cases = [
    ['bad.slug', tenant, 'INVALID_TENANT_SLUG', 400],
    ['acme', null, 'TENANT_NOT_FOUND', 404],
    ['acme', { ...tenant, status: 'suspended' }, 'TENANT_INACTIVE', 403],
    ['acme', { ...tenant, status: 'provisioning' }, 'TENANT_INACTIVE', 403],
    ['acme', { ...tenant, status: 'unknown' }, 'TENANT_INACTIVE', 403],
    ['acme', { ...tenant, status: undefined }, 'INVALID_TENANT_RECORD', 500],
    ['acme', { ...tenant, name: {} }, 'INVALID_TENANT_RECORD', 500],
    ['acme', undefined, 'INVALID_TENANT_RECORD', 500],
    ['acme', new Error('private'), 'TENANT_REPOSITORY_FAILURE', 503],
  ];
  for (const [slug, record, code, statusCode] of cases) {
    const { tenantService, tenantConfigService } = createServices({
      tenantRepository: {
        async findBySlug() {
          if (record instanceof Error) throw record;
          return record;
        },
      },
      brandingRepository: { async findByTenantId() { brandingQueries++; return null; } },
    });
    for (const lookup of [tenantService.getPublicTenantContext, tenantConfigService.getPublicTenantConfig]) {
      await assert.rejects(lookup(slug), { name: 'ServiceError', code, statusCode });
    }
  }
  assert.equal(brandingQueries, 0);
});
