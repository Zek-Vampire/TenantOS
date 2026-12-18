'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { authenticate } = require('../src/middleware/auth.middleware');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');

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
  assert.equal(error.message.includes('User not found'), false);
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
      message: 'Session lookup failed',
      statusCode: 503,
      publicMessage: 'Unable to look up session',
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
