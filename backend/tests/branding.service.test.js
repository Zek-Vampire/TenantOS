'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createBrandingService } = require('../src/modules/tenant/branding.service');
const { createBrandingRepositoryMock } = require('./fixtures/branding.repository.mock');
const { ServiceError } = require('../src/utils/service-error');

function buildBrandingService({ tenantService, repository: brandingRepository }) {
  return createBrandingService({ tenantService, brandingRepository });
}

function stubTenantService(behavior) {
  return {
    getActiveTenant: async (slug) => behavior(slug),
    getPublicTenantContext: async () => ({}),
  };
}

// --- 1. Successful custom branding retrieval ---

test('successful custom branding retrieval', async () => {
  const repository = createBrandingRepositoryMock();
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  const branding = await service.getTenantBranding('acme-corp');

  assert.deepStrictEqual(branding, {
    displayName: 'Acme',
    primaryColor: '#2563EB',
    secondaryColor: '#60A5FA',
    logoUrl: 'https://assets.example.com/acme-logo.svg',
    supportEmail: 'support@acme.example',
  });
});

// --- 2. Correct tenant ID passed to the repository ---

test('correct tenant ID passed to the repository', async () => {
  const repository = createBrandingRepositoryMock();
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-globex-002',
    slug: 'globex',
    name: 'Globex Corporation',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  await service.getTenantBranding('globex');

  assert.deepStrictEqual(repository.getQueriedTenantIds(), ['tenant-globex-002']);
});

// --- 3. Successful default branding for an active tenant ---

test('successful default branding for an active tenant without custom branding', async () => {
  const repository = createBrandingRepositoryMock();
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-hooli-004',
    slug: 'hooli',
    name: 'Hooli',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  const branding = await service.getTenantBranding('hooli');

  assert.deepStrictEqual(branding, {
    displayName: 'Hooli',
    primaryColor: '#4F46E5',
    secondaryColor: '#0EA5E9',
    logoUrl: '',
    supportEmail: '',
  });
});

// --- 4, 5, 6. Unknown / suspended / provisioning tenant rejection ---

test('unknown tenant rejection', async () => {
  const repository = createBrandingRepositoryMock();
  const tenantService = stubTenantService(async () => {
    throw new ServiceError({
      code: 'TENANT_NOT_FOUND',
      message: 'Tenant not found',
      statusCode: 404,
    });
  });

  const service = buildBrandingService({ tenantService, repository });
  await assert.rejects(
    () => service.getTenantBranding('unknown'),
    (err) => err.code === 'TENANT_NOT_FOUND' && err.statusCode === 404
  );

  // No branding repository query for unknown tenants.
  assert.deepStrictEqual(repository.getQueriedTenantIds(), []);
});

test('suspended tenant rejection', async () => {
  const repository = createBrandingRepositoryMock();
  const tenantService = stubTenantService(async () => {
    throw new ServiceError({
      code: 'TENANT_INACTIVE',
      message: 'Tenant is not active',
      statusCode: 403,
    });
  });

  const service = buildBrandingService({ tenantService, repository });
  await assert.rejects(
    () => service.getTenantBranding('initech'),
    (err) => err.code === 'TENANT_INACTIVE' && err.statusCode === 403
  );

  assert.deepStrictEqual(repository.getQueriedTenantIds(), []);
});

test('provisioning tenant rejection', async () => {
  const repository = createBrandingRepositoryMock();
  const tenantService = stubTenantService(async () => {
    throw new ServiceError({
      code: 'TENANT_INACTIVE',
      message: 'Tenant is not active',
      statusCode: 403,
    });
  });

  const service = buildBrandingService({ tenantService, repository });
  await assert.rejects(
    () => service.getTenantBranding('hooli-prov'),
    (err) => err.code === 'TENANT_INACTIVE' && err.statusCode === 403
  );

  assert.deepStrictEqual(repository.getQueriedTenantIds(), []);
});

// --- 7 & 8. Repository failure sanitization ---

test('repository failure sanitization', async () => {
  const repository = createBrandingRepositoryMock({ failOn: true });
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  await assert.rejects(
    () => service.getTenantBranding('acme-corp'),
    (err) => {
      assert.ok(err instanceof ServiceError);
      assert.strictEqual(err.code, 'BRANDING_REPOSITORY_FAILURE');
      assert.strictEqual(err.statusCode, 503);
      assert.strictEqual(err.getPublicMessage(), 'Unable to retrieve tenant branding');
      assert.ok(err.cause instanceof Error);
      assert.ok(!err.getPublicMessage().includes('simulated branding repository failure'));
      return true;
    }
  );
});

test('repository-thrown ServiceError sanitization', async () => {
  const sensitiveError = new ServiceError({
    code: 'DB_CONNECTION_ERROR',
    message: 'Connection failed: postgres://admin:secret@db-host:5432/branding',
    statusCode: 500,
  });

  const repository = createBrandingRepositoryMock();
  repository.findByTenantId = async () => {
    throw sensitiveError;
  };

  const tenantService = stubTenantService(async () => ({
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  await assert.rejects(
    () => service.getTenantBranding('acme-corp'),
    (err) => {
      assert.strictEqual(err.code, 'BRANDING_REPOSITORY_FAILURE');
      assert.strictEqual(err.statusCode, 503);
      assert.strictEqual(err.message, 'Unable to retrieve tenant branding');
      assert.ok(err.cause instanceof ServiceError);
      assert.strictEqual(err.cause.code, 'DB_CONNECTION_ERROR');
      assert.ok(!err.getPublicMessage().includes('postgres://'));
      assert.ok(!err.getPublicMessage().includes('secret'));
      return true;
    }
  );
});

// --- 9. Undefined repository result rejection ---

test('undefined repository result rejection', async () => {
  const repository = {
    findByTenantId: async () => undefined,
  };
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  await assert.rejects(
    () => service.getTenantBranding('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

// --- 10. Malformed branding record rejection ---

test('malformed branding record rejection', async () => {
  const repository = createBrandingRepositoryMock({
    brandingByTenantId: {
      'tenant-acme-001': {
        tenantId: 'tenant-acme-001',
        branding: {
          displayName: '',
          primaryColor: '#2563EB',
          secondaryColor: '#60A5FA',
          logoUrl: '',
          supportEmail: '',
        },
      },
    },
  });
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  await assert.rejects(
    () => service.getTenantBranding('acme-corp'),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

// --- 11. Mismatched tenant ownership rejection ---

test('mismatched tenant ownership rejection', async () => {
  const repository = createBrandingRepositoryMock({
    brandingByTenantId: {
      'tenant-globex-002': {
        tenantId: 'tenant-acme-001', // deliberately does not match queried id
        branding: {
          displayName: 'Stolen',
          primaryColor: '#DC2626',
          secondaryColor: '#F87171',
          logoUrl: '',
          supportEmail: '',
        },
      },
    },
  });
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-globex-002',
    slug: 'globex',
    name: 'Globex Corporation',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  await assert.rejects(
    () => service.getTenantBranding('globex'),
    (err) => err.code === 'BRANDING_TENANT_MISMATCH' && err.statusCode === 500
  );
});

// --- 12 & 13. Missing / invalid dependency rejection ---

test('missing dependency rejection', () => {
  assert.throws(() => createBrandingService({}), ServiceError);
  assert.throws(() => createBrandingService({ tenantService: {} }), ServiceError);
  assert.throws(() => createBrandingService({ brandingRepository: {} }), ServiceError);
});

test('invalid dependency interface rejection', () => {
  assert.throws(
    () => createBrandingService({ tenantService: null, brandingRepository: {} }),
    (err) => err instanceof ServiceError && err.code === 'SERVICE_CONFIGURATION_ERROR' && err.statusCode === 500
  );
  assert.throws(
    () => createBrandingService({ tenantService: {}, brandingRepository: null }),
    (err) => err instanceof ServiceError && err.code === 'SERVICE_CONFIGURATION_ERROR' && err.statusCode === 500
  );
});

// --- 14. No branding repository query for inactive tenants ---

test('no branding repository query for inactive tenants', async () => {
  let repositoryCalled = false;
  const repository = createBrandingRepositoryMock();
  const original = repository.findByTenantId;
  repository.findByTenantId = async () => {
    repositoryCalled = true;
    return original.apply(repository, arguments);
  };

  const tenantService = stubTenantService(async () => {
    throw new ServiceError({
      code: 'TENANT_INACTIVE',
      message: 'Tenant is not active',
      statusCode: 403,
    });
  });

  const service = buildBrandingService({ tenantService, repository });
  await assert.rejects(() => service.getTenantBranding('inactive'));
  assert.strictEqual(repositoryCalled, false);
});

// --- 15. No exposure of private repository properties ---

test('no exposure of private repository properties', async () => {
  const repository = createBrandingRepositoryMock({
    brandingByTenantId: {
      'tenant-acme-001': {
        tenantId: 'tenant-acme-001',
        branding: {
          displayName: 'Acme',
          primaryColor: '#2563EB',
          secondaryColor: '#60A5FA',
          logoUrl: '',
          supportEmail: 'support@acme.example',
        },
        _internal: { database: 'db_branding', credentials: 'secret' },
      },
    },
  });
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  const branding = await service.getTenantBranding('acme-corp');

  assert.ok(!('_internal' in branding));
  assert.strictEqual(branding.database, undefined);
  assert.strictEqual(branding.credentials, undefined);
  assert.deepStrictEqual(Object.keys(branding).sort(), [
    'displayName',
    'logoUrl',
    'primaryColor',
    'secondaryColor',
    'supportEmail',
  ]);
});

// --- 16. Independent results for Acme and Globex ---

test('independent results for Acme and Globex', async () => {
  const repository = createBrandingRepositoryMock();
  const tenantService = stubTenantService(async (slug) => {
    if (slug === 'acme-corp') {
      return { id: 'tenant-acme-001', slug: 'acme-corp', name: 'Acme Corporation', status: 'active' };
    }
    return { id: 'tenant-globex-002', slug: 'globex', name: 'Globex Corporation', status: 'active' };
  });

  const service = buildBrandingService({ tenantService, repository });
  const acme = await service.getTenantBranding('acme-corp');
  const globex = await service.getTenantBranding('globex');

  assert.strictEqual(acme.displayName, 'Acme');
  assert.strictEqual(acme.primaryColor, '#2563EB');
  assert.strictEqual(globex.displayName, 'Globex');
  assert.strictEqual(globex.primaryColor, '#059669');
  assert.notStrictEqual(acme.primaryColor, globex.primaryColor);
});

// --- 17. Fresh default objects for repeated calls ---

test('fresh default objects for repeated calls', async () => {
  const repository = createBrandingRepositoryMock();
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-hooli-004',
    slug: 'hooli',
    name: 'Hooli',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  const a = await service.getTenantBranding('hooli');
  const b = await service.getTenantBranding('hooli');

  assert.notStrictEqual(a, b);
  assert.deepStrictEqual(a, b);
});

// --- 18. No mutation of repository records ---

test('no mutation of repository records', async () => {
  const original = Object.freeze({
    tenantId: 'tenant-acme-001',
    branding: {
      displayName: 'Acme',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: 'support@acme.example',
    },
  });

  const repository = {
    findByTenantId: async () => original,
  };
  const tenantService = stubTenantService(async () => ({
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
  }));

  const service = buildBrandingService({ tenantService, repository });
  await service.getTenantBranding('acme-corp');

  assert.deepStrictEqual(original, {
    tenantId: 'tenant-acme-001',
    branding: {
      displayName: 'Acme',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: 'support@acme.example',
    },
  });
});

// --- Correction 5: internal verified tenant helper regressions ---

function buildHelperService({ repository }) {
  return createBrandingService({ tenantService: stubTenantService(async () => ({})), brandingRepository: repository });
}

test('internal helper accepts valid active tenant record', async () => {
  let queried = null;
  const repository = {
    findByTenantId: async (tenantId) => {
      queried = tenantId;
      return null;
    },
  };
  const tenantService = {
    getActiveTenant: async () => ({
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    }),
  };
  const service = createBrandingService({ tenantService, brandingRepository: repository });
  await service.getBrandingForVerifiedTenant({
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
  });
  assert.strictEqual(queried, 'tenant-acme-001');
});

test('internal helper rejects suspended tenant record', async () => {
  const repository = {
    findByTenantId: async () => {
      throw new Error('must not be called');
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: 'tenant-b',
        slug: 'tenant-b',
        name: 'Tenant B',
        status: 'suspended',
      }),
    (err) => err.code === 'TENANT_INACTIVE' && err.statusCode === 403
  );
});

test('internal helper rejects provisioning tenant record', async () => {
  const repository = {
    findByTenantId: async () => {
      throw new Error('must not be called');
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: 'tenant-c',
        slug: 'tenant-c',
        name: 'Tenant C',
        status: 'provisioning',
      }),
    (err) => err.code === 'TENANT_INACTIVE' && err.statusCode === 403
  );
});

test('internal helper rejects missing status', async () => {
  const repository = {
    findByTenantId: async () => {
      throw new Error('must not be called');
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: 'tenant-d',
        slug: 'tenant-d',
        name: 'Tenant D',
      }),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('internal helper rejects unexpected status', async () => {
  const repository = {
    findByTenantId: async () => {
      throw new Error('must not be called');
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: 'tenant-e',
        slug: 'tenant-e',
        name: 'Tenant E',
        status: 'archived',
      }),
    (err) => err.code === 'TENANT_INACTIVE' && err.statusCode === 403
  );
});

test('internal helper rejects missing slug', async () => {
  const repository = {
    findByTenantId: async () => {
      throw new Error('must not be called');
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: 'tenant-f',
        name: 'Tenant F',
        status: 'active',
      }),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('internal helper rejects missing name', async () => {
  const repository = {
    findByTenantId: async () => {
      throw new Error('must not be called');
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: 'tenant-g',
        slug: 'tenant-g',
        status: 'active',
      }),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('internal helper rejects invalid ID', async () => {
  const repository = {
    findByTenantId: async () => {
      throw new Error('must not be called');
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: '   ',
        slug: 'tenant-h',
        name: 'Tenant H',
        status: 'active',
      }),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('internal helper rejects invalid slug', async () => {
  const repository = {
    findByTenantId: async () => {
      throw new Error('must not be called');
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: 'tenant-i',
        slug: 'Invalid Slug!',
        name: 'Tenant I',
        status: 'active',
      }),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('internal helper rejects inherited required fields', async () => {
  const proto = {
    id: 'tenant-j',
    slug: 'tenant-j',
    name: 'Tenant J',
    status: 'active',
  };
  const record = Object.create(proto);
  const repository = {
    findByTenantId: async () => {
      throw new Error('must not be called');
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () => service.getBrandingForVerifiedTenant(record),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('internal helper rejects inherited branding ownership identifier', async () => {
  const proto = {
    tenantId: 'tenant-acme-001',
    branding: {
      displayName: 'Acme',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    },
  };
  const record = Object.create(proto);
  const repository = {
    findByTenantId: async () => record,
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({
      id: 'tenant-acme-001',
      slug: 'acme-corp',
      name: 'Acme Corporation',
      status: 'active',
    })),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: 'tenant-acme-001',
        slug: 'acme-corp',
        name: 'Acme Corporation',
        status: 'active',
      }),
    (err) => err.code === 'INVALID_BRANDING_RECORD' && err.statusCode === 500
  );
});

test('internal helper invalid records never trigger branding repository queries', async () => {
  let called = false;
  const repository = {
    findByTenantId: async () => {
      called = true;
      return null;
    },
  };
  const service = createBrandingService({
    tenantService: stubTenantService(async () => ({})),
    brandingRepository: repository,
  });
  await assert.rejects(
    () =>
      service.getBrandingForVerifiedTenant({
        id: 'tenant-k',
        slug: 'tenant-k',
        name: 'Tenant K',
        status: 'suspended',
      })
  );
  assert.strictEqual(called, false);
});

test('public configuration assembly performs single tenant registry lookup', async () => {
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
  };
  const brandingService = {
    getBrandingForVerifiedTenant: async () => ({
      displayName: 'Acme',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    }),
  };
  const { createTenantConfigService } = require('../src/modules/tenant/tenant-config.service');
  const configService = createTenantConfigService({ tenantService, brandingService });
  await configService.getPublicTenantConfig('acme-corp');
  assert.strictEqual(lookupCount, 1);
});

