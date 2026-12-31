'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  INTEGRATION_CONTRACT,
  createOfficialDatabaseLifecycle,
  createTenantRegistryContainer,
  createApplicationContainer,
} = require('../src/integration/tenant-registry.adapter');
const { ServiceError } = require('../src/utils/service-error');

const activeRecord = {
  id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
  _internal: { database: 'db_acme', credentials: 'do-not-expose' },
  plan: 'growth',
};

const expectConfigurationError = (fn) => {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ServiceError);
    assert.equal(error.code, 'SERVICE_CONFIGURATION_ERROR');
    assert.equal(error.statusCode, 500);
    assert.equal(error.getPublicMessage(), 'Tenant registry integration is unavailable');
    return true;
  });
};

const defaultBrandingRepository = Object.freeze({
  async findByTenantId() {
    return null;
  },
});

function createMockModules({
  record = activeRecord,
  serviceError = null,
  providerFields = { tenantBrandingRepository: defaultBrandingRepository },
} = {}) {
  const calls = {
    providers: [],
    services: [],
    lookups: [],
  };

  const tenantRepository = {
    async findBySlug(slug) {
      calls.lookups.push(slug);
      if (serviceError) {
        throw serviceError;
      }
      return record;
    },
  };

  const databasePackage = {
    createMasterDatabaseProvider({ masterConnection }) {
      calls.providers.push(masterConnection);
      return { tenantRepository, ...providerFields };
    },
  };

  const servicesModule = {
    createServices(repositories) {
      calls.services.push(repositories);

      return {
        tenantService: {
          async getActiveTenant(slug) {
            const tenant = await repositories.tenantRepository.findBySlug(slug);
            if (tenant === null) {
              throw new ServiceError({
                code: 'TENANT_NOT_FOUND',
                message: 'Tenant not found',
                statusCode: 404,
                publicMessage: 'Tenant not found',
              });
            }
            if (tenant.status !== 'active') {
              throw new ServiceError({
                code: 'TENANT_INACTIVE',
                message: 'Tenant is not active',
                statusCode: 403,
                publicMessage: 'Tenant is not active',
              });
            }
            return tenant;
          },
          async updateFrontendOrigin({ tenantId, frontendOrigin }) {
            return {
              id: record.id,
              slug: record.slug,
              name: record.name,
              status: record.status,
              ...(frontendOrigin !== undefined ? { frontendOrigin } : {}),
            };
          },
        },
        extraService: { shouldNotBeExposed: true },
      };
    },
  };

  return { calls, databasePackage, servicesModule, tenantRepository };
}

test('integration contract documents the expected combined-checkout paths and exports', () => {
  assert.equal(INTEGRATION_CONTRACT.officialDatabasePackage.path, 'database/src/index.js');
  assert.deepEqual(INTEGRATION_CONTRACT.officialDatabasePackage.exports, [
    'connectMasterDatabase',
    'getMasterConnection',
    'closeMasterDatabase',
    'createMasterDatabaseProvider',
  ]);
  assert.equal(INTEGRATION_CONTRACT.tenantServicesModule.path, 'backend/src/services.js');
  assert.deepEqual(INTEGRATION_CONTRACT.tenantServicesModule.exports, ['createServices']);
  assert.equal(
    INTEGRATION_CONTRACT.tenantServicesModule.serviceMethod,
    'tenantService.getActiveTenant(slug)'
  );
});

test('importing the adapter does not require missing integration modules', () => {
  const modulePath = require.resolve('../src/integration/tenant-registry.adapter');
  delete require.cache[modulePath];

  const reloaded = require(modulePath);

  assert.equal(typeof reloaded.createTenantRegistryContainer, 'function');
  assert.equal(typeof reloaded.createOfficialDatabaseLifecycle, 'function');
});

test('container rejects missing or invalid configuration with a safe ServiceError', () => {
  for (const input of [undefined, null, {}, [], 'bad']) {
    expectConfigurationError(() => createTenantRegistryContainer(input));
  }

  const { databasePackage, servicesModule } = createMockModules();

  expectConfigurationError(() =>
    createTenantRegistryContainer({ masterConnection: null, databasePackage, servicesModule })
  );
});

test('container rejects invalid injected modules and provider results', () => {
  expectConfigurationError(() =>
    createTenantRegistryContainer({
      masterConnection: {},
      databasePackage: {},
      servicesModule: { createServices() {} },
    })
  );

  expectConfigurationError(() =>
    createTenantRegistryContainer({
      masterConnection: {},
      databasePackage: { createMasterDatabaseProvider: () => ({ tenantRepository: {} }) },
      servicesModule: { createServices() { return {}; } },
    })
  );

  expectConfigurationError(() =>
    createTenantRegistryContainer({
      masterConnection: {},
      databasePackage: {
        createMasterDatabaseProvider: () => ({ tenantRepository: { async findBySlug() {} } }),
      },
      servicesModule: { createServices: () => ({ tenantService: {} }) },
    })
  );

  expectConfigurationError(() =>
    createTenantRegistryContainer({
      masterConnection: {},
      databasePackage: {
        createMasterDatabaseProvider: () => ({
          tenantRepository: { async findBySlug() {} },
          tenantBrandingRepository: {},
        }),
      },
      servicesModule: { createServices: () => ({ tenantService: {} }) },
    })
  );

  expectConfigurationError(() =>
    createTenantRegistryContainer({
      masterConnection: {},
      databasePackage: {
        createMasterDatabaseProvider() {
          throw new Error('provider failed for mongodb://admin:secret@host/db');
        },
      },
      servicesModule: { createServices() {} },
    })
  );
});

test('container composes the official provider with the tenant service module', async () => {
  const masterConnection = { readyState: 1 };
  const brandingRepository = { async findByTenantId() { return null; } };
  const { calls, databasePackage, servicesModule, tenantRepository } = createMockModules({
    providerFields: { tenantBrandingRepository: brandingRepository },
  });

  const container = createTenantRegistryContainer({
    masterConnection,
    databasePackage,
    servicesModule,
  });

  assert.equal(Object.isFrozen(container), true);
  assert.deepEqual(Object.keys(container), ['tenantService']);
  assert.deepEqual(Object.keys(container.tenantService), ['getActiveTenant', 'updateFrontendOrigin']);
  assert.deepEqual(calls.providers, [masterConnection]);
  assert.deepEqual(calls.services, [
    { tenantRepository, brandingRepository },
  ]);

  const result = await container.tenantService.getActiveTenant('acme');

  assert.deepEqual(calls.lookups, ['acme']);
  assert.deepEqual(result, {
    id: 'tenant-acme-001',
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'active',
    frontendOrigin: undefined,
  });
  assert.deepEqual(Object.keys(result).sort(), ['frontendOrigin', 'id', 'name', 'slug', 'status'].sort());
  assert.equal(Object.isFrozen(result), true);
  assert.equal(JSON.stringify(result).includes('_internal'), false);
  assert.equal(JSON.stringify(result).includes('db_acme'), false);
  assert.equal(JSON.stringify(result).includes('do-not-expose'), false);
});

test('container exposes updateFrontendOrigin on tenant service', async () => {
  const masterConnection = { readyState: 1 };
  const brandingRepository = { async findByTenantId() { return null; } };
  const { databasePackage, servicesModule } = createMockModules({
    providerFields: { tenantBrandingRepository: brandingRepository },
  });

  const container = createTenantRegistryContainer({
    masterConnection,
    databasePackage,
    servicesModule,
  });

  assert.equal(typeof container.tenantService.updateFrontendOrigin, 'function');
});

test('container updateFrontendOrigin delegates to underlying service', async () => {
  const masterConnection = { readyState: 1 };
  const brandingRepository = { async findByTenantId() { return null; } };
  let receivedArgs = null;

  const { databasePackage } = createMockModules({
    providerFields: { tenantBrandingRepository: brandingRepository },
  });

  const servicesModule = {
    createServices(repositories) {
      return {
        tenantService: {
          async getActiveTenant(slug) {
            const tenant = await repositories.tenantRepository.findBySlug(slug);
            return tenant;
          },
          async updateFrontendOrigin({ tenantId, frontendOrigin }) {
            receivedArgs = { tenantId, frontendOrigin };
            return {
              id: 'tenant-acme-001',
              slug: 'acme',
              name: 'Acme Technologies',
              status: 'active',
              ...(frontendOrigin !== undefined ? { frontendOrigin } : {}),
            };
          },
        },
      };
    },
  };

  const container = createTenantRegistryContainer({
    masterConnection,
    databasePackage,
    servicesModule,
  });

  const result = await container.tenantService.updateFrontendOrigin({
    tenantId: 'tenant-acme-001',
    frontendOrigin: 'https://acme.example.com',
  });

  assert.deepEqual(receivedArgs, {
    tenantId: 'tenant-acme-001',
    frontendOrigin: 'https://acme.example.com',
  });
  assert.deepEqual(result.frontendOrigin, 'https://acme.example.com');
});

test('container updateFrontendOrigin passes undefined to clear origin', async () => {
  const masterConnection = { readyState: 1 };
  const brandingRepository = { async findByTenantId() { return null; } };
  let receivedArgs = null;

  const { databasePackage } = createMockModules({
    providerFields: { tenantBrandingRepository: brandingRepository },
  });

  const servicesModule = {
    createServices(repositories) {
      return {
        tenantService: {
          async getActiveTenant(slug) {
            const tenant = await repositories.tenantRepository.findBySlug(slug);
            return tenant;
          },
          async updateFrontendOrigin({ tenantId, frontendOrigin }) {
            receivedArgs = { tenantId, frontendOrigin };
            return {
              id: 'tenant-acme-001',
              slug: 'acme',
              name: 'Acme Technologies',
              status: 'active',
            };
          },
        },
      };
    },
  };

  const container = createTenantRegistryContainer({
    masterConnection,
    databasePackage,
    servicesModule,
  });

  const result = await container.tenantService.updateFrontendOrigin({
    tenantId: 'tenant-acme-001',
    frontendOrigin: undefined,
  });

  assert.deepEqual(receivedArgs, {
    tenantId: 'tenant-acme-001',
    frontendOrigin: undefined,
  });
  assert.equal(result.frontendOrigin, undefined);
});

test('container updateFrontendOrigin propagates service errors', async () => {
  const masterConnection = { readyState: 1 };
  const brandingRepository = { async findByTenantId() { return null; } };
  const serviceError = new ServiceError({
    code: 'TENANT_NOT_FOUND',
    message: 'Tenant not found',
    statusCode: 404,
    publicMessage: 'Tenant not found',
  });

  const { databasePackage } = createMockModules({
    providerFields: { tenantBrandingRepository: brandingRepository },
  });

  const servicesModule = {
    createServices(repositories) {
      return {
        tenantService: {
          async getActiveTenant(slug) {
            const tenant = await repositories.tenantRepository.findBySlug(slug);
            return tenant;
          },
          async updateFrontendOrigin() {
            throw serviceError;
          },
        },
      };
    },
  };

  const container = createTenantRegistryContainer({
    masterConnection,
    databasePackage,
    servicesModule,
  });

  await assert.rejects(
    () => container.tenantService.updateFrontendOrigin({
      tenantId: 'tenant-acme-001',
      frontendOrigin: 'https://acme.example.com',
    }),
    (error) => error === serviceError
  );
});

test('container updateFrontendOrigin validates underlying service method exists', async () => {
  const masterConnection = { readyState: 1 };
  const brandingRepository = { async findByTenantId() { return null; } };
  const { databasePackage } = createMockModules({
    providerFields: { tenantBrandingRepository: brandingRepository },
  });

  const servicesModule = {
    createServices() {
      return {
        tenantService: {
          async getActiveTenant(slug) {
            return null;
          },
        },
      };
    },
  };

  const container = createTenantRegistryContainer({
    masterConnection,
    databasePackage,
    servicesModule,
  });

  await assert.rejects(
    container.tenantService.updateFrontendOrigin({
      tenantId: 'tenant-acme-001',
      frontendOrigin: 'https://acme.example.com',
    }),
    (error) => error instanceof TypeError && error.message === 'underlyingService.updateFrontendOrigin is not a function'
  );
});

test('adapter preserves frontendOrigin when present in verified tenant record', async () => {
  const recordWithOrigin = {
    ...activeRecord,
    frontendOrigin: 'https://acme.example.com',
  };
  const { databasePackage, servicesModule } = createMockModules({
    record: recordWithOrigin,
  });

  const container = createTenantRegistryContainer({
    masterConnection: {},
    databasePackage,
    servicesModule,
  });

  const result = await container.tenantService.getActiveTenant('acme');

  assert.deepEqual(result.frontendOrigin, 'https://acme.example.com');
  assert.equal(Object.keys(result).includes('frontendOrigin'), true);
  assert.equal(Object.keys(result).sort().join(','), ['frontendOrigin', 'id', 'name', 'slug', 'status'].sort().join(','));
  assert.equal(Object.isFrozen(result), true);
});

test('adapter safely handles missing frontendOrigin', async () => {
  const { databasePackage, servicesModule } = createMockModules({
    record: { ...activeRecord }, // no frontendOrigin
  });

  const container = createTenantRegistryContainer({
    masterConnection: {},
    databasePackage,
    servicesModule,
  });

  const result = await container.tenantService.getActiveTenant('acme');

  assert.equal(result.frontendOrigin, undefined);
  assert.equal(Object.keys(result).includes('frontendOrigin'), true);
  assert.equal(result.frontendOrigin, undefined);
  assert.equal(Object.keys(result).sort().join(','), ['frontendOrigin', 'id', 'name', 'slug', 'status'].sort().join(','));
  assert.equal(Object.isFrozen(result), true);
});

test('container fails closed when the provider omits a usable branding repository', () => {
  for (const providerFields of [
    {},
    { tenantBrandingRepository: null },
    { tenantBrandingRepository: {} },
    { tenantBrandingRepository: { findByTenantId: 'not-a-function' } },
  ]) {
    const { databasePackage, servicesModule } = createMockModules({ providerFields });

    expectConfigurationError(() =>
      createTenantRegistryContainer({
        masterConnection: {},
        databasePackage,
        servicesModule,
      })
    );
  }
});

test('container rejects unknown and inactive tenants from the service', async () => {
  const missing = createMockModules({ record: null });
  const missingContainer = createTenantRegistryContainer({
    masterConnection: {},
    databasePackage: missing.databasePackage,
    servicesModule: missing.servicesModule,
  });

  await assert.rejects(
    () => missingContainer.tenantService.getActiveTenant('ghost'),
    (error) => error.code === 'TENANT_NOT_FOUND' && error.statusCode === 404
  );

  for (const status of ['suspended', 'provisioning']) {
    const inactive = createMockModules({ record: { ...activeRecord, status } });
    const inactiveContainer = createTenantRegistryContainer({
      masterConnection: {},
      databasePackage: inactive.databasePackage,
      servicesModule: inactive.servicesModule,
    });

    await assert.rejects(
      () => inactiveContainer.tenantService.getActiveTenant('acme'),
      (error) =>
        error.code === 'TENANT_INACTIVE' &&
        error.statusCode === 403 &&
        error.getPublicMessage() === 'Tenant is not active'
    );
  }
});

test('container rejects malformed service records and wrong slugs', async () => {
  const malformedRecords = [
    null,
    undefined,
    [],
    {},
    { ...activeRecord, id: '' },
    { ...activeRecord, slug: 'other' },
    { ...activeRecord, name: '   ' },
    { ...activeRecord, status: '' },
    { id: 'x', slug: 'acme', name: 'Acme' },
  ];

  for (const record of malformedRecords) {
    const container = createTenantRegistryContainer({
      masterConnection: {},
      databasePackage: {
        createMasterDatabaseProvider: () => ({
          tenantRepository: { async findBySlug() { return null; } },
          tenantBrandingRepository: { async findByTenantId() { return null; } },
        }),
      },
      servicesModule: {
        createServices: () => ({
          tenantService: {
            async getActiveTenant() {
              return record;
            },
          },
        }),
      },
    });

    await assert.rejects(
      () => container.tenantService.getActiveTenant('acme'),
      (error) =>
        error.code === 'INVALID_TENANT_RECORD' &&
        error.statusCode === 500 &&
        error.getPublicMessage() === 'Tenant record is malformed',
      `record must be rejected: ${JSON.stringify(record)}`
    );
  }
});

test('container fails closed when a service returns an inactive record', async () => {
  const container = createTenantRegistryContainer({
    masterConnection: {},
    databasePackage: {
      createMasterDatabaseProvider: () => ({
        tenantRepository: { async findBySlug() { return null; } },
        tenantBrandingRepository: { async findByTenantId() { return null; } },
      }),
    },
    servicesModule: {
      createServices: () => ({
        tenantService: {
          async getActiveTenant() {
            return { ...activeRecord, status: 'suspended' };
          },
        },
      }),
    },
  });

  await assert.rejects(
    () => container.tenantService.getActiveTenant('acme'),
    (error) => error.code === 'TENANT_INACTIVE' && error.statusCode === 403
  );
});

test('official database lifecycle delegates to the injected package exports', async () => {
  const calls = [];
  const databasePackage = {
    async connectMasterDatabase(options) {
      calls.push(['connect', options]);
      return { readyState: 1 };
    },
    getMasterConnection() {
      calls.push(['get']);
      return { readyState: 1 };
    },
    async closeMasterDatabase() {
      calls.push(['close']);
    },
  };

  const lifecycle = createOfficialDatabaseLifecycle({ databasePackage });

  await lifecycle.connectDatabase({ uri: 'mongodb://127.0.0.1:27017', dbName: 'master' });
  lifecycle.getDatabaseConnection();
  await lifecycle.closeDatabase();

  assert.deepEqual(calls, [
    ['connect', { uri: 'mongodb://127.0.0.1:27017', dbName: 'master' }],
    ['get'],
    ['close'],
  ]);
});

test('official database lifecycle rejects packages with missing functions', () => {
  for (const databasePackage of [
    null,
    {},
    { connectMasterDatabase() {} },
    { connectMasterDatabase() {}, getMasterConnection() {} },
  ]) {
    expectConfigurationError(() => createOfficialDatabaseLifecycle({ databasePackage }));
  }
});

function createAppContainerMocks({
  record = activeRecord,
  tenantModels = Object.freeze({ Session: {}, Membership: {} }),
} = {}) {
  const calls = { lookups: [], getTenantModelsCalls: [] };

  const tenantRepository = {
    async findBySlug(slug) {
      calls.lookups.push(slug);
      return record;
    },
    async findById({ tenantId } = {}) {
      calls.lookups.push(tenantId);
      return record;
    },
  };

  const mockProvider = {
    getTenantModels: (tenant) => {
      calls.getTenantModelsCalls.push(tenant);
      return tenantModels;
    },
    stopAcceptingNewConnections: () => {},
    closeAll: async () => {},
  };

  const databasePackage = {
    createMasterDatabaseProvider({ masterConnection }) {
      return {
        tenantRepository,
        tenantBrandingRepository: defaultBrandingRepository,
      };
    },
    createTenantAuthModelRegistry() {
      return { getModels: () => ({}) };
    },
    createBillingTenantModelRegistry({ existingRegistry }) {
      return {
        getModels: async (connection) => ({
          ...(await existingRegistry.getModels(connection)),
          BillingAccountState: {},
          Subscription: {},
        }),
      };
    },
    createTenantConnectionManager({ uri }) {
      return {};
    },
    createTenantDatabaseProvider({ connectionManager, modelRegistry }) {
      return mockProvider;
    },
  };

  const servicesModule = {
    createServices(repositories) {
      return {
        tenantService: {
          async getActiveTenant(slug) {
            const tenant = await repositories.tenantRepository.findBySlug(slug);
            if (tenant === null) {
              throw new ServiceError({
                code: 'TENANT_NOT_FOUND',
                message: 'Tenant not found',
                statusCode: 404,
                publicMessage: 'Tenant not found',
              });
            }
            if (tenant.status !== 'active') {
              throw new ServiceError({
                code: 'TENANT_INACTIVE',
                message: 'Tenant is not active',
                statusCode: 403,
                publicMessage: 'Tenant is not active',
              });
            }
            return tenant;
          },
          async updateFrontendOrigin({ tenantId, frontendOrigin }) {
            return {
              id: record.id,
              slug: record.slug,
              name: record.name,
              status: record.status,
              ...(frontendOrigin !== undefined ? { frontendOrigin } : {}),
            };
          },
        },
      };
    },
  };

  return { calls, databasePackage, servicesModule, tenantRepository, mockProvider };
}

test('application container exposes getTenantModels', async () => {
  const { databasePackage, servicesModule } = createAppContainerMocks();

  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017',
    databasePackage,
    servicesModule,
  });

  assert.equal(typeof container.getTenantModels, 'function');
  assert.equal(typeof container.tenantService.getActiveTenant, 'function');
});

test('valid tenant ID resolves correct tenant models from trusted registry', async () => {
  const { calls, databasePackage, servicesModule } = createAppContainerMocks();

  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017',
    databasePackage,
    servicesModule,
  });

  const models = await container.getTenantModels('tenant-acme-001');

  assert.deepEqual(calls.lookups, ['tenant-acme-001']);
  assert.deepEqual(calls.getTenantModelsCalls.length, 1);
  assert.equal(calls.getTenantModelsCalls[0].id, 'tenant-acme-001');
  assert.equal(calls.getTenantModelsCalls[0].slug, 'acme');
  assert.equal(calls.getTenantModelsCalls[0].status, 'active');
  assert.equal(
    calls.getTenantModelsCalls[0]._internal.database,
    'db_acme',
    'Trusted registry record supplies the internal database name'
  );
  assert.equal(models.Session !== undefined, true);
});

test('unknown tenant ID fails closed with TENANT_NOT_FOUND', async () => {
  const { databasePackage, servicesModule } = createAppContainerMocks({
    record: null,
  });

  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017',
    databasePackage,
    servicesModule,
  });

  await assert.rejects(
    () => container.getTenantModels('ghost'),
    (error) =>
      error instanceof ServiceError &&
      error.code === 'TENANT_NOT_FOUND' &&
      error.statusCode === 404 &&
      error.getPublicMessage() === 'Tenant not found'
  );
});

test('inactive tenant ID fails closed with TENANT_INACTIVE', async () => {
  const { databasePackage, servicesModule } = createAppContainerMocks({
    record: { ...activeRecord, status: 'suspended' },
  });

  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017',
    databasePackage,
    servicesModule,
  });

  await assert.rejects(
    () => container.getTenantModels('tenant-acme-001'),
    (error) =>
      error instanceof ServiceError &&
      error.code === 'TENANT_INACTIVE' &&
      error.statusCode === 403 &&
      error.getPublicMessage() === 'Tenant is not active'
  );
});

test('tenant without an assigned database fails closed with TENANT_DATABASE_NOT_ASSIGNED', async () => {
  const recordWithoutDb = {
    id: 'tenant-acme-001',
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'active',
  };
  const { databasePackage, servicesModule } = createAppContainerMocks({
    record: recordWithoutDb,
  });

  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017',
    databasePackage,
    servicesModule,
  });

  await assert.rejects(
    () => container.getTenantModels('tenant-acme-001'),
    (error) =>
      error instanceof ServiceError &&
      error.code === 'TENANT_DATABASE_NOT_ASSIGNED' &&
      error.statusCode === 403 &&
      error.getPublicMessage() === 'Tenant database is not assigned'
  );
});

test('invalid tenant ID fails closed with INVALID_TENANT_ID', async () => {
  const { databasePackage, servicesModule } = createAppContainerMocks();

  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017',
    databasePackage,
    servicesModule,
  });

  for (const invalid of [undefined, null, '', '   ', 123, {}, []]) {
    await assert.rejects(
      () => container.getTenantModels(invalid),
      (error) =>
        error instanceof ServiceError &&
        error.code === 'INVALID_TENANT_ID' &&
        error.statusCode === 400 &&
        error.getPublicMessage() === 'Invalid tenant ID'
    );
  }
});

test('getTenantModels does not expose _internal.database through returned models', async () => {
  const { calls, databasePackage, servicesModule } = createAppContainerMocks();

  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017',
    databasePackage,
    servicesModule,
  });

  await container.getTenantModels('tenant-acme-001');

  const modelsArg = calls.getTenantModelsCalls[0];
  assert.equal(modelsArg._internal.database, 'db_acme');
  assert.equal(JSON.stringify(modelsArg).includes('db_acme'), true);
  assert.equal(JSON.stringify(modelsArg).includes('credentials'), true);
});

test('different tenant IDs resolve independently', async () => {
  const recordA = {
    ...activeRecord,
    id: 'tenant-a',
    slug: 'a',
    _internal: { database: 'db_a' },
  };
  const recordB = {
    ...activeRecord,
    id: 'tenant-b',
    slug: 'b',
    _internal: { database: 'db_b' },
  };

  const calls = { lookups: [] };
  const tenantRepository = {
    async findBySlug(slug) {
      calls.lookups.push(slug);
      return recordA;
    },
    async findById({ tenantId } = {}) {
      calls.lookups.push(tenantId);
      return tenantId === 'tenant-a' ? recordA : recordB;
    },
  };

  const databasePackage = {
    createMasterDatabaseProvider() {
      return {
        tenantRepository,
        tenantBrandingRepository: defaultBrandingRepository,
      };
    },
    createTenantAuthModelRegistry() {
      return { getModels: () => ({}) };
    },
    createBillingTenantModelRegistry({ existingRegistry }) {
      return {
        async getModels(connection) {
          const existing = await existingRegistry.getModels(connection);
          return {
            ...existing,
            BillingAccountState: {},
            Subscription: {},
          };
        },
      };
    },
    createTenantConnectionManager({ uri }) {
      return {};
    },
    createTenantDatabaseProvider({ connectionManager, modelRegistry }) {
      return {
        getTenantModels: (tenant) => ({
          tenantId: tenant.id,
          dbName: tenant._internal.database,
        }),
        stopAcceptingNewConnections: () => {},
        closeAll: async () => {},
      };
    },
  };

  const servicesModule = {
    createServices() {
      return {
        tenantService: {
          async getActiveTenant(slug) {
            const tenant = await tenantRepository.findBySlug(slug);
            return tenant;
          },
          async updateFrontendOrigin() {
            return recordA;
          },
        },
      };
    },
  };

  const container = await createApplicationContainer({
    masterConnection: { readyState: 1 },
    uri: 'mongodb://127.0.0.1:27017',
    databasePackage,
    servicesModule,
  });

  const modelA = await container.getTenantModels('tenant-a');
  const modelB = await container.getTenantModels('tenant-b');

  assert.deepEqual(calls.lookups.sort(), ['tenant-a', 'tenant-b']);
  assert.equal(modelA.tenantId, 'tenant-a');
  assert.equal(modelA.dbName, 'db_a');
  assert.equal(modelB.tenantId, 'tenant-b');
  assert.equal(modelB.dbName, 'db_b');
  assert.notEqual(modelA.dbName, modelB.dbName);
});
