'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const http = require('node:http');
const { once } = require('node:events');
const express = require('express');

const { authenticate } = require('../src/middleware/auth.middleware');
const { requireRole } = require('../src/middleware/authorization.middleware');
const {
  tenantResolution,
  requireTenant,
  registryTenantResolution,
} = require('../src/middleware/tenant-resolution.middleware');
const errorHandler = require('../src/middleware/error.middleware');
const config = require('../src/config/env');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');
const { createAuthService } = require('../src/modules/auth/auth.service');
const { createTokenService } = require('../src/modules/auth/access');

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

const run = (req) =>
  new Promise((resolve) => {
    authenticate(req, {}, (error) => resolve(error));
  });

const tenantServiceStub = {
  async getActiveTenant() {
    return null;
  },
};

const installAuthService = (authService) => {
  appRuntime.setTenantContainer({ tenantService: tenantServiceStub, authService });
};

const installService = (fn) => {
  const calls = [];
  const authService = {
    async authenticateAccessToken(credentials) {
      calls.push(credentials);
      return fn(credentials);
    },
  };
  installAuthService(authService);
  return calls;
};

function assertServiceError(error, { statusCode, code, publicMessage }) {
  assert.ok(error instanceof ServiceError);
  assert.equal(error.statusCode, statusCode);
  assert.equal(error.code, code);
  assert.equal(error.getPublicMessage(), publicMessage);
}

function assertGenericUnauthorized(error) {
  assertServiceError(error, {
    statusCode: 401,
    code: 'UNAUTHORIZED',
    publicMessage: 'Authentication required',
  });
}

test.beforeEach(() => {
  appRuntime.reset();
});

test.after(() => {
  appRuntime.reset();
});

// --- exports -------------------------------------------------------------

test('auth middleware: module exports exactly authenticate', () => {
  const moduleExports = require('../src/middleware/auth.middleware');

  assert.deepEqual(Object.keys(moduleExports), ['authenticate']);
  assert.equal(typeof moduleExports.authenticate, 'function');
});

// --- credential extraction ----------------------------------------------

test('auth middleware: missing Authorization header returns generic 401', async () => {
  const calls = installService(() => principal());

  const error = await run(request());

  assert.equal(calls.length, 0);
  assertGenericUnauthorized(error);
});

test('auth middleware: wrong authorization scheme returns generic 401', async () => {
  const calls = installService(() => principal());

  for (const authorization of ['Basic dXNlcjpwYXNz', 'Token token-123', 'BearerToken', 'Token']) {
    const error = await run(request({ headers: { authorization } }));

    assertGenericUnauthorized(error);
  }

  assert.equal(calls.length, 0);
});

test('auth middleware: empty or malformed Bearer token returns generic 401', async () => {
  const calls = installService(() => principal());

  for (const authorization of ['Bearer', 'Bearer ', 'Bearer    ', 'Bearer  token with spaces', 'Bearer token, Bearer token-2', '', '   ']) {
    const error = await run(request({ headers: { authorization } }));

    assertGenericUnauthorized(error);
  }

  const nonStringHeader = await run(request({ headers: { authorization: ['Bearer token-123'] } }));
  assertGenericUnauthorized(nonStringHeader);

  assert.equal(calls.length, 0);
});

test('auth middleware: valid Bearer token calls the service with token and tenant id', async () => {
  const calls = installService(() => principal());

  const error = await run(request({ headers: { authorization: 'Bearer token-123' } }));

  assert.equal(error, undefined);
  assert.deepEqual(calls, [{ accessToken: 'token-123', tenantId: 'tenant-acme-001' }]);
});

test('auth middleware: Bearer scheme is case-insensitive and allows extra spaces', async () => {
  for (const authorization of ['bearer token-123', 'BEARER token-123', 'bEaReR   token-123']) {
    appRuntime.reset();
    const calls = installService(() => principal());

    const error = await run(request({ headers: { authorization } }));

    assert.equal(error, undefined, `${authorization} must be accepted`);
    assert.deepEqual(calls, [{ accessToken: 'token-123', tenantId: 'tenant-acme-001' }]);
  }
});

test('auth middleware: no credential is read from body, query, cookies, or unrelated headers', async () => {
  const calls = installService(() => principal());

  const error = await run(
    request({
      body: { accessToken: 'body-token', token: 'body-token', role: 'admin' },
      query: { accessToken: 'query-token', token: 'query-token' },
      headers: {
        cookie: 'tenantos_refresh=cookie-token',
        'x-access-token': 'header-token',
        'x-auth-token': 'header-token',
        'x-tenant-id': 'other-tenant',
        'x-role': 'admin',
      },
    })
  );

  assertGenericUnauthorized(error);
  assert.equal(calls.length, 0);
});

// --- verified tenant requirement ----------------------------------------

test('auth middleware: missing verified tenant returns generic 401 without calling the service', async () => {
  const calls = installService(() => principal());

  const error = await run({ headers: { authorization: 'Bearer token-123' } });

  assertGenericUnauthorized(error);
  assert.equal(calls.length, 0);
});

test('auth middleware: invalid tenant identity returns generic 401 without calling the service', async () => {
  const calls = installService(() => principal());

  const invalidTenants = [
    null,
    [],
    ['tenant-acme-001'],
    'tenant-acme-001',
    {},
    { id: '' },
    { id: '   ' },
    { id: 42 },
    Object.create({ id: 'tenant-acme-001' }),
  ];

  for (const tenant of invalidTenants) {
    const error = await run({
      tenant,
      headers: { authorization: 'Bearer token-123' },
    });

    assertGenericUnauthorized(error);
  }

  assert.equal(calls.length, 0);
});

test('auth middleware: a valid frozen tenant is accepted', async () => {
  const calls = installService(() => principal());

  const req = request({ headers: { authorization: 'Bearer token-123' } });
  const error = await run(req);

  assert.equal(error, undefined);
  assert.equal(Object.isFrozen(verifiedTenant), true);
  assert.deepEqual(calls, [{ accessToken: 'token-123', tenantId: 'tenant-acme-001' }]);
  assert.equal(req.auth.tenantId, 'tenant-acme-001');
});

test('auth middleware: a valid-looking but mutable tenant is rejected with generic 401', async () => {
  const calls = installService(() => principal());

  const mutableTenants = [
    { id: 'tenant-acme-001', slug: 'acme', name: 'Acme Technologies', status: 'active' },
    { id: 'tenant-acme-001' },
  ];

  for (const tenant of mutableTenants) {
    assert.equal(Object.isFrozen(tenant), false);

    const req = request({ tenant, headers: { authorization: 'Bearer token-123' } });
    const error = await run(req);

    assertGenericUnauthorized(error);
    assert.equal(Object.hasOwn(req, 'auth'), false);
  }

  assert.equal(calls.length, 0);
});

test('auth middleware: a frozen tenant with a valid own data id is accepted', async () => {
  const calls = installService(() => principal());
  const frozenTenant = Object.freeze({ id: 'tenant-acme-001', slug: 'acme' });
  const descriptor = Object.getOwnPropertyDescriptor(frozenTenant, 'id');

  assert.equal(Object.isFrozen(frozenTenant), true);
  assert.equal(Object.hasOwn(descriptor, 'value'), true);
  assert.equal(descriptor.value, 'tenant-acme-001');

  const req = request({ tenant: frozenTenant, headers: { authorization: 'Bearer token-123' } });
  const error = await run(req);

  assert.equal(error, undefined);
  assert.deepEqual(calls, [{ accessToken: 'token-123', tenantId: 'tenant-acme-001' }]);
  assert.equal(req.auth.tenantId, 'tenant-acme-001');
});

test('auth middleware: a frozen tenant with an accessor getter for id is rejected with generic 401', async () => {
  const calls = installService(() => principal());
  const accessorTenant = Object.freeze({
    get id() {
      return 'tenant-acme-001';
    },
  });

  assert.equal(Object.isFrozen(accessorTenant), true);
  assert.equal(typeof Object.getOwnPropertyDescriptor(accessorTenant, 'id').get, 'function');

  const req = request({ tenant: accessorTenant, headers: { authorization: 'Bearer token-123' } });
  const error = await run(req);

  assertGenericUnauthorized(error);
  assert.equal(Object.hasOwn(req, 'auth'), false);
  assert.equal(calls.length, 0);
});

test('auth middleware: a frozen tenant with missing or inherited id is rejected with generic 401', async () => {
  const calls = installService(() => principal());

  const missingId = Object.freeze({ slug: 'acme' });
  const inheritedId = Object.freeze(Object.create({ id: 'tenant-acme-001' }));

  assert.equal(Object.isFrozen(missingId), true);
  assert.equal(Object.isFrozen(inheritedId), true);
  assert.equal(Object.hasOwn(inheritedId, 'id'), false);

  for (const tenant of [missingId, inheritedId]) {
    const req = request({ tenant, headers: { authorization: 'Bearer token-123' } });
    const error = await run(req);

    assertGenericUnauthorized(error);
    assert.equal(Object.hasOwn(req, 'auth'), false);
  }

  assert.equal(calls.length, 0);
});

// --- service configuration ----------------------------------------------

test('auth middleware: missing authService is an operational configuration error', async () => {
  appRuntime.setTenantContainer({ tenantService: tenantServiceStub });

  const error = await run(request({ headers: { authorization: 'Bearer token-123' } }));

  assertServiceError(error, {
    statusCode: 500,
    code: 'SERVICE_CONFIGURATION_ERROR',
    publicMessage: 'Authentication service is unavailable',
  });
});

test('auth middleware: missing authenticateAccessToken function is an operational configuration error', async () => {
  for (const authService of [{}, { authenticateAccessToken: 'not-a-function' }, { authenticateAccessToken: null }, null, 'service']) {
    appRuntime.reset();
    installAuthService(authService);

    const error = await run(request({ headers: { authorization: 'Bearer token-123' } }));

    assertServiceError(error, {
      statusCode: 500,
      code: 'SERVICE_CONFIGURATION_ERROR',
      publicMessage: 'Authentication service is unavailable',
    });
  }
});

test('auth middleware: unavailable runtime container returns controlled 503', async () => {
  const error = await run(request({ headers: { authorization: 'Bearer token-123' } }));

  assertServiceError(error, {
    statusCode: 503,
    code: 'TENANT_CONTAINER_UNAVAILABLE',
    publicMessage: 'Tenant service is not ready',
  });
});

// --- service rejections and operational errors --------------------------

test('auth middleware: authentication service rejection returns generic 401 without leaking details', async () => {
  installService(() => {
    throw new ServiceError({
      code: 'INVALID_CREDENTIALS',
      message: 'Token signature mismatch for secret payload',
      statusCode: 401,
      publicMessage: 'Wrong email or password',
    });
  });

  const error = await run(request({ headers: { authorization: 'Bearer super-secret-token' } }));

  assertGenericUnauthorized(error);
  assert.equal(error.getPublicMessage().includes('secret'), false);
  assert.equal(error.message.includes('secret'), false);
});

test('auth middleware: untrusted service rejection is masked as generic 401', async () => {
  installService(() => {
    throw new Error('User not found in tenant database');
  });

  const error = await run(request({ headers: { authorization: 'Bearer token-123' } }));

  assertGenericUnauthorized(error);
  assert.equal(error.message, 'Authentication required');
  assert.equal(error.message.includes('User not found'), false);
  assert.equal(Object.hasOwn(error, 'cause'), true);
  assert.equal(error.cause, undefined);
});

test('auth middleware: client errors from the service are masked as generic 401', async () => {
  const clientErrors = [
    new ServiceError({
      code: 'TENANT_NOT_FOUND',
      message: 'Tenant not found',
      statusCode: 404,
      publicMessage: 'Tenant not found',
    }),
    new ServiceError({
      code: 'FORBIDDEN',
      message: 'Role is not permitted',
      statusCode: 403,
      publicMessage: 'Forbidden',
    }),
  ];

  for (const serviceError of clientErrors) {
    appRuntime.reset();
    installService(() => {
      throw serviceError;
    });

    const error = await run(request({ headers: { authorization: 'Bearer token-123' } }));

    assertGenericUnauthorized(error);
  }
});

test('auth middleware: trusted operational ServiceErrors are preserved, not reported as invalid credentials', async () => {
  const operationalErrors = [
    new ServiceError({
      code: 'TENANT_REPOSITORY_FAILURE',
      message: 'Session lookup failed for private_db',
      statusCode: 503,
      publicMessage: 'Unable to look up session',
      cause: new Error('private repository cause'),
    }),
    new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Auth service misconfigured',
      statusCode: 500,
      publicMessage: 'Authentication service is unavailable',
    }),
  ];

  for (const serviceError of operationalErrors) {
    appRuntime.reset();
    installService(() => {
      throw serviceError;
    });

    const error = await run(request({ headers: { authorization: 'Bearer token-123' } }));

    assert.equal(error, serviceError);
    assert.equal(error.statusCode, serviceError.statusCode);
    assert.equal(error.code, serviceError.code);
    assert.equal(error.getPublicMessage(), serviceError.getPublicMessage());
    assert.equal(error.message, serviceError.getPublicMessage());
    assert.equal(error.internalMessage, serviceError.internalMessage);
    assert.equal(Object.hasOwn(error, 'internalMessage'), true);
    assert.equal(Object.hasOwn(error, 'cause'), true);
    assert.equal(Object.prototype.propertyIsEnumerable.call(error, 'internalMessage'), false);
    assert.equal(Object.prototype.propertyIsEnumerable.call(error, 'cause'), false);
  }
});

test('auth middleware: an operational 5xx reaches the error handler with its status and hides diagnostics', async () => {
  const operational = new ServiceError({
    code: 'AUTH_REPOSITORY_FAILURE',
    message: 'session lookup failed for private_db',
    statusCode: 503,
    publicMessage: 'Authentication unavailable',
    cause: new Error('private repository cause'),
  });
  installService(() => {
    throw operational;
  });

  const error = await run(request({ headers: { authorization: 'Bearer token-123' } }));
  let statusCode;
  let body;
  const originalError = console.error;
  console.error = () => {};

  try {
    errorHandler(
      error,
      { method: 'GET', originalUrl: '/protected' },
      {
        status(code) {
          statusCode = code;
          return this;
        },
        json(payload) {
          body = payload;
          return this;
        },
      },
      () => {}
    );
  } finally {
    console.error = originalError;
  }

  assert.equal(statusCode, 503);
  assert.equal(body.success, false);
  assert.equal(body.error.code, 'AUTH_REPOSITORY_FAILURE');
  assert.equal(body.error.message, 'Authentication unavailable');
  assert.equal(Object.hasOwn(body.error, 'stack'), config.isDevelopment);

  const raw = JSON.stringify(body);
  for (const secret of [
    'session lookup failed',
    'private_db',
    'private repository cause',
    'internalMessage',
    'cause',
  ]) {
    assert.equal(raw.includes(secret), false, `response leaked: ${secret}`);
  }
});

// --- principal validation -----------------------------------------------

test('auth middleware: malformed principal returns generic 401', async () => {
  const malformedPrincipals = [null, undefined, [], ['user-1'], 'principal', 42, true];

  for (const value of malformedPrincipals) {
    appRuntime.reset();
    installService(() => value);

    const req = request({ headers: { authorization: 'Bearer token-123' } });
    const error = await run(req);

    assertGenericUnauthorized(error);
    assert.equal(Object.hasOwn(req, 'auth'), false);
  }
});

test('auth middleware: principal with missing fields returns generic 401', async () => {
  const valid = principal();

  for (const field of ['userId', 'sessionId', 'tenantId', 'role', 'tokenId']) {
    appRuntime.reset();
    const incomplete = { ...valid };
    delete incomplete[field];
    installService(() => incomplete);

    const req = request({ headers: { authorization: 'Bearer token-123' } });
    const error = await run(req);

    assertGenericUnauthorized(error);
    assert.equal(Object.hasOwn(req, 'auth'), false);
  }
});

test('auth middleware: principal with empty or non-string fields returns generic 401', async () => {
  const invalidValues = ['', '   ', '\t\n', null, undefined, 42, true, {}, []];

  for (const field of ['userId', 'sessionId', 'tenantId', 'role', 'tokenId']) {
    for (const value of invalidValues) {
      appRuntime.reset();
      installService(() => principal({ [field]: value }));

      const req = request({ headers: { authorization: 'Bearer token-123' } });
      const error = await run(req);

      assertGenericUnauthorized(error);
      assert.equal(Object.hasOwn(req, 'auth'), false);
    }
  }
});

test('auth middleware: inherited principal fields are not accepted', async () => {
  installService(() => Object.create(principal()));
  const allInherited = await run(request({ headers: { authorization: 'Bearer token-123' } }));
  assertGenericUnauthorized(allInherited);

  appRuntime.reset();
  const partial = principal();
  delete partial.tokenId;
  const withInheritedField = Object.assign(Object.create({ tokenId: 'token-1' }), partial);
  installService(() => withInheritedField);
  const partialInherited = await run(request({ headers: { authorization: 'Bearer token-123' } }));
  assertGenericUnauthorized(partialInherited);
});

test('auth middleware: principal with extra fields returns generic 401', async () => {
  for (const extra of [{ isAdmin: true }, { permissions: ['all'] }, { email: 'person@example.com' }]) {
    appRuntime.reset();
    const calls = installService(() => ({ ...principal(), ...extra }));

    const req = request({ headers: { authorization: 'Bearer token-123' } });
    const error = await run(req);

    assert.equal(calls.length, 1);
    assertGenericUnauthorized(error);
    assert.equal(Object.hasOwn(req, 'auth'), false);
  }
});

test('auth middleware: principal with an extra non-enumerable property returns generic 401', async () => {
  const withHidden = principal();
  Object.defineProperty(withHidden, 'hidden', {
    value: 'secret',
    enumerable: false,
    writable: true,
    configurable: true,
  });
  assert.equal(Object.keys(withHidden).length, 5);

  const calls = installService(() => withHidden);
  const req = request({ headers: { authorization: 'Bearer token-123' } });
  const error = await run(req);

  assert.equal(calls.length, 1);
  assertGenericUnauthorized(error);
  assert.equal(Object.hasOwn(req, 'auth'), false);
});

test('auth middleware: principal with an extra symbol property returns generic 401', async () => {
  const symbolKey = Symbol('extra');
  const withSymbol = { ...principal(), [symbolKey]: 'value' };
  assert.equal(Object.getOwnPropertySymbols(withSymbol).length, 1);

  const calls = installService(() => withSymbol);
  const req = request({ headers: { authorization: 'Bearer token-123' } });
  const error = await run(req);

  assert.equal(calls.length, 1);
  assertGenericUnauthorized(error);
  assert.equal(Object.hasOwn(req, 'auth'), false);
});

test('auth middleware: principal with an accessor property returns generic 401', async () => {
  const accessors = {
    role: {
      get() {
        return 'member';
      },
      enumerable: true,
      configurable: true,
    },
    tokenId: {
      get() {
        return 'token-1';
      },
      enumerable: false,
      configurable: true,
    },
  };

  for (const [field, descriptor] of Object.entries(accessors)) {
    appRuntime.reset();
    const withAccessor = principal();
    Object.defineProperty(withAccessor, field, descriptor);
    assert.equal(typeof Object.getOwnPropertyDescriptor(withAccessor, field).get, 'function');
    assert.equal(Object.keys(withAccessor).length, descriptor.enumerable ? 5 : 4);

    const calls = installService(() => withAccessor);
    const req = request({ headers: { authorization: 'Bearer token-123' } });
    const error = await run(req);

    assert.equal(calls.length, 1);
    assertGenericUnauthorized(error);
    assert.equal(Object.hasOwn(req, 'auth'), false);
  }
});

test('auth middleware: a principal with exactly five ordinary own data properties is accepted', async () => {
  const valid = principal();
  const descriptors = Object.getOwnPropertyDescriptors(valid);

  for (const field of ['userId', 'sessionId', 'tenantId', 'role', 'tokenId']) {
    assert.equal(Object.hasOwn(descriptors, field), true);
    assert.equal(Object.hasOwn(descriptors[field], 'value'), true);
    assert.equal(Object.hasOwn(descriptors[field], 'get'), false);
  }

  const calls = installService(() => valid);
  const req = request({ headers: { authorization: 'Bearer token-123' } });
  const error = await run(req);

  assert.equal(error, undefined);
  assert.equal(calls.length, 1);
  assert.deepEqual(req.auth, {
    userId: 'user-1',
    sessionId: 'session-1',
    tenantId: 'tenant-acme-001',
    role: 'member',
    tokenId: 'token-1',
  });
  assert.equal(Object.isFrozen(req.auth), true);
});

test('auth middleware: cross-tenant principal returns generic 401', async () => {
  const calls = installService(() => principal({ tenantId: 'tenant-other-999' }));

  const req = request({ headers: { authorization: 'Bearer token-123' } });
  const error = await run(req);

  assert.equal(calls.length, 1);
  assertGenericUnauthorized(error);
  assert.equal(Object.hasOwn(req, 'auth'), false);
});

// --- req.auth contract --------------------------------------------------

test('auth middleware: success sets a frozen req.auth with exactly the five approved fields', async () => {
  installService(() => principal({ role: 'admin' }));

  const req = request({ headers: { authorization: 'Bearer token-123' } });
  const error = await run(req);

  assert.equal(error, undefined);
  assert.deepEqual(req.auth, {
    userId: 'user-1',
    sessionId: 'session-1',
    tenantId: 'tenant-acme-001',
    role: 'admin',
    tokenId: 'token-1',
  });
  assert.deepEqual(Object.keys(req.auth).sort(), ['role', 'sessionId', 'tenantId', 'tokenId', 'userId']);
  assert.equal(Object.keys(req.auth).length, 5);
  assert.equal(Object.isFrozen(req.auth), true);

  assert.throws(() => {
    req.auth.role = 'owner';
  }, TypeError);
  assert.equal(req.auth.role, 'admin');
});

test('auth middleware: the original service principal is not mutated', async () => {
  const original = principal();
  const snapshot = { ...original };
  installService(() => original);

  const req = request({ headers: { authorization: 'Bearer token-123' } });
  const error = await run(req);

  assert.equal(error, undefined);
  assert.deepEqual(original, snapshot);
  assert.notEqual(req.auth, original);
  assert.equal(Object.isFrozen(original), false);
  assert.equal(Object.isFrozen(req.auth), true);
});

test('auth middleware: client-supplied identity and role values are ignored on success', async () => {
  const calls = installService(() => principal({ role: 'admin' }));

  const req = request({
    body: { userId: 'attacker', role: 'owner', tenantId: 'tenant-other-999' },
    query: { role: 'owner', userId: 'attacker' },
    headers: {
      authorization: 'Bearer token-123',
      'x-role': 'owner',
      'x-user-id': 'attacker',
      'x-tenant-id': 'tenant-other-999',
    },
  });
  const error = await run(req);

  assert.equal(error, undefined);
  assert.deepEqual(calls, [{ accessToken: 'token-123', tenantId: 'tenant-acme-001' }]);
  assert.deepEqual(req.auth, {
    userId: 'user-1',
    sessionId: 'session-1',
    tenantId: 'tenant-acme-001',
    role: 'admin',
    tokenId: 'token-1',
  });
});

// --- middleware chain: tenant resolution to protected handler ------------

const chainTenantService = {
  async getActiveTenant(slug) {
    if (slug !== 'acme') {
      throw new ServiceError({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant not found',
        statusCode: 404,
        publicMessage: 'Tenant not found',
      });
    }

    return {
      id: 'tenant-acme-001',
      slug: 'acme',
      name: 'Acme Technologies',
      status: 'active',
    };
  },
};

const chainTokens = {
  'admin-token': {
    userId: 'user-admin',
    sessionId: 'session-admin',
    tenantId: 'tenant-acme-001',
    role: 'admin',
    tokenId: 'token-admin',
  },
  'member-token': {
    userId: 'user-member',
    sessionId: 'session-member',
    tenantId: 'tenant-acme-001',
    role: 'member',
    tokenId: 'token-member',
  },
  'cross-tenant-token': {
    userId: 'user-other',
    sessionId: 'session-other',
    tenantId: 'tenant-other-999',
    role: 'admin',
    tokenId: 'token-other',
  },
};

const installChainContainer = () => {
  const calls = [];

  appRuntime.setTenantContainer({
    tenantService: chainTenantService,
    authService: {
      async authenticateAccessToken(credentials) {
        calls.push(credentials);

        const found = chainTokens[credentials.accessToken];

        if (!found) {
          throw new ServiceError({
            code: 'UNAUTHORIZED',
            message: 'Invalid access token',
            statusCode: 401,
            publicMessage: 'Authentication required',
          });
        }

        return { ...found };
      },
    },
  });

  return calls;
};

function buildChainApp(onProtected) {
  const mini = express();

  mini.get(
    '/protected',
    tenantResolution,
    requireTenant,
    registryTenantResolution,
    authenticate,
    requireRole('admin'),
    (req, res) => {
      onProtected(req);
      res.status(200).json({
        success: true,
        data: {
          tenant: req.tenant,
          tenantContext: req.tenantContext,
          auth: req.auth,
          authFrozen: Object.isFrozen(req.auth),
        },
      });
    }
  );

  mini.use(errorHandler);
  return mini;
}

function chainRequest(port, { path = '/protected', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers: {
          Host: 'acme.tenantos.local',
          Connection: 'close',
          ...headers,
        },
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

async function withChainApp({ onProtected = () => {}, run }) {
  const app = buildChainApp(onProtected);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function assertErrorEnvelope(response, expectedStatus, expectedCode, expectedMessage) {
  assert.equal(response.status, expectedStatus);
  assert.equal(response.body.success, false);
  assert.deepEqual(Object.keys(response.body).sort(), ['error', 'success']);
  assert.equal(response.body.error.code, expectedCode);
  assert.equal(response.body.error.message, expectedMessage);

  const errorKeys = Object.keys(response.body.error).sort();
  if (config.isDevelopment) {
    // Development may add a stack. Production must not.
    assert.equal(errorKeys.every((key) => ['code', 'message', 'stack'].includes(key)), true);
  } else {
    assert.deepEqual(errorKeys, ['code', 'message']);
  }
}

test('auth chain: a valid tenant and admin principal reach the protected handler', async () => {
  const calls = installChainContainer();
  let handlerCalls = 0;

  await withChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      const response = await chainRequest(port, {
        path: '/protected?tenant=ghouls&role=member',
        headers: {
          Authorization: 'Bearer admin-token',
          'X-Tenant-Slug': 'ghouls',
          'X-Tenant-Id': 'tenant-other-999',
          'X-Role': 'member',
        },
      });

      assert.equal(response.status, 200);
      assert.equal(handlerCalls, 1);
      assert.deepEqual(calls, [{ accessToken: 'admin-token', tenantId: 'tenant-acme-001' }]);
      assert.deepEqual(response.body.data.tenant, {
        id: 'tenant-acme-001',
        slug: 'acme',
        name: 'Acme Technologies',
        status: 'active',
      });
      assert.deepEqual(response.body.data.auth, chainTokens['admin-token']);
      assert.deepEqual(
        Object.keys(response.body.data.auth).sort(),
        ['role', 'sessionId', 'tenantId', 'tokenId', 'userId']
      );
      assert.equal(response.body.data.authFrozen, true);
      assert.equal(response.body.data.tenantContext.slug, 'acme');
      assert.equal(response.raw.includes('admin-token'), false);
    },
  });
});

test('auth chain: a cross-tenant principal is rejected before the handler', async () => {
  const calls = installChainContainer();
  let handlerCalls = 0;

  await withChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      const response = await chainRequest(port, {
        headers: { Authorization: 'Bearer cross-tenant-token' },
      });

      assertErrorEnvelope(response, 401, 'UNAUTHORIZED', 'Authentication required');
      assert.equal(handlerCalls, 0);
      assert.deepEqual(calls, [
        { accessToken: 'cross-tenant-token', tenantId: 'tenant-acme-001' },
      ]);
      assert.equal(response.raw.includes('cross-tenant-token'), false);
      assert.equal(response.raw.includes('tenant-other-999'), false);
      assert.equal(response.raw.includes('tenant-acme-001'), false);
    },
  });
});

test('auth chain: missing credentials are rejected before the service and handler', async () => {
  const calls = installChainContainer();
  let handlerCalls = 0;

  await withChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      const response = await chainRequest(port, {
        headers: { 'X-Role': 'admin', 'X-Tenant-Slug': 'acme' },
      });

      assertErrorEnvelope(response, 401, 'UNAUTHORIZED', 'Authentication required');
      assert.equal(handlerCalls, 0);
      assert.equal(calls.length, 0);
    },
  });
});

test('auth chain: an unauthorized role is rejected and client role values cannot override it', async () => {
  const calls = installChainContainer();
  let handlerCalls = 0;

  await withChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      const response = await chainRequest(port, {
        path: '/protected?role=admin',
        headers: {
          Authorization: 'Bearer member-token',
          'X-Role': 'admin',
          'X-Admin': 'true',
        },
      });

      assertErrorEnvelope(response, 403, 'FORBIDDEN', 'Forbidden');
      assert.equal(handlerCalls, 0);
      assert.equal(calls.length, 1);
      assert.equal(response.raw.includes('member-token'), false);
    },
  });
});

test('auth middleware: expired JWT through real token service rejects and does not attach req.auth', async () => {
  const secret = crypto.createHash('sha256').update('middleware-expired-jwt-secret').digest('base64url');
  const tokenService = createTokenService({
    secret,
    issuer: 'tenantos',
    audience: 'tenantos-api',
    seconds: 900,
  });

  const authService = createAuthService({
    identityRepository: {
      findById: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }),
      findByEmail: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active', passwordHash: 'any' }),
      create: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }),
    },
    membershipRepositoryProvider: async () => ({
      findByUserId: async () => ({ userId: 'user-1', status: 'active', role: 'member' }),
      create: async () => ({ userId: 'user-1', status: 'active', role: 'member' }),
    }),
    sessionRepositoryProvider: async () => ({
      create: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      findById: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      findByRefreshTokenHash: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      rotate: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      revoke: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: new Date() }),
    }),
    passwordService: { hash: async () => 'hash', verify: async () => true },
    tokenService,
    refreshService: {
      generate: () => ({ refreshToken: 'x', refreshTokenHash: 'y' }),
      digest: async () => 'z',
      deadline: () => new Date(Date.now() + 86400000),
    },
  });

  appRuntime.setTenantContainer({ tenantService: tenantServiceStub, authService });

  const now = Math.floor(Date.now() / 1000);
  const expiredToken = jwt.sign(
    {
      sub: 'user-1', tenantId: 'tenant-acme-001', sid: 'session-1', jti: 'token-1',
      iss: 'tenantos', aud: 'tenantos-api', iat: now - 120, exp: now - 60,
    },
    secret, { algorithm: 'HS256' }
  );

  const req = request({ headers: { authorization: `Bearer ${expiredToken}` } });
  const error = await run(req);

  assertGenericUnauthorized(error);
  assert.equal(Object.hasOwn(req, 'auth'), false);
});
