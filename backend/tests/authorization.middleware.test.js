'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const express = require('express');

const { requireRole } = require('../src/middleware/authorization.middleware');
const { ServiceError } = require('../src/utils/service-error');
const errorHandler = require('../src/middleware/error.middleware');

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
