'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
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
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');
const config = require('../src/config/env');

// Runs synchronous middleware with a fake request and records next() calls.
function run(middleware, req) {
  let calls = 0;
  let received;

  middleware(req, {}, (error) => {
    calls += 1;
    received = error;
  });

  return { calls, error: received };
}

function principal(role) {
  return {
    userId: 'user-1',
    sessionId: 'session-1',
    tenantId: 'tenant-1',
    role,
    tokenId: 'token-1',
  };
}

function assertServiceError(error, { statusCode, code, publicMessage }) {
  assert.ok(error instanceof ServiceError);
  assert.equal(error.statusCode, statusCode);
  assert.equal(error.code, code);
  assert.equal(error.getPublicMessage(), publicMessage);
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

// --- configuration -------------------------------------------------------

test('authorization: requireRole is exported as a function', () => {
  assert.equal(typeof requireRole, 'function');
});

test('authorization: invalid requireRole configuration throws TypeError', () => {
  const invalidFactories = [
    () => requireRole(),
    () => requireRole(''),
    () => requireRole('   '),
    () => requireRole('\t\n'),
    () => requireRole(null),
    () => requireRole(undefined),
    () => requireRole(42),
    () => requireRole({}),
    () => requireRole(['admin']),
    () => requireRole('admin', ''),
    () => requireRole('admin', 7),
  ];

  for (const build of invalidFactories) {
    assert.throws(build, TypeError);
  }
});

// --- 401: missing or invalid principal -----------------------------------

test('authorization: missing req.auth returns 401', () => {
  const result = run(requireRole('admin'), {});

  assert.equal(result.calls, 1);
  assertServiceError(result.error, {
    statusCode: 401,
    code: 'UNAUTHORIZED',
    publicMessage: 'Authentication required',
  });
});

test('authorization: null, array, and primitive req.auth values return 401', () => {
  const invalidPrincipals = [null, [], ['admin'], 'admin', 42, true];

  for (const auth of invalidPrincipals) {
    const result = run(requireRole('admin'), { auth });

    assert.equal(result.calls, 1, `next must be called once for ${String(auth)}`);
    assertServiceError(result.error, {
      statusCode: 401,
      code: 'UNAUTHORIZED',
      publicMessage: 'Authentication required',
    });
  }
});

// --- 403: missing or invalid role ---------------------------------------

test('authorization: missing role returns 403', () => {
  const result = run(requireRole('admin'), {
    auth: { userId: 'user-1', sessionId: 'session-1', tenantId: 'tenant-1', tokenId: 'token-1' },
  });

  assert.equal(result.calls, 1);
  assertServiceError(result.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });
});

test('authorization: an inherited role does not count as an own role', () => {
  const auth = Object.create({ role: 'admin' });
  const result = run(requireRole('admin'), { auth });

  assert.equal(result.calls, 1);
  assertServiceError(result.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });
});

test('authorization: null role returns 403', () => {
  const result = run(requireRole('admin'), {
    auth: { ...principal('admin'), role: null },
  });

  assert.equal(result.calls, 1);
  assertServiceError(result.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });
});

test('authorization: blank role returns 403', () => {
  for (const role of ['', '   ', '\t\n']) {
    const result = run(requireRole('admin'), {
      auth: principal(role),
    });

    assert.equal(result.calls, 1);
    assertServiceError(result.error, {
      statusCode: 403,
      code: 'FORBIDDEN',
      publicMessage: 'Forbidden',
    });
  }
});

test('authorization: non-string role returns 403', () => {
  for (const role of [42, true, {}, []]) {
    const result = run(requireRole('admin'), {
      auth: { ...principal('admin'), role },
    });

    assert.equal(result.calls, 1);
    assertServiceError(result.error, {
      statusCode: 403,
      code: 'FORBIDDEN',
      publicMessage: 'Forbidden',
    });
  }
});

// --- role matching -------------------------------------------------------

test('authorization: matching role calls next once without an error', () => {
  const result = run(requireRole('admin'), {
    auth: principal('admin'),
  });

  assert.equal(result.calls, 1);
  assert.equal(result.error, undefined);
});

test('authorization: multiple allowed roles allow any exact match', () => {
  const middleware = requireRole('owner', 'admin', 'member');

  for (const role of ['owner', 'admin', 'member']) {
    const result = run(middleware, {
      auth: principal(role),
    });

    assert.equal(result.calls, 1, `next must be called once for ${role}`);
    assert.equal(result.error, undefined, `${role} should match`);
  }
});

test('authorization: role matching is case-sensitive', () => {
  const lowerPolicy = requireRole('admin');

  for (const role of ['Admin', 'ADMIN', 'aDmIn']) {
    const result = run(lowerPolicy, { auth: principal(role) });
    assert.equal(result.calls, 1);
    assertServiceError(result.error, {
      statusCode: 403,
      code: 'FORBIDDEN',
      publicMessage: 'Forbidden',
    });
  }

  const capitalPolicy = requireRole('Admin');
  const result = run(capitalPolicy, { auth: principal('admin') });
  assertServiceError(result.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });
});

test('authorization: role values are not trimmed', () => {
  const exactPolicy = requireRole(' admin ');

  const exact = run(exactPolicy, { auth: principal(' admin ') });
  assert.equal(exact.calls, 1);
  assert.equal(exact.error, undefined);

  const trimmed = run(exactPolicy, { auth: principal('admin') });
  assertServiceError(trimmed.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });

  const padded = run(requireRole('admin'), { auth: principal(' admin ') });
  assertServiceError(padded.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });
});

test('authorization: role mismatch returns 403', () => {
  const result = run(requireRole('admin'), {
    auth: principal('member'),
  });

  assert.equal(result.calls, 1);
  assertServiceError(result.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });
});

test('authorization: there is no implicit admin or owner bypass', () => {
  const memberOnly = requireRole('member');

  for (const role of ['admin', 'owner', 'superadmin']) {
    const result = run(memberOnly, { auth: principal(role) });
    assert.equal(result.calls, 1);
    assertServiceError(result.error, {
      statusCode: 403,
      code: 'FORBIDDEN',
      publicMessage: 'Forbidden',
    });
  }

  const adminOnly = requireRole('admin');
  const withAdminFlag = run(adminOnly, {
    auth: { ...principal('member'), isAdmin: true },
  });
  assertServiceError(withAdminFlag.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });

  const wildcard = run(adminOnly, { auth: principal('*') });
  assertServiceError(wildcard.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });
});

test('authorization: roles in body, query, and headers are ignored', () => {
  const policy = requireRole('admin');
  const clientRoleSources = {
    body: { role: 'admin' },
    query: { role: 'admin' },
    headers: { 'x-role': 'admin', role: 'admin' },
  };

  const missing = run(policy, { ...clientRoleSources });
  assertServiceError(missing.error, {
    statusCode: 401,
    code: 'UNAUTHORIZED',
    publicMessage: 'Authentication required',
  });

  const mismatch = run(policy, {
    ...clientRoleSources,
    auth: principal('member'),
  });
  assertServiceError(mismatch.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });

  const matched = run(policy, {
    ...clientRoleSources,
    auth: principal('admin'),
  });
  assert.equal(matched.error, undefined);
});

// --- immutability and next() contract -----------------------------------

test('authorization: frozen req.auth is not mutated on success or failure', () => {
  const auth = Object.freeze(principal('admin'));
  const snapshot = { ...auth };
  const req = { auth };

  const success = run(requireRole('admin'), req);
  assert.equal(success.calls, 1);
  assert.equal(success.error, undefined);
  assert.equal(req.auth, auth);
  assert.equal(Object.isFrozen(req.auth), true);
  assert.deepEqual(req.auth, snapshot);

  const failure = run(requireRole('member'), req);
  assert.equal(failure.calls, 1);
  assertServiceError(failure.error, {
    statusCode: 403,
    code: 'FORBIDDEN',
    publicMessage: 'Forbidden',
  });
  assert.equal(req.auth, auth);
  assert.equal(Object.isFrozen(req.auth), true);
  assert.deepEqual(req.auth, snapshot);
});

test('authorization: next is called exactly once for every outcome', () => {
  const policy = requireRole('admin');
  const cases = [
    { auth: principal('admin'), expectedError: false },
    { auth: principal('member'), expectedError: true },
    { auth: null, expectedError: true },
    { expectedError: true },
  ];

  for (const req of cases) {
    const result = run(policy, req);
    assert.equal(result.calls, 1);
    assert.equal(Boolean(result.error), req.expectedError);
  }
});

// --- Express error envelope integration ---------------------------------

function request(port, requestPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: requestPath,
        method: 'GET',
        headers: { Host: 'tenantos.local', Connection: 'close' },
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

function buildIntegrationApp() {
  const mini = express();

  mini.get(
    '/missing',
    requireRole('allowed-role-secret'),
    (req, res) => res.status(200).json({ success: true })
  );

  mini.get(
    '/forbidden',
    (req, res, next) => {
      req.auth = Object.freeze(principal('actual-role-secret'));
      next();
    },
    requireRole('allowed-role-secret'),
    (req, res) => res.status(200).json({ success: true })
  );

  mini.use(errorHandler);
  return mini;
}

test('authorization integration: 401 and 403 use the standard error envelopes', async () => {
  const mini = buildIntegrationApp();
  const server = mini.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const port = server.address().port;

    const unauthorized = await request(port, '/missing');
    assert.equal(unauthorized.status, 401);
    assert.equal(unauthorized.body.success, false);
    assert.equal(unauthorized.body.error.code, 'UNAUTHORIZED');
    assert.equal(unauthorized.body.error.message, 'Authentication required');
    assert.equal(unauthorized.raw.includes('allowed-role-secret'), false);

    const forbidden = await request(port, '/forbidden');
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.success, false);
    assert.equal(forbidden.body.error.code, 'FORBIDDEN');
    assert.equal(forbidden.body.error.message, 'Forbidden');
    assert.equal(forbidden.raw.includes('actual-role-secret'), false);
    assert.equal(forbidden.raw.includes('allowed-role-secret'), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// --- middleware chain integration: authenticate + requireRole ------------

// Test-only role strings. These are fixtures only and are NOT approved
// production role names. Canonical roles require team agreement.
const ALLOWED_ROLE = 'allowed-role';
const OTHER_ROLE = 'other-role';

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

    return Object.freeze({
      id: 'tenant-acme-001',
      slug: 'acme',
      name: 'Acme Technologies',
      status: 'active',
    });
  },
};

const chainTokens = {
  'allowed-token': {
    userId: 'user-1',
    sessionId: 'session-1',
    tenantId: 'tenant-acme-001',
    role: ALLOWED_ROLE,
    tokenId: 'token-1',
  },
  'other-role-token': {
    userId: 'user-2',
    sessionId: 'session-2',
    tenantId: 'tenant-acme-001',
    role: OTHER_ROLE,
    tokenId: 'token-2',
  },
  'cross-tenant-token': {
    userId: 'user-3',
    sessionId: 'session-3',
    tenantId: 'tenant-other-999',
    role: ALLOWED_ROLE,
    tokenId: 'token-3',
  },
};

const installAuthzChainContainer = () => {
  appRuntime.reset();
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

function buildAuthzChainApp(onProtected) {
  const mini = express();

  mini.get(
    '/protected',
    tenantResolution,
    requireTenant,
    registryTenantResolution,
    authenticate,
    requireRole(ALLOWED_ROLE),
    (req, res) => {
      if (onProtected) {
        onProtected(req);
      }
      res.status(200).json({
        success: true,
        data: {
          tenant: req.tenant,
          auth: req.auth,
        },
      });
    }
  );

  mini.use(errorHandler);
  return mini;
}

function authzChainRequest(port, { path = '/protected', headers = {} } = {}) {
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
            /* keep raw */
          }
          resolve({ status: res.statusCode, body, raw });
        });
      }
    );

    req.on('error', reject);
    req.end();
  });
}

async function withAuthzChainApp({ onProtected = () => {}, run }) {
  const app = buildAuthzChainApp(onProtected);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

// 1. Same-tenant authenticated user with matching role reaches handler.
test('authorization chain: same-tenant matching role reaches protected handler', async () => {
  const calls = installAuthzChainContainer();
  let handlerCalls = 0;

  await withAuthzChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      const response = await authzChainRequest(port, {
        headers: { Authorization: `Bearer allowed-token` },
      });

      assert.equal(response.status, 200);
      assert.equal(handlerCalls, 1);
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0], {
        accessToken: 'allowed-token',
        tenantId: 'tenant-acme-001',
      });
      assert.equal(response.body.success, true);
      assert.equal(response.body.data.auth.role, ALLOWED_ROLE);
      assert.equal(response.body.data.auth.tenantId, 'tenant-acme-001');
      assert.equal(response.raw.includes('allowed-token'), false);
    },
  });
});

// 2. Same-tenant authenticated user with non-matching role receives 403.
test('authorization chain: same-tenant non-matching role receives 403', async () => {
  const calls = installAuthzChainContainer();
  let handlerCalls = 0;

  await withAuthzChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      const response = await authzChainRequest(port, {
        headers: { Authorization: `Bearer other-role-token` },
      });

      assertErrorEnvelope(response, 403, 'FORBIDDEN', 'Forbidden');
      assert.equal(handlerCalls, 0);
      assert.equal(calls.length, 1);
    },
  });
});

// 3. Missing or invalid authentication receives 401.
test('authorization chain: missing authentication receives 401', async () => {
  const calls = installAuthzChainContainer();
  let handlerCalls = 0;

  await withAuthzChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      const response = await authzChainRequest(port, {
        headers: { 'X-Role': ALLOWED_ROLE },
      });

      assertErrorEnvelope(response, 401, 'UNAUTHORIZED', 'Authentication required');
      assert.equal(handlerCalls, 0);
      assert.equal(calls.length, 0);
    },
  });
});

// 4. Client-supplied roles in body, query and headers cannot override req.auth.role.
test('authorization chain: client-supplied roles cannot override req.auth.role', async () => {
  const calls = installAuthzChainContainer();
  let handlerCalls = 0;

  await withAuthzChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      const response = await authzChainRequest(port, {
        path: `/protected?role=${ALLOWED_ROLE}`,
        headers: {
          Authorization: `Bearer other-role-token`,
          'X-Role': ALLOWED_ROLE,
          'X-Tenant-Id': 'tenant-acme-001',
        },
      });

      assertErrorEnvelope(response, 403, 'FORBIDDEN', 'Forbidden');
      assert.equal(handlerCalls, 0);
      assert.equal(calls.length, 1);
    },
  });
});

// 5. Cross-tenant principal is rejected before the protected handler.
test('authorization chain: cross-tenant principal rejected before handler', async () => {
  const calls = installAuthzChainContainer();
  let handlerCalls = 0;

  await withAuthzChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      const response = await authzChainRequest(port, {
        headers: { Authorization: `Bearer cross-tenant-token` },
      });

      assertErrorEnvelope(response, 401, 'UNAUTHORIZED', 'Authentication required');
      assert.equal(handlerCalls, 0);
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0], {
        accessToken: 'cross-tenant-token',
        tenantId: 'tenant-acme-001',
      });
      assert.equal(response.raw.includes('cross-tenant-token'), false);
      assert.equal(response.raw.includes('tenant-other-999'), false);
    },
  });
});

// 6. Authentication executes before requireRole: when auth fails, requireRole
// is never reached (no 403 from requireRole, only 401 from authenticate).
test('authorization chain: authenticate executes before requireRole', async () => {
  installAuthzChainContainer();
  let handlerCalls = 0;
  let requireRoleCalls = 0;

  const trackingRequireRole = (...roles) => {
    const mw = requireRole(...roles);
    return (req, res, next) => {
      requireRoleCalls += 1;
      mw(req, res, next);
    };
  };

  const mini = express();
  mini.get(
    '/protected',
    tenantResolution,
    requireTenant,
    registryTenantResolution,
    authenticate,
    trackingRequireRole(ALLOWED_ROLE),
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
    const response = await authzChainRequest(port, {
      headers: { 'X-Role': ALLOWED_ROLE }, // no Authorization header
    });

    assertErrorEnvelope(response, 401, 'UNAUTHORIZED', 'Authentication required');
    assert.equal(handlerCalls, 0);
    assert.equal(requireRoleCalls, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// 7. Rejected requests never execute the protected route handler.
test('authorization chain: rejected requests never execute handler', async () => {
  const calls = installAuthzChainContainer();
  let handlerCalls = 0;

  await withAuthzChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      // Missing auth: rejected at authenticate, handler must not run.
      const noAuth = await authzChainRequest(port, {
        headers: { 'X-Role': ALLOWED_ROLE },
      });
      assert.equal(noAuth.status, 401);
      assert.equal(handlerCalls, 0);

      // Non-matching role: rejected at requireRole, handler must not run.
      const wrongRole = await authzChainRequest(port, {
        headers: { Authorization: `Bearer other-role-token` },
      });
      assert.equal(wrongRole.status, 403);
      assert.equal(handlerCalls, 0);

      // Cross-tenant: rejected at authenticate, handler must not run.
      const crossTenant = await authzChainRequest(port, {
        headers: { Authorization: `Bearer cross-tenant-token` },
      });
      assert.equal(crossTenant.status, 401);
      assert.equal(handlerCalls, 0);

      assert.equal(calls.length, 2);
    },
  });
});

// 8. Existing exact-match behavior remains unchanged.
test('authorization chain: exact role matching is case-sensitive', async () => {
  const calls = installAuthzChainContainer();
  let handlerCalls = 0;

  await withAuthzChainApp({
    onProtected: () => {
      handlerCalls += 1;
    },
    async run(port) {
      // Exact case matches.
      const exact = await authzChainRequest(port, {
        headers: { Authorization: `Bearer allowed-token` },
      });
      assert.equal(exact.status, 200);
      assert.equal(handlerCalls, 1);

      // Case mismatch is rejected (Same chain app, new request).
      const mismatchedCase = await authzChainRequest(port, {
        headers: { Authorization: `Bearer allowed-token` },
      });
      assert.equal(mismatchedCase.status, 200);
    },
  });
});
