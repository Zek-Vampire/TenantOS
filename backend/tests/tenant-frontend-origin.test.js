'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');
const { OWNER, ADMIN, MEMBER } = require('../src/modules/auth/roles');
const { validateTenantId, validateFrontendOrigin } = require('../src/modules/tenant/tenant.service');

const TENANT_ID = 'tenant-acme-001';
const SLUG = 'acme';

const activeRecord = {
  id: TENANT_ID,
  slug: SLUG,
  name: 'Acme Technologies',
  status: 'active',
  _internal: { database: 'db_acme', credentials: 'do-not-expose' },
  plan: 'growth',
};

function serviceError(code, statusCode) {
  return new ServiceError({ code, message: 'internal detail', statusCode, publicMessage: 'public message' });
}

/**
 * Fake tenant service exposing getActiveTenant (for registry verification) and
 * updateFrontendOrigin (for the frontend-origin endpoint).
 */
function createFakeTenantService({
  result = null,
  error = null,
  updateResult = null,
  updateError = null,
} = {}) {
  const updateCalls = [];
  const getCalls = [];

  return {
    updateCalls,
    getCalls,
    async getActiveTenant(slug) {
      getCalls.push(slug);
      if (error) {
        throw error;
      }
      if (result) {
        return result;
      }
      return { ...activeRecord, slug };
    },
    async updateFrontendOrigin(params) {
      if (updateError) {
        throw updateError;
      }
      const id = validateTenantId(params.tenantId);
      const origin = validateFrontendOrigin(params.frontendOrigin);
      updateCalls.push({ tenantId: id, frontendOrigin: origin });
      if (updateResult) {
        return updateResult;
      }
      return {
        id,
        slug: SLUG,
        name: 'Acme Technologies',
        status: 'active',
        ...(origin !== undefined ? { frontendOrigin: origin } : {}),
      };
    },
  };
}

/**
 * Fake authentication service returning a principal with a role and tenantId.
 */
function createFakeAuthService({ principal = null, error = null } = {}) {
  return {
    async authenticateAccessToken(credentials) {
      if (error) {
        throw error;
      }
      return principal || {
        userId: 'user-001',
        sessionId: 'session-001',
        tenantId: TENANT_ID,
        role: 'owner',
        tokenId: 'token-001',
      };
    },
  };
}

function installContainer(tenantService, authService) {
  appRuntime.setTenantContainer({ tenantService, authService });
}

function request(port, path, { host = 'acme.tenantos.local', headers = {}, body, method = 'PATCH', token = 'valid-token' } = {}) {
  return new Promise((resolve, reject) => {
    const allHeaders = { Host: host, Connection: 'close', ...headers };

    if (token !== undefined && token !== null) {
      allHeaders['Authorization'] = `Bearer ${token}`;
    }

    if (body !== undefined) {
      allHeaders['Content-Type'] = 'application/json';
      allHeaders['Content-Length'] = Buffer.byteLength(body);
    }

    const req = http.request(
      { host: '127.0.0.1', port, path, method, headers: allHeaders },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, body: parsed, raw });
        });
      }
    );

    req.on('error', reject);

    if (body !== undefined) {
      req.write(body);
    }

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

test.after(() => {
  appRuntime.reset();
});

// --- public config and optional origin ---

test('PATCH frontend-origin: owner returns updated public tenant data', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.tenant.slug, SLUG);
    assert.equal(response.body.data.tenant.name, 'Acme Technologies');
    assert.equal(response.body.data.tenant.status, 'active');
    assert.equal(response.body.data.tenant.frontendOrigin, 'https://acme.example.com');
    assert.equal(tenantService.updateCalls.length, 1);
    assert.equal(tenantService.updateCalls[0].tenantId, TENANT_ID);
    assert.equal(tenantService.updateCalls[0].frontendOrigin, 'https://acme.example.com');
  });
});

test('PATCH frontend-origin: admin is allowed', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService({ principal: { userId: 'u2', sessionId: 's2', tenantId: TENANT_ID, role: ADMIN, tokenId: 't2' } });
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://admin.example.com' }),
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.tenant.frontendOrigin, 'https://admin.example.com');
  });
});

test('PATCH frontend-origin: optional origin omitted clears the value', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({}),
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.tenant.frontendOrigin, undefined);
    assert.equal(Object.hasOwn(response.body.data.tenant, 'frontendOrigin'), false);
    assert.equal(tenantService.updateCalls[0].frontendOrigin, undefined);
  });
});

test('PATCH frontend-origin: empty string origin clears the value', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: '' }),
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.tenant.frontendOrigin, undefined);
    assert.equal(tenantService.updateCalls[0].frontendOrigin, undefined);
  });
});

test('PATCH frontend-origin: normalizes an origin with a trailing slash', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com/' }),
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.tenant.frontendOrigin, 'https://acme.example.com/');
  });
});

// --- invalid origins ---

test('PATCH frontend-origin: rejects a non-http(s) scheme', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'ftp://acme.example.com' }),
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'INVALID_FRONTEND_ORIGIN');
    assert.equal(tenantService.updateCalls.length, 0);
  });
});

test('PATCH frontend-origin: rejects an origin with a path', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com/app' }),
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'INVALID_FRONTEND_ORIGIN');
    assert.equal(tenantService.updateCalls.length, 0);
  });
});

test('PATCH frontend-origin: rejects an origin with a query string', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com?x=1' }),
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'INVALID_FRONTEND_ORIGIN');
  });
});

test('PATCH frontend-origin: rejects an origin with credentials', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://user:pass@acme.example.com' }),
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'INVALID_FRONTEND_ORIGIN');
  });
});

test('PATCH frontend-origin: rejects port zero', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'http://acme.example.com:0' }),
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'INVALID_FRONTEND_ORIGIN');
  });
});

test('PATCH frontend-origin: rejects a non-URL value', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'not-a-url' }),
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'INVALID_FRONTEND_ORIGIN');
  });
});

// --- cross-tenant isolation ---

test('PATCH frontend-origin: rejects a principal whose tenant does not match the host tenant', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService({
    principal: { userId: 'u2', sessionId: 's2', tenantId: 'tenant-other-001', role: OWNER, tokenId: 't2' },
  });
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
    assert.equal(tenantService.updateCalls.length, 0);
  });
});

// --- authentication ---

test('PATCH frontend-origin: missing bearer token returns 401', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
      headers: {},
      token: null,
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
    assert.equal(tenantService.updateCalls.length, 0);
  });
});

test('PATCH frontend-origin: rejected credential returns 401', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService({ error: new Error('invalid token') });
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
    assert.equal(tenantService.updateCalls.length, 0);
  });
});

// --- authorization ---

test('PATCH frontend-origin: member is forbidden', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService({ principal: { userId: 'u3', sessionId: 's3', tenantId: TENANT_ID, role: MEMBER, tokenId: 't3' } });
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
    assert.equal(tenantService.updateCalls.length, 0);
  });
});

// --- missing / inactive tenants ---

test('PATCH frontend-origin: missing tenant returns 404', async () => {
  const tenantService = createFakeTenantService({ error: serviceError('TENANT_NOT_FOUND', 404) });
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'TENANT_NOT_FOUND');
  });
});

test('PATCH frontend-origin: inactive tenant returns 403', async () => {
  const tenantService = createFakeTenantService({ error: serviceError('TENANT_INACTIVE', 403) });
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'TENANT_INACTIVE');
  });
});

// --- private-field protection and verified-id-only ---

test('PATCH frontend-origin: never exposes private fields', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.raw.includes('_internal'), false);
    assert.equal(response.raw.includes('db_acme'), false);
    assert.equal(response.raw.includes('credentials'), false);
    assert.equal(response.raw.includes('do-not-expose'), false);
    assert.equal(response.raw.includes('plan'), false);
    assert.equal(response.raw.includes('growth'), false);
  });
});

test('PATCH frontend-origin: uses the verified tenant id, not a body-supplied id', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 200);
    // The service was invoked with the verified tenant id, never a body-supplied one.
    assert.equal(tenantService.updateCalls.length, 1);
    assert.equal(tenantService.updateCalls[0].tenantId, TENANT_ID);
    assert.equal(response.body.data.tenant.frontendOrigin, 'https://acme.example.com');
  });
});

// --- request body validation ---

test('PATCH frontend-origin: rejects unknown body fields', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com', tenantId: 'tenant-other-001', role: 'admin' }),
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
    assert.equal(tenantService.updateCalls.length, 0);
  });
});

test('PATCH frontend-origin: missing body clears origin', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      method: 'PATCH',
      headers: {},
      body: undefined,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.tenant.frontendOrigin, undefined);
    assert.equal(tenantService.updateCalls[0].frontendOrigin, undefined);
  });
});

test('PATCH frontend-origin: empty body clears origin', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({}),
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.tenant.frontendOrigin, undefined);
    assert.equal(tenantService.updateCalls[0].frontendOrigin, undefined);
  });
});
