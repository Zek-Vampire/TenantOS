'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTenantConfigService } = require('../src/modules/tenant/tenant-config.service');
const { ServiceError } = require('../src/utils/service-error');

function buildConfigService({ tenantService, brandingService }) {
  return createTenantConfigService({ tenantService, brandingService });
}

function stubTenantService(records) {
  const lookup = async (slug) => {
    const record = records[slug];
    if (!record) {
      throw new ServiceError({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant not found',
        statusCode: 404,
      });
    }
    return record;
  };
  return {
    getActiveTenant: lookup,
    getPublicTenantContext: async (slug) => {
      const record = records[slug];
      if (!record) {
        throw new ServiceError({
          code: 'TENANT_NOT_FOUND',
          message: 'Tenant not found',
          statusCode: 404,
        });
      }
      return { slug: record.slug, name: record.name, status: record.status };
    },
  };
}

function stubBrandingService(behavior) {
  return {
    getBrandingForVerifiedTenant: async (record) => behavior(record),
  };
}

// --- 1 & 10. Successful complete tenant configuration; identity/branding association ---

test('successful complete tenant configuration', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: 'https://assets.example.com/acme-logo.svg',
    supportEmail: 'support@acme.example',
  }));

  const service = buildConfigService({ tenantService, brandingService });
  const config = await service.getPublicTenantConfig('acme-corp');

  assert.deepStrictEqual(config, {
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
    branding: {
      displayName: 'Acme',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'https://assets.example.com/acme-logo.svg',
      supportEmail: 'support@acme.example',
    },
  });
});

// --- 2. Correct frontend-compatible branding structure ---

test('correct frontend-compatible branding structure', async () => {
  const tenantService = stubTenantService({
    'globex': {
      id: 'tenant-globex-002',
      slug: 'globex',
      name: 'Globex Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Globex',
    primaryColor: '#059669',
    secondaryColor: '#10B981',
    logoUrl: '',
    supportEmail: 'billing@globex.example',
  }));

  const service = buildConfigService({ tenantService, brandingService });
  const config = await service.getPublicTenantConfig('globex');

  assert.deepStrictEqual(Object.keys(config).sort(), ['branding', 'name', 'slug', 'status']);
  assert.deepStrictEqual(Object.keys(config.branding).sort(), [
    'displayName',
    'logoUrl',
    'primaryColor',
    'secondaryColor',
    'supportEmail',
  ]);
  assert.strictEqual(typeof config.branding.primaryColor, 'string');
  assert.strictEqual(typeof config.branding.secondaryColor, 'string');
  assert.strictEqual(typeof config.branding.logoUrl, 'string');
  assert.strictEqual(typeof config.branding.supportEmail, 'string');
  assert.strictEqual(typeof config.branding.displayName, 'string');
});

// --- 3. Correct defaults for an active tenant without custom branding ---

test('correct defaults for an active tenant without custom branding', async () => {
  const tenantService = stubTenantService({
    'hooli': {
      id: 'tenant-hooli-004',
      slug: 'hooli',
      name: 'Hooli',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Hooli',
    primaryColor: '#4F46E5',
    secondaryColor: '#0EA5E9',
    logoUrl: '',
    supportEmail: '',
  }));

  const service = buildConfigService({ tenantService, brandingService });
  const config = await service.getPublicTenantConfig('hooli');

  assert.strictEqual(config.slug, 'hooli');
  assert.strictEqual(config.name, 'Hooli');
  assert.strictEqual(config.branding.logoUrl, '');
  assert.strictEqual(config.branding.supportEmail, '');
  assert.strictEqual(config.branding.primaryColor, '#4F46E5');
  assert.strictEqual(config.branding.secondaryColor, '#0EA5E9');
});

// --- 4 & 5. Unknown / inactive tenant rejection ---

test('unknown tenant rejection', async () => {
  const tenantService = stubTenantService({});
  const brandingService = stubBrandingService(async () => ({}));
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('unknown'),
    (err) => err.code === 'TENANT_NOT_FOUND' && err.statusCode === 404
  );
});

test('inactive tenant rejection', async () => {
  const tenantService = stubTenantService({});
  tenantService.getActiveTenant = async () => {
    throw new ServiceError({
      code: 'TENANT_INACTIVE',
      message: 'Tenant is not active',
      statusCode: 403,
    });
  };
  const brandingService = stubBrandingService(async () => ({}));
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('inactive'),
    (err) => err.code === 'TENANT_INACTIVE' && err.statusCode === 403
  );
});

// --- 6. Repository failure propagation ---

test('repository failure propagation', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => {
    throw new ServiceError({
      code: 'BRANDING_REPOSITORY_FAILURE',
      message: 'Unable to retrieve tenant branding',
      statusCode: 503,
    });
  });
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'BRANDING_REPOSITORY_FAILURE' && err.statusCode === 503
  );
});

// --- 7 & 8. No private tenant information / branding metadata in output ---

test('no private tenant information in output', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
      _internal: { database: 'db_acme', credentials: 'secret' },
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  const config = await service.getPublicTenantConfig('acme-corp');
  assert.strictEqual(config.id, undefined);
  assert.strictEqual(config._internal, undefined);
  assert.deepStrictEqual(Object.keys(config), ['slug', 'name', 'status', 'branding']);
});

test('no private branding metadata in output', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
    _internal: { database: 'db_branding' },
  }));
  const service = buildConfigService({ tenantService, brandingService });

  const config = await service.getPublicTenantConfig('acme-corp');
  assert.strictEqual(config.branding._internal, undefined);
  assert.deepStrictEqual(Object.keys(config.branding), [
    'displayName',
    'primaryColor',
    'secondaryColor',
    'logoUrl',
    'supportEmail',
  ]);
});

// --- 9. No fabricated plans or feature flags ---

test('no fabricated plans or feature flags', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  const config = await service.getPublicTenantConfig('acme-corp');
  assert.strictEqual(config.plan, undefined);
  assert.strictEqual(config.featureFlags, undefined);
  assert.strictEqual(config.billing, undefined);
  assert.strictEqual(config.subscription, undefined);
  assert.strictEqual(config.usage, undefined);
});

// --- 11. Invalid dependencies ---

test('invalid dependencies', () => {
  assert.throws(() => createTenantConfigService({}), ServiceError);
  assert.throws(() => createTenantConfigService({ tenantService: {} }), ServiceError);
  assert.throws(() => createTenantConfigService({ brandingService: {} }), ServiceError);
  assert.throws(() => createTenantConfigService(null), ServiceError);
});

// --- 12 & 13. Concurrent requests; no shared mutable state ---

test('concurrent requests for two different tenants remain independent', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
    'globex': {
      id: 'tenant-globex-002',
      slug: 'globex',
      name: 'Globex Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async (record) => ({
    displayName: record.name === 'Acme Corporation' ? 'Acme' : 'Globex',
    primaryColor: record.name === 'Acme Corporation' ? '#2563EB' : '#059669',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));

  const service = buildConfigService({ tenantService, brandingService });

  const [acme, globex] = await Promise.all([
    service.getPublicTenantConfig('acme-corp'),
    service.getPublicTenantConfig('globex'),
  ]);

  assert.strictEqual(acme.slug, 'acme-corp');
  assert.strictEqual(acme.branding.displayName, 'Acme');
  assert.strictEqual(acme.branding.primaryColor, '#2563EB');
  assert.strictEqual(globex.slug, 'globex');
  assert.strictEqual(globex.branding.displayName, 'Globex');
  assert.strictEqual(globex.branding.primaryColor, '#059669');
});

test('no shared mutable state between responses', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  const a = await service.getPublicTenantConfig('acme-corp');
  const b = await service.getPublicTenantConfig('acme-corp');

  assert.notStrictEqual(a, b);
  assert.notStrictEqual(a.branding, b.branding);
  assert.deepStrictEqual(a, b);

  // Mutating one response must not affect the other.
  a.branding.displayName = 'Mutated';
  assert.strictEqual(b.branding.displayName, 'Acme');
});

// --- 14. No unnecessary duplicate tenant lookups ---

test('no unnecessary duplicate tenant lookups during configuration assembly', async () => {
  let lookupCount = 0;
  const tenantService = {
    getActiveTenant: async (slug) => {
      lookupCount += 1;
      return {
        id: 'tenant-acme-001',
        slug: 'acme-corp',
        name: 'Acme Corporation',
        status: 'active',
      };
    },
    getPublicTenantContext: async () => ({ slug: 'acme-corp', name: 'Acme Corporation', status: 'active' }),
  };
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  await service.getPublicTenantConfig('acme-corp');
  assert.strictEqual(lookupCount, 1);
});

// --- Correction 6: public configuration fail-closed regressions ---

test('null branding dependency result is rejected', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => null);
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('undefined branding dependency result is rejected', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => undefined);
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('empty branding object is rejected', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({}));
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('missing required branding property is rejected', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('invalid primary colour is rejected', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: 'not a color',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('invalid secondary colour is rejected', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: 'rgb(10,20,30)',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('malformed logo URL is rejected', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: 'javascript:alert(1)',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('invalid support email is rejected', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: 'not-an-email',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('object-valued branding property is rejected', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: { _secret: 'private' },
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  await assert.rejects(
    () => service.getPublicTenantConfig('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('valid branding containing extra private metadata is filtered', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: 'support@acme.example',
    _internal: { database: 'db_branding' },
    credentials: 'do-not-expose',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  const config = await service.getPublicTenantConfig('acme-corp');
  assert.deepStrictEqual(Object.keys(config.branding).sort(), [
    'displayName',
    'logoUrl',
    'primaryColor',
    'secondaryColor',
    'supportEmail',
  ]);
  assert.strictEqual(config.branding._internal, undefined);
  assert.strictEqual(config.branding.credentials, undefined);
});

test('successful configuration with tenant service exposing only getActiveTenant', async () => {
  const tenantService = {
    getActiveTenant: async (slug) => {
      if (slug !== 'acme-corp') {
        throw new ServiceError({
          code: 'TENANT_NOT_FOUND',
          message: 'Tenant not found',
          statusCode: 404,
        });
      }
      return {
        id: 'tenant-acme-001',
        slug: 'acme-corp',
        name: 'Acme Corporation',
        status: 'active',
      };
    },
  };
  const brandingService = stubBrandingService(async () => ({
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  const config = await service.getPublicTenantConfig('acme-corp');
  assert.strictEqual(config.slug, 'acme-corp');
  assert.strictEqual(config.name, 'Acme Corporation');
  assert.strictEqual(config.branding.displayName, 'Acme');
});

test('continued correct configuration for Acme and Globex', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
    'globex': {
      id: 'tenant-globex-002',
      slug: 'globex',
      name: 'Globex Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async (record) => ({
    displayName:
      record.name === 'Acme Corporation' ? 'Acme' : 'Globex',
    primaryColor:
      record.name === 'Acme Corporation' ? '#2563EB' : '#059669',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  const [acme, globex] = await Promise.all([
    service.getPublicTenantConfig('acme-corp'),
    service.getPublicTenantConfig('globex'),
  ]);

  assert.strictEqual(acme.slug, 'acme-corp');
  assert.strictEqual(acme.name, 'Acme Corporation');
  assert.strictEqual(acme.branding.displayName, 'Acme');
  assert.strictEqual(acme.branding.primaryColor, '#2563EB');
  assert.strictEqual(globex.slug, 'globex');
  assert.strictEqual(globex.name, 'Globex Corporation');
  assert.strictEqual(globex.branding.displayName, 'Globex');
  assert.strictEqual(globex.branding.primaryColor, '#059669');
  assert.notStrictEqual(acme.branding.primaryColor, globex.branding.primaryColor);
});

test('continued concurrent-request independence', async () => {
  const tenantService = stubTenantService({
    'acme-corp': {
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    },
    'globex': {
      id: 'tenant-globex-002',
      slug: 'globex',
      name: 'Globex Corporation',
      status: 'active',
    },
  });
  const brandingService = stubBrandingService(async (record) => ({
    displayName: record.name,
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: '',
    supportEmail: '',
  }));
  const service = buildConfigService({ tenantService, brandingService });

  const results = await Promise.all([
    service.getPublicTenantConfig('acme-corp'),
    service.getPublicTenantConfig('globex'),
    service.getPublicTenantConfig('acme-corp'),
  ]);

  assert.strictEqual(results[0].slug, 'acme-corp');
  assert.strictEqual(results[1].slug, 'globex');
  assert.strictEqual(results[2].slug, 'acme-corp');
  assert.notStrictEqual(results[0], results[2]);
  assert.notStrictEqual(results[0].branding, results[2].branding);
});

