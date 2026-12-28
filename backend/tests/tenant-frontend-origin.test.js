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
  frontendOrigin: 'https://acme.example.com',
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

function installContainer(tenantService, authService, permissionService) {
  appRuntime.setTenantContainer({ tenantService, authService,
    permissionService: permissionService || undefined });
}

function request(port, path, { host = 'acme.tenantos.local', headers = {}, body, method = 'PATCH', token = 'valid-token' } = {}) {
  return new Promise((resolve, reject) => {
    const allHeaders = { Host: host, Connection: 'close', ...headers };

    // PATCH requests to /frontend-origin require Origin: tenant frontendOrigin
    if (method === 'PATCH') {
      allHeaders.Origin = allHeaders.Origin ?? 'https://acme.example.com';
    }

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      headers: { Origin: 'https://acme.example.com' },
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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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

// --- RBAC permission middleware (HTTP level) ---

test('PATCH frontend-origin: permission denied returns 403', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: false }) });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'PERMISSION_DENIED');
    assert.equal(tenantService.updateCalls.length, 0);
  });
});

test('PATCH frontend-origin: permission service unavailable returns 500', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 500);
    assert.equal(response.body.error.code, 'AUTHORIZATION_SERVICE_ERROR');
    assert.equal(tenantService.updateCalls.length, 0);
  });
});

test('PATCH frontend-origin: RBAC repository failure returns 500', async () => {
  const tenantService = createFakeTenantService();
  const authService = createFakeAuthService();
  installContainer(tenantService, authService, {
    evaluate: async () => { throw new Error('repository failure'); },
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/tenant/frontend-origin', {
      body: JSON.stringify({ frontendOrigin: 'https://acme.example.com' }),
    });

    assert.equal(response.status, 500);
    assert.equal(response.body.error.code, 'AUTHORIZATION_SERVICE_ERROR');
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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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
  installContainer(tenantService, authService, { evaluate: async () => ({ allowed: true }) });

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

// ============================================================================
// Tenant-aware CORS tests
// ============================================================================

// Tenant with a registered frontendOrigin.
function createTenantOriginService(origin = 'https://acme.example.com') {
  return {
    updateCalls: [],
    getCalls: [],
    async getActiveTenant(slug) {
      this.getCalls.push(slug);
      return {
        id: TENANT_ID,
        slug: SLUG,
        name: 'Acme Technologies',
        status: 'active',
        frontendOrigin: origin,
      };
    },
    async updateFrontendOrigin(params) {
      this.updateCalls.push({ tenantId: params.tenantId, frontendOrigin: params.frontendOrigin });
      return {
        id: TENANT_ID,
        slug: SLUG,
        name: 'Acme Technologies',
        status: 'active',
        frontendOrigin: params.frontendOrigin ?? undefined,
      };
    },
  };
}

function corsRequest(port, pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathname,
        method: 'GET',
        headers: { Host: 'acme.tenantos.local', Connection: 'close', ...headers },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode, headers: res.headers, body: raw });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test('CORS: correct tenant Origin receives Access-Control-Allow-Origin on GET /api/v1/tenant', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {
      Origin: 'https://acme.example.com',
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], 'https://acme.example.com');
    assert.equal(response.headers['access-control-allow-credentials'], 'true');
    assert.ok(response.headers.vary.includes('Origin'));
  });
});

test('CORS: another tenant Origin receives no CORS headers on GET /api/v1/tenant', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {
      Origin: 'https://evil.example.com',
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: unknown Origin receives no permissive CORS headers', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {
      Origin: 'http://not-registered.example.com',
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: missing Origin receives no permissive CORS headers', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {});

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: OPTIONS preflight succeeds for registered Origin on PATCH /api/v1/tenant/frontend-origin', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/api/v1/tenant/frontend-origin',
          method: 'OPTIONS',
          headers: {
            Host: 'acme.tenantos.local',
            Origin: 'https://acme.example.com',
            'Access-Control-Request-Method': 'PATCH',
            'Access-Control-Request-Headers': 'content-type',
          },
          Connection: 'close',
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            resolve({ status: res.statusCode, headers: res.headers, body: raw });
          });
        }
      );
      req.on('error', reject);
      req.end();
    });

    assert.equal(response.status, 204);
    assert.equal(response.headers['access-control-allow-origin'], 'https://acme.example.com');
    assert.equal(response.headers['access-control-allow-credentials'], 'true');
    assert.ok(response.headers.vary.includes('Origin'));
    assert.ok(response.headers['access-control-allow-methods'].includes('PATCH'));
  });
});

test('CORS: OPTIONS preflight fails safely for unregistered Origin', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/api/v1/tenant/frontend-origin',
          method: 'OPTIONS',
          headers: {
            Host: 'acme.tenantos.local',
            Origin: 'https://evil.example.com',
            'Access-Control-Request-Method': 'PATCH',
          },
          Connection: 'close',
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            resolve({ status: res.statusCode, headers: res.headers, body: raw });
          });
        }
      );
      req.on('error', reject);
      req.end();
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: wildcard origin is never used with credentials', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {
      Origin: '*',
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: Vary: Origin is present on tenant-specific responses', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {
      Origin: 'https://acme.example.com',
    });

    assert.equal(response.status, 200);
    assert.ok(response.headers.vary.includes('Origin'));
  });
});

test('CORS: auth and tenant routes behave consistently for same Origin', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    // Tenant route
    const tenantResponse = await corsRequest(port, '/api/v1/tenant', {
      Origin: 'https://acme.example.com',
    });

    // Auth route (login) with same Origin
    const authResponse = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/api/v1/auth/login',
          method: 'POST',
          headers: {
            Host: 'acme.tenantos.local',
            Origin: 'https://acme.example.com',
            'Content-Type': 'application/json',
            Connection: 'close',
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            resolve({ status: res.statusCode, headers: res.headers, body: raw });
          });
        }
      );
      req.on('error', reject);
      req.write(JSON.stringify({ email: 'user@example.com', password: 'test-password' }));
      req.end();
    });

    assert.equal(tenantResponse.headers['access-control-allow-origin'], 'https://acme.example.com');
    assert.equal(authResponse.headers['access-control-allow-origin'], 'https://acme.example.com');
    assert.equal(tenantResponse.headers['access-control-allow-credentials'], 'true');
    assert.equal(authResponse.headers['access-control-allow-credentials'], 'true');
  });
});

// ============================================================================
// Tenant-specific Origin enforcement regression tests
// ============================================================================

test('CORS: Origin matching CLIENT_URL but differing from tenant frontendOrigin is rejected', async () => {
  // CLIENT_URL is http://tenantos.local:5173; tenant frontendOrigin is https://acme.example.com
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {
      Origin: 'http://tenantos.local:5173',
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: Origin matching tenant frontendOrigin receives CORS headers', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {
      Origin: 'https://acme.example.com',
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], 'https://acme.example.com');
    assert.equal(response.headers['access-control-allow-credentials'], 'true');
  });
});

test('CORS: Origin matching another tenant is rejected', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {
      Origin: 'https://ghouls.example.com',
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: missing Origin receives no permissive headers on tenant route', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/tenant', {});

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('PATCH: Origin matching CLIENT_URL but differing from tenant frontendOrigin is rejected', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/api/v1/tenant/frontend-origin',
          method: 'PATCH',
          headers: {
            Host: 'acme.tenantos.local',
            Origin: 'http://tenantos.local:5173',
            'Content-Type': 'application/json',
            Connection: 'close',
            Authorization: 'Bearer valid-token',
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            resolve({ status: res.statusCode, headers: res.headers, body: raw });
          });
        }
      );
      req.on('error', reject);
      req.write(JSON.stringify({ frontendOrigin: 'https://acme.example.com' }));
      req.end();
    });

    assert.equal(response.status, 403);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  });
});

test('PATCH: mismatched Origin is rejected', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/api/v1/tenant/frontend-origin',
          method: 'PATCH',
          headers: {
            Host: 'acme.tenantos.local',
            Origin: 'https://evil.example.com',
            'Content-Type': 'application/json',
            Connection: 'close',
            Authorization: 'Bearer valid-token',
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            resolve({ status: res.statusCode, headers: res.headers, body: raw });
          });
        }
      );
      req.on('error', reject);
      req.write(JSON.stringify({ frontendOrigin: 'https://acme.example.com' }));
      req.end();
    });

    assert.equal(response.status, 403);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  });
});

test('OPTIONS: mismatched Origin on preflight is rejected', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/api/v1/tenant/frontend-origin',
          method: 'OPTIONS',
          headers: {
            Host: 'acme.tenantos.local',
            Origin: 'https://evil.example.com',
            'Access-Control-Request-Method': 'PATCH',
            Connection: 'close',
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            resolve({ status: res.statusCode, headers: res.headers, body: raw });
          });
        }
      );
      req.on('error', reject);
      req.end();
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: global CLIENT_URL headers do not survive on tenant-scoped requests with mismatched Origin', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    // CLIENT_URL is http://tenantos.local:5173, tenant frontendOrigin is https://acme.example.com
    const response = await corsRequest(port, '/api/v1/tenant', {
      Origin: 'http://tenantos.local:5173',
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: global CLIENT_URL behavior preserved for non-tenant endpoints', async () => {
  const tenantService = createTenantOriginService('https://acme.example.com');
  const authService = createFakeAuthService();
  installContainer(tenantService, authService);

  await withServer(async (port) => {
    const response = await corsRequest(port, '/api/v1/health', {
      Origin: 'http://tenantos.local:5173',
    });

    // Non-tenant endpoint should still get CLIENT_URL CORS headers
    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], 'http://tenantos.local:5173');
    assert.equal(response.headers['access-control-allow-credentials'], 'true');
  });
});
