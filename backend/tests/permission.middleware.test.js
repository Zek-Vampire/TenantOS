'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const express = require('express');
const fs = require('node:fs');

const { requirePermission } = require('../src/middleware/permission.middleware');
const errorHandler = require('../src/middleware/error.middleware');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');
const config = require('../src/config/env');

const verifiedTenant = Object.freeze({
  id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
});

const principal = (overrides = {}) => ({
  userId: 'user-1',
  sessionId: 'session-1',
  tenantId: 'tenant-acme-001',
  role: 'member',
  tokenId: 'token-1',
  ...overrides,
});

const request = ({ tenant = verifiedTenant, headers = {}, ...rest } = {}) => {
  const req = { ...rest };
  if (tenant !== undefined) {
    req.tenant = tenant;
  }
  req.headers = headers;
  return req;
};

const run = (middleware, req) =>
  new Promise((resolve) => {
    middleware(req, {}, (error) => resolve(error));
  });

function assertServiceError(error, { statusCode, code, publicMessage }) {
  assert.ok(error instanceof ServiceError);
  assert.equal(error.statusCode, statusCode);
  assert.equal(error.code, code);
  assert.equal(error.getPublicMessage(), publicMessage);
}

function assertGenericAuthRequired(error) {
  assertServiceError(error, {
    statusCode: 401,
    code: 'AUTHENTICATION_REQUIRED',
    publicMessage: 'Authentication required',
  });
}

function assertPermissionDenied(error) {
  assertServiceError(error, {
    statusCode: 403,
    code: 'PERMISSION_DENIED',
    publicMessage: 'Forbidden',
  });
}

function assertTenantContextRequired(error) {
  assertServiceError(error, {
    statusCode: 403,
    code: 'TENANT_CONTEXT_REQUIRED',
    publicMessage: 'Tenant context is required',
  });
}

function assertAuthorizationServiceError(error) {
  assertServiceError(error, {
    statusCode: 500,
    code: 'AUTHORIZATION_SERVICE_ERROR',
    publicMessage: 'Authorization service is unavailable',
  });
}

test.beforeEach(() => {
  appRuntime.reset();
});

test.after(() => {
  appRuntime.reset();
});

const installPermissionService = (evaluator) => {
  appRuntime.setTenantContainer({
    tenantService: { async getActiveTenant() { return null; } },
    permissionService: { evaluate: evaluator },
  });
};

// --- configuration -------------------------------------------------------

test('permission: requirePermission is exported as a function', () => {
  assert.equal(typeof requirePermission, 'function');
});

test('permission: invalid configuration throws TypeError', () => {
  const invalidConfigs = [
    () => requirePermission(null),
    () => requirePermission(undefined),
    () => requirePermission('users:invite'),
    () => requirePermission(42),
    () => requirePermission([]),
    () => requirePermission({}),
    () => requirePermission({ resource: '', action: 'invite' }),
    () => requirePermission({ resource: '   ', action: 'invite' }),
    () => requirePermission({ resource: 'users', action: '' }),
    () => requirePermission({ resource: 'users', action: '   ' }),
    () => requirePermission({ resource: 42, action: 'invite' }),
    () => requirePermission({ resource: 'users', action: null }),
  ];

  for (const build of invalidConfigs) {
    assert.throws(build, TypeError);
  }
});

test('permission: valid configuration is accepted', () => {
  const middleware = requirePermission({ resource: 'users', action: 'invite' });
  assert.equal(typeof middleware, 'function');
});

// --- 401: missing or invalid authentication -----------------------------

test('permission: missing req.auth returns 401 AUTHENTICATION_REQUIRED', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const error = await run(requirePermission({ resource: 'users', action: 'invite' }), {});

  assertGenericAuthRequired(error);
});

test('permission: null, array, and primitive req.auth values return 401', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const invalidPrincipals = [null, [], ['admin'], 'admin', 42, true, {}];

  for (const auth of invalidPrincipals) {
    const error = await run(
      requirePermission({ resource: 'users', action: 'invite' }),
      { auth }
    );
    assertGenericAuthRequired(error);
  }
});

test('permission: principal with missing userId returns 401', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const incomplete = { ...principal() };
  delete incomplete.userId;

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: incomplete }
  );
  assertGenericAuthRequired(error);
});

test('permission: principal with missing tenantId returns 401', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const incomplete = { ...principal() };
  delete incomplete.tenantId;

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: incomplete }
  );
  assertGenericAuthRequired(error);
});

test('permission: principal with missing role returns 401', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const incomplete = { ...principal() };
  delete incomplete.role;

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: incomplete }
  );
  assertGenericAuthRequired(error);
});

test('permission: principal with empty userId returns 401', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal({ userId: '' }) }
  );
  assertGenericAuthRequired(error);
});

test('permission: inherited principal fields are not accepted', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const inherited = Object.create(principal());
  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: inherited }
  );
  assertGenericAuthRequired(error);
});

test('permission: principal with accessor userId returns 401', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const withAccessor = Object.defineProperty({}, 'userId', {
    get() { return 'user-1'; },
    enumerable: true,
    configurable: true,
  });
  withAccessor.tenantId = 'tenant-acme-001';
  withAccessor.role = 'member';

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: withAccessor }
  );
  assertGenericAuthRequired(error);
});

// --- 403: missing tenant context ---------------------------------------

test('permission: missing req.tenant returns 403 TENANT_CONTEXT_REQUIRED', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: undefined }
  );
  assertTenantContextRequired(error);
});

test('permission: null req.tenant returns 403 TENANT_CONTEXT_REQUIRED', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: null }
  );
  assertTenantContextRequired(error);
});

test('permission: non-frozen tenant returns 403 TENANT_CONTEXT_REQUIRED', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const mutableTenant = { id: 'tenant-acme-001', slug: 'acme', name: 'Acme', status: 'active' };
  assert.equal(Object.isFrozen(mutableTenant), false);

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: mutableTenant }
  );
  assertTenantContextRequired(error);
});

test('permission: tenant with missing id returns 403 TENANT_CONTEXT_REQUIRED', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const badTenant = Object.freeze({ slug: 'acme', name: 'Acme', status: 'active' });
  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: badTenant }
  );
  assertTenantContextRequired(error);
});

// --- 403: cross-tenant attempt ------------------------------------------

test('permission: cross-tenant principal returns 403 PERMISSION_DENIED', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const crossTenantAuth = principal({ tenantId: 'tenant-other-999' });
  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: crossTenantAuth, tenant: verifiedTenant }
  );
  assertPermissionDenied(error);
});

// --- permission granted -------------------------------------------------

test('permission: allowed result calls next once without error', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );

  assert.equal(error, undefined);
});

test('permission: correct evaluator payload is passed', async () => {
  const calls = [];
  installPermissionService(async (payload) => {
    calls.push(payload);
    return { allowed: true };
  });

  const expectedPayload = {
    principal: {
      userId: 'user-1',
      tenantId: 'tenant-acme-001',
      role: 'member',
    },
    resource: 'users',
    action: 'invite',
  };

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );

  assert.equal(error, undefined);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], expectedPayload);
});

test('permission: synchronous evaluator with allowed result works', async () => {
  installPermissionService(() => ({ allowed: true }));

  const error = await run(
    requirePermission({ resource: 'tenants', action: 'read' }),
    { auth: principal(), tenant: verifiedTenant }
  );

  assert.equal(error, undefined);
});

// --- permission denied --------------------------------------------------

test('permission: denied result returns 403 PERMISSION_DENIED', async () => {
  installPermissionService(async () => ({ allowed: false }));

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );
  assertPermissionDenied(error);
});

// --- malformed evaluator result -----------------------------------------

test('permission: null result from evaluator fails closed with 500', async () => {
  installPermissionService(async () => null);

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );
  assertAuthorizationServiceError(error);
});

test('permission: result without allowed field fails closed with 500', async () => {
  installPermissionService(async () => ({ denied: false }));

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );
  assertAuthorizationServiceError(error);
});

test('permission: result with non-boolean allowed fails closed with 500', async () => {
  installPermissionService(async () => ({ allowed: 'yes' }));

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );
  assertAuthorizationServiceError(error);
});

test('permission: array result from evaluator fails closed with 500', async () => {
  installPermissionService(async () => [{ allowed: true }]);

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );
  assertAuthorizationServiceError(error);
});

// --- evaluator operational errors ---------------------------------------

test('permission: evaluator throwing operational ServiceError returns 500 AUTHORIZATION_SERVICE_ERROR', async () => {
  const operational = new ServiceError({
    code: 'PERMISSION_REPOSITORY_FAILURE',
    message: 'Permission lookup failed for private_db',
    statusCode: 503,
    publicMessage: 'Unable to evaluate permission',
    cause: new Error('private repository cause'),
  });

  installPermissionService(async () => {
    throw operational;
  });

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );

  // All evaluator failures become 500 AUTHORIZATION_SERVICE_ERROR.
  assertAuthorizationServiceError(error);

  // Original error is preserved internally as cause (non-enumerable) but not
  // exposed publicly.
  assert.equal(error.cause, operational);
  assert.equal(Object.prototype.propertyIsEnumerable.call(error, 'cause'), false);

  const raw = JSON.stringify(error.toJSON());
  assert.equal(raw.includes('PERMISSION_REPOSITORY_FAILURE'), false);
  assert.equal(raw.includes('Permission lookup failed'), false);
  assert.equal(raw.includes('private_db'), false);
  assert.equal(raw.includes('private repository cause'), false);
  assert.equal(raw.includes('cause'), false);
  assert.equal(raw.includes('internalMessage'), false);
});

test('permission: evaluator throwing non-ServiceError returns 500 AUTHORIZATION_SERVICE_ERROR', async () => {
  installPermissionService(async () => {
    throw new Error('Unexpected evaluator failure');
  });

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );
  assertAuthorizationServiceError(error);
});

// --- public envelope does not leak internal diagnostics -------------------

test('permission: public error envelope hides original internal error details', async () => {
  const operational = new ServiceError({
    code: 'PERMISSION_REPOSITORY_FAILURE',
    message: 'Permission lookup failed for private_db',
    statusCode: 503,
    publicMessage: 'Unable to evaluate permission',
    cause: new Error('private repository cause'),
  });

  installPermissionService(async () => {
    throw operational;
  });

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );

  assert.equal(error.statusCode, 500);
  assert.equal(error.code, 'AUTHORIZATION_SERVICE_ERROR');
  assert.equal(error.getPublicMessage(), 'Authorization service is unavailable');

  const serialized = error.toJSON();
  assert.deepEqual(Object.keys(serialized).sort(), ['error', 'success']);
  assert.equal(serialized.success, false);
  assert.equal(serialized.error.code, 'AUTHORIZATION_SERVICE_ERROR');
  assert.equal(serialized.error.message, 'Authorization service is unavailable');
  assert.equal(serialized.error.stack, undefined);
});

// --- permission service unavailable -------------------------------------

test('permission: missing permission service returns 500 AUTHORIZATION_SERVICE_ERROR', async () => {
  appRuntime.setTenantContainer({
    tenantService: { async getActiveTenant() { return null; } },
  });

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );
  assertAuthorizationServiceError(error);
});

test('permission: permission service without evaluate returns 500', async () => {
  appRuntime.setTenantContainer({
    tenantService: { async getActiveTenant() { return null; } },
    permissionService: {},
  });

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    { auth: principal(), tenant: verifiedTenant }
  );
  assertAuthorizationServiceError(error);
});

// --- immutability -------------------------------------------------------

test('permission: frozen req.auth is not mutated', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const auth = Object.freeze(principal());
  const snapshot = { ...auth };
  const req = { auth, tenant: verifiedTenant };

  const error = await run(
    requirePermission({ resource: 'users', action: 'invite' }),
    req
  );

  assert.equal(error, undefined);
  assert.equal(req.auth, auth);
  assert.equal(Object.isFrozen(req.auth), true);
  assert.deepEqual(req.auth, snapshot);
});

// --- Express integration ------------------------------------------------

function requestOverHttp(port, requestPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: requestPath,
        method: 'GET',
        headers: { Host: 'acme.tenantos.local', Connection: 'close', ...headers },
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

function assertErrorEnvelope(response, expectedStatus, expectedCode, expectedMessage) {
  assert.equal(response.status, expectedStatus);
  assert.equal(response.body.success, false);
  assert.deepEqual(Object.keys(response.body).sort(), ['error', 'success']);
  assert.equal(response.body.error.code, expectedCode);
  assert.equal(response.body.error.message, expectedMessage);

  const errorKeys = Object.keys(response.body.error).sort();
  if (config.isDevelopment) {
    assert.equal(errorKeys.every((key) => ['code', 'message', 'stack'].includes(key)), true);
  } else {
    assert.deepEqual(errorKeys, ['code', 'message']);
  }
}

test('permission integration: granted permission returns 200', async () => {
  let handlerCalls = 0;
  installPermissionService(async () => ({ allowed: true }));

  const mini = express();
  mini.use((req, res, next) => {
    req.tenant = verifiedTenant;
    req.auth = Object.freeze(principal());
    next();
  });
  mini.get(
    '/protected',
    requirePermission({ resource: 'users', action: 'invite' }),
    (req, res) => {
      handlerCalls += 1;
      res.status(200).json({ success: true });
    }
  );
  mini.use(errorHandler);

  const server = mini.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const port = server.address().port;
    const response = await requestOverHttp(port, '/protected', {
      Authorization: 'Bearer token-123',
    });

    assert.equal(response.status, 200);
    assert.equal(handlerCalls, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('permission integration: denied permission returns 403 PERMISSION_DENIED', async () => {
  let handlerCalls = 0;
  installPermissionService(async () => ({ allowed: false }));

  const mini = express();
  mini.use((req, res, next) => {
    req.tenant = verifiedTenant;
    req.auth = Object.freeze(principal());
    next();
  });
  mini.get(
    '/protected',
    requirePermission({ resource: 'users', action: 'invite' }),
    (req, res) => {
      handlerCalls += 1;
      res.status(200).json({ success: true });
    }
  );
  mini.use(errorHandler);

  const server = mini.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const port = server.address().port;
    const response = await requestOverHttp(port, '/protected', {
      Authorization: 'Bearer token-123',
    });

    assertErrorEnvelope(response, 403, 'PERMISSION_DENIED', 'Forbidden');
    assert.equal(handlerCalls, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('permission integration: cross-tenant principal returns 403 and evaluator is not called', async () => {
  let evaluatorCalls = 0;
  appRuntime.setTenantContainer({
    tenantService: { async getActiveTenant() { return null; } },
    permissionService: {
      evaluate: async () => {
        evaluatorCalls += 1;
        return { allowed: true };
      },
    },
  });

  const crossTenantAuth = Object.freeze(principal({ tenantId: 'tenant-other-999' }));
  const mini = express();
  mini.use((req, res, next) => {
    req.tenant = verifiedTenant;
    req.auth = crossTenantAuth;
    next();
  });
  mini.get(
    '/protected',
    requirePermission({ resource: 'users', action: 'invite' }),
    (req, res) => res.status(200).json({ success: true })
  );
  mini.use(errorHandler);

  const server = mini.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const port = server.address().port;
    const response = await requestOverHttp(port, '/protected', {
      Authorization: 'Bearer token-123',
    });

    assertErrorEnvelope(response, 403, 'PERMISSION_DENIED', 'Forbidden');
    assert.equal(evaluatorCalls, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('permission integration: missing tenant context returns 403 TENANT_CONTEXT_REQUIRED', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const mini = express();
  mini.use((req, res, next) => {
    req.auth = Object.freeze(principal());
    // No req.tenant set
    next();
  });
  mini.get(
    '/protected',
    requirePermission({ resource: 'users', action: 'invite' }),
    (req, res) => res.status(200).json({ success: true })
  );
  mini.use(errorHandler);

  const server = mini.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const port = server.address().port;
    const response = await requestOverHttp(port, '/protected', {
      Authorization: 'Bearer token-123',
    });

    assertErrorEnvelope(response, 403, 'TENANT_CONTEXT_REQUIRED', 'Tenant context is required');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('permission integration: missing authentication returns 401 AUTHENTICATION_REQUIRED', async () => {
  installPermissionService(async () => ({ allowed: true }));

  const mini = express();
  mini.use((req, res, next) => {
    // No req.auth set
    req.tenant = verifiedTenant;
    next();
  });
  mini.get(
    '/protected',
    requirePermission({ resource: 'users', action: 'invite' }),
    (req, res) => res.status(200).json({ success: true })
  );
  mini.use(errorHandler);

  const server = mini.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const port = server.address().port;
    const response = await requestOverHttp(port, '/protected', {
      Authorization: 'Bearer token-123',
    });

    assertErrorEnvelope(response, 401, 'AUTHENTICATION_REQUIRED', 'Authentication required');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// --- no direct database access ------------------------------------------

test('permission: middleware does not access database directly', () => {
  const moduleSource = fs
    .readFileSync(require.resolve('../src/middleware/permission.middleware.js'), 'utf8');

  const requireCalls = moduleSource.match(/require\(['"][^'"]+['"]\)/g) || [];
  for (const call of requireCalls) {
    assert.ok(
      call.includes('app-runtime') || call.includes('service-error'),
      `Unexpected require: ${call}`
    );
  }
});
