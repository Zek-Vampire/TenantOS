'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { createTenantRegistryContainer } = require('../src/integration/tenant-registry.adapter');
const { createTenantRepositoryMock } = require('./fixtures/tenant.repository.mock');
const { ServiceError } = require('../src/utils/service-error');

const SECRET_URI = 'mongodb://registry_admin:super-secret@127.0.0.1:27017/db_acme';

const tenants = {
  acme: {
    id: 'tenant-acme-001',
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'active',
    frontendOrigin: 'https://acme.example.com',
    _internal: { database: 'db_acme', credentials: SECRET_URI },
  },
  globex: {
    id: 'tenant-globex-002',
    slug: 'globex',
    name: 'Globex Corporation',
    status: 'active',
    frontendOrigin: 'https://globex.example.com',
    _internal: { database: 'db_globex', credentials: 'private' },
  },
  suspended: {
    id: 'tenant-suspended-003',
    slug: 'suspended',
    name: 'Suspended Co',
    status: 'suspended',
  },
  provisioning: {
    id: 'tenant-provisioning-004',
    slug: 'provisioning',
    name: 'Provisioning Co',
    status: 'provisioning',
  },
};

function createMockRegistryContainer({ failLookups = false } = {}) {
  const repository = createTenantRepositoryMock({ tenants, failOn: failLookups });

  const databasePackage = {
    createMasterDatabaseProvider({ masterConnection }) {
      assert.ok(masterConnection, 'the adapter passes the master connection');
      return {
        tenantRepository: repository,
        tenantBrandingRepository: {
          async findByTenantId() {
            return null;
          },
        },
      };
    },
  };

  const servicesModule = {
    createServices({ tenantRepository, brandingRepository }) {
      assert.ok(
        brandingRepository && typeof brandingRepository.findByTenantId === 'function',
        'the adapter passes the official branding repository'
      );

      return {
        tenantService: {
          async getActiveTenant(slug) {
            let tenant;
            try {
              tenant = await tenantRepository.findBySlug(slug);
            } catch (error) {
              throw new ServiceError({
                code: 'TENANT_REPOSITORY_FAILURE',
                message: 'Tenant repository lookup failed',
                statusCode: 503,
                publicMessage: 'Unable to look up tenant',
                cause: error,
              });
            }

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
        },
      };
    },
  };

  return createTenantRegistryContainer({
    masterConnection: { readyState: 1 },
    databasePackage,
    servicesModule,
  });
}

function request(port, requestPath, { host = 'acme.tenantos.local', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: requestPath,
        method: 'GET',
        headers: { Host: host, Connection: 'close', ...headers },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let body = raw;
          try {
            body = JSON.parse(raw);
          } catch {
            body = raw;
          }
          resolve({ status: res.statusCode, body, raw });
        });
      }
    );

    req.on('error', reject);
    req.end();
  });
}

let server;
let port;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  port = server.address().port;
});

test.after(async () => {
  appRuntime.reset();
  await new Promise((resolve) => server.close(resolve));
});

test.beforeEach(() => {
  appRuntime.reset();
});

test('active acme tenant returns the exact registry-backed response shape', async () => {
  appRuntime.setTenantContainer(createMockRegistryContainer());

  const response = await request(port, '/api/v1/tenant');

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    success: true,
    data: {
      slug: 'acme',
      name: 'Acme Technologies',
      status: 'active',
    },
  });
  assert.deepEqual(Object.keys(response.body.data).sort(), ['name', 'slug', 'status']);

  for (const secret of ['_internal', 'db_acme', 'registry_admin', 'super-secret', 'mongodb://', 'tenant-acme-001', 'acme.tenantos.local']) {
    assert.equal(response.raw.includes(secret), false, `response must not include ${secret}`);
  }
});

test('globex tenant resolves its own registry record', async () => {
  appRuntime.setTenantContainer(createMockRegistryContainer());

  const response = await request(port, '/api/v1/tenant', { host: 'globex.tenantos.local' });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data, {
    slug: 'globex',
    name: 'Globex Corporation',
    status: 'active',
  });
});

test('bare root domain returns 400 TENANT_REQUIRED', async () => {
  appRuntime.setTenantContainer(createMockRegistryContainer());

  const response = await request(port, '/api/v1/tenant', { host: 'tenantos.local' });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'TENANT_REQUIRED');
});

test('unknown tenant returns 404 TENANT_NOT_FOUND', async () => {
  appRuntime.setTenantContainer(createMockRegistryContainer());

  const response = await request(port, '/api/v1/tenant', { host: 'ghost.tenantos.local' });

  assert.equal(response.status, 404);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, 'TENANT_NOT_FOUND');
  assert.equal(response.body.error.message, 'Tenant not found');
  assert.equal(response.raw.includes('ghost'), false);
});

test('suspended and provisioning tenants return 403 TENANT_INACTIVE', async () => {
  appRuntime.setTenantContainer(createMockRegistryContainer());

  const suspended = await request(port, '/api/v1/tenant', { host: 'suspended.tenantos.local' });
  const provisioning = await request(port, '/api/v1/tenant', {
    host: 'provisioning.tenantos.local',
  });

  for (const response of [suspended, provisioning]) {
    assert.equal(response.status, 403);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'TENANT_INACTIVE');
    assert.equal(response.body.error.message, 'Tenant is not active');
  }
});

test('nested, reserved and malformed hostnames return controlled errors', async () => {
  appRuntime.setTenantContainer(createMockRegistryContainer());

  const nested = await request(port, '/api/v1/tenant', { host: 'a.b.tenantos.local' });
  const reserved = await request(port, '/api/v1/tenant', { host: 'api.tenantos.local' });
  const malformed = await request(port, '/api/v1/tenant', { host: 'bad_host.tenantos.local' });

  assert.equal(nested.status, 400);
  assert.equal(nested.body.error.code, 'INVALID_HOSTNAME');
  assert.equal(reserved.status, 403);
  assert.equal(reserved.body.error.code, 'RESERVED_SUBDOMAIN');
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'INVALID_HOSTNAME');
});

test('missing container returns controlled 503 without leaking details', async () => {
  const response = await request(port, '/api/v1/tenant');

  assert.equal(response.status, 503);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, 'TENANT_CONTAINER_UNAVAILABLE');
  assert.equal(response.body.error.message, 'Tenant service is not ready');
});

test('repository failure returns controlled 503 without leaking the cause', async () => {
  appRuntime.setTenantContainer(createMockRegistryContainer({ failLookups: true }));

  const response = await request(port, '/api/v1/tenant');

  assert.equal(response.status, 503);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, 'TENANT_REPOSITORY_FAILURE');
  assert.equal(response.body.error.message, 'Unable to look up tenant');
  for (const secret of ['simulated repository failure', 'super-secret', 'mongodb://']) {
    assert.equal(response.raw.includes(secret), false);
  }
});

test('candidate-only context endpoint never queries the registry or needs a container', async () => {
  // No container installed: the candidate endpoint must still answer.
  const candidate = await request(port, '/api/v1/tenant/context', {
    host: 'acme.tenantos.local',
  });

  assert.equal(candidate.status, 200);
  assert.deepEqual(candidate.body, {
    success: true,
    data: { tenant: { slug: 'acme', hostname: 'acme.tenantos.local' } },
  });

  // Even with a container installed, it must not query the registry.
  const original = createTenantRepositoryMock({ tenants });
  let lookups = 0;
  const originalFindBySlug = original.findBySlug;
  original.findBySlug = async (...args) => {
    lookups += 1;
    return originalFindBySlug(...args);
  };

  appRuntime.setTenantContainer(
    createTenantRegistryContainer({
      masterConnection: { readyState: 1 },
      databasePackage: {
        createMasterDatabaseProvider: () => ({
          tenantRepository: original,
          tenantBrandingRepository: {
            async findByTenantId() {
              return null;
            },
          },
        }),
      },
      servicesModule: {
        createServices: ({ tenantRepository, brandingRepository }) => {
          assert.ok(brandingRepository, 'brandingRepository is required by createServices');
          return {
            tenantService: {
              async getActiveTenant(slug) {
                const record = await tenantRepository.findBySlug(slug);
                return record;
              },
            },
          };
        },
      },
    })
  );

  const withContainer = await request(port, '/api/v1/tenant/context', {
    host: 'globex.tenantos.local',
  });

  assert.equal(withContainer.status, 200);
  assert.deepEqual(withContainer.body.data.tenant, {
    slug: 'globex',
    hostname: 'globex.tenantos.local',
  });
  assert.equal(lookups, 0);
});

test('X-Forwarded-Host cannot replace the raw Host header', async () => {
  appRuntime.setTenantContainer(createMockRegistryContainer());

  const response = await request(port, '/api/v1/tenant', {
    host: 'acme.tenantos.local',
    headers: { 'X-Forwarded-Host': 'globex.tenantos.local' },
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.data.slug, 'acme');
  assert.equal(response.body.data.name, 'Acme Technologies');
});
