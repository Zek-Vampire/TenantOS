'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');

const activeTenant = {
  id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
  _internal: { database: 'db_acme', credentials: 'do-not-expose' },
  plan: 'growth',
  featureFlags: { ssoLogin: true },
  userCount: 42,
  frontendOrigin: 'https://acme.example.com',
};

// Fake tenant service. It records the slug it receives so tests can prove the
// tenant came from the hostname. When no fixed result is supplied it returns an
// active record whose slug matches the requested candidate slug.
function createFakeService({ result = null, error = null } = {}) {
  const calls = [];

  return {
    calls,
    async getActiveTenant(slug) {
      calls.push(slug);
      if (error) {
        throw error;
      }
      if (result) {
        return result;
      }
      return {
        ...activeTenant,
        slug,
        name: slug === 'acme' ? 'Acme Technologies' : 'Ghouls Ltd',
      };
    },
  };
}

function serviceError(code, statusCode) {
  return new ServiceError({ code, message: 'internal detail', statusCode, publicMessage: 'public message' });
}

function installContainer(service) {
  appRuntime.setTenantContainer({ tenantService: service, tenantRepository: {} });
}

function request(port, path, { host = 'acme.tenantos.local', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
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

async function withServer(run) {
  const server = app.listen(0);
  await once(server, 'listening');

  try {
    await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test.beforeEach(() => {
  appRuntime.reset();
});

test('active tenant returns HTTP 200 with three public fields', async () => {
  installContainer(createFakeService());

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant');

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.deepEqual(response.body.data, {
      slug: 'acme',
      name: 'Acme Technologies',
      status: 'active',
    });
  });
});

test('the response has exactly the three approved data fields', async () => {
  installContainer(createFakeService());

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant');

    assert.deepEqual(Object.keys(response.body).sort(), ['data', 'success']);
    assert.deepEqual(Object.keys(response.body.data).sort(), ['name', 'slug', 'status']);
    assert.equal(Object.hasOwn(response.body.data, 'id'), false);
  });
});

test('the returned registry values match the verified tenant', async () => {
  installContainer(
    createFakeService({
      result: {
        id: 'tenant-ghouls-777',
        slug: 'ghouls',
        name: 'Ghouls Ltd',
        status: 'active',
        _internal: { database: 'db_ghouls' },
      },
    })
  );

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant', { host: 'ghouls.tenantos.local' });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.slug, 'ghouls');
    assert.equal(response.body.data.name, 'Ghouls Ltd');
    assert.equal(response.body.data.status, 'active');
    assert.equal(response.raw.includes('tenant-ghouls-777'), false);
  });
});

test('the tenant slug comes from the hostname context', async () => {
  const service = createFakeService();
  installContainer(service);

  await withServer(async (port) => {
    const ghouls = await request(port, '/api/v1/tenant', { host: 'ghouls.tenantos.local' });
    const acme = await request(port, '/api/v1/tenant', { host: 'acme.tenantos.local:5000' });

    assert.equal(ghouls.status, 200);
    assert.equal(ghouls.body.data.slug, 'ghouls');
    assert.equal(acme.status, 200);
    assert.equal(acme.body.data.slug, 'acme');
    assert.deepEqual(service.calls, ['ghouls', 'acme']);
  });
});

test('a client-provided X-Tenant-Slug cannot override the hostname', async () => {
  const service = createFakeService();
  installContainer(service);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant', {
      host: 'acme.tenantos.local',
      headers: { 'X-Tenant-Slug': 'ghouls' },
    });

    assert.equal(response.status, 200);
    assert.deepEqual(service.calls, ['acme']);
    assert.equal(response.body.data.slug, 'acme');
  });
});

test('a query parameter cannot override the hostname', async () => {
  const service = createFakeService();
  installContainer(service);

  await withServer(async (port) => {
    await request(port, '/api/v1/tenant?tenant=ghouls&slug=ghouls', { host: 'acme.tenantos.local' });

    assert.deepEqual(service.calls, ['acme']);
  });
});

test('missing tenant context returns HTTP 400 without a lookup', async () => {
  const service = createFakeService();
  installContainer(service);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant', { host: 'tenantos.local' });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'TENANT_REQUIRED');
    assert.equal(response.body.data, undefined);
    assert.deepEqual(service.calls, []);
  });
});

test('a reserved subdomain never reaches the tenant lookup', async () => {
  const service = createFakeService();
  installContainer(service);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant', { host: 'api.tenantos.local' });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'RESERVED_SUBDOMAIN');
    assert.deepEqual(service.calls, []);
  });
});

test('nested and malformed hostnames return HTTP 400', async () => {
  const service = createFakeService();
  installContainer(service);

  await withServer(async (port) => {
    const nested = await request(port, '/api/v1/tenant', { host: 'a.b.tenantos.local' });
    const malformed = await request(port, '/api/v1/tenant', { host: 'bad_host.tenantos.local' });

    assert.equal(nested.status, 400);
    assert.equal(nested.body.error.code, 'INVALID_HOSTNAME');
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error.code, 'INVALID_HOSTNAME');
    assert.deepEqual(service.calls, []);
  });
});

test('unknown tenant returns HTTP 404', async () => {
  installContainer(createFakeService({ error: serviceError('TENANT_NOT_FOUND', 404) }));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant', { host: 'ghost.tenantos.local' });

    assert.equal(response.status, 404);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'TENANT_NOT_FOUND');
  });
});

test('suspended tenant returns HTTP 403', async () => {
  installContainer(createFakeService({ error: serviceError('TENANT_INACTIVE', 403) }));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant', { host: 'ghouls.tenantos.local' });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'TENANT_INACTIVE');
  });
});

test('provisioning tenant returns HTTP 403', async () => {
  installContainer(createFakeService({ error: serviceError('TENANT_INACTIVE', 403) }));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant', { host: 'newco.tenantos.local' });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'TENANT_INACTIVE');
  });
});

test('database repository failure returns HTTP 503', async () => {
  installContainer(createFakeService({ error: serviceError('TENANT_REPOSITORY_FAILURE', 503) }));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant');

    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, 'TENANT_REPOSITORY_FAILURE');
    assert.equal(response.body.error.message, 'public message');
  });
});

test('missing tenant container returns HTTP 503', async () => {
  // No container installed: the runtime reports "not ready".
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant');

    assert.equal(response.status, 503);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'TENANT_CONTAINER_UNAVAILABLE');
  });
});

test('internal database configuration never appears in the response', async () => {
  installContainer(createFakeService());

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant');

    assert.equal(response.raw.includes('_internal'), false);
    assert.equal(response.raw.includes('db_acme'), false);
    assert.equal(response.raw.includes('credentials'), false);
    assert.equal(response.raw.includes('do-not-expose'), false);
    assert.equal(response.raw.includes('acme.tenantos.local'), false);
  });
});

test('unexpected private fields never appear in the response', async () => {
  installContainer(createFakeService());

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant');

    for (const field of ['plan', 'featureFlags', 'userCount', 'growth', 'ssoLogin']) {
      assert.equal(response.raw.includes(field), false, `${field} must not be exposed`);
    }
  });
});

test('health still works without MongoDB', async () => {
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/health', { host: 'tenantos.local' });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  });
});

test('readiness still reports unavailable dependencies', async () => {
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/health/ready', { host: 'tenantos.local' });

    assert.equal(response.status, 503);
    assert.deepEqual(response.body, {
      success: false,
      data: {
        ready: false,
        dependencies: {
          masterDatabase: 'disconnected',
          tenantContainer: 'uninitialized',
        },
      },
    });
  });
});

test('the tenant context endpoint keeps its old shape', async () => {
  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/context', { host: 'acme.tenantos.local' });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, {
      success: true,
      data: { tenant: { slug: 'acme', hostname: 'acme.tenantos.local' } },
    });
  });
});

test('the candidate context endpoint does not query the registry', async () => {
  const service = createFakeService();
  installContainer(service);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/context', { host: 'acme.tenantos.local' });

    assert.equal(response.status, 200);
    assert.deepEqual(service.calls, []);
  });
});
