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
    branding: await brandingService.getTenantBranding('acme'),
  });
  assert.deepEqual(await tenantService.getActiveTenant('acme'), tenant);
  assert.deepEqual(await tenantService.getPublicTenantContext('acme'), {
    slug: 'acme', name: 'Acme',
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
