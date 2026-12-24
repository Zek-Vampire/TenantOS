'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const express = require('express');

const config = require('../src/config/env');
const app = require('../src/app');
const errorHandler = require('../src/middleware/error.middleware');
const { ServiceError } = require('../src/utils/service-error');
const { TenantHostnameError } = require('../src/utils/tenant-hostname');

const SECRET_PASSWORD = 's3cret-p4ss';
const SECRET_TOKEN = 'tok_live_abc123';
const FAKE_URI = `mongodb://admin:${SECRET_PASSWORD}@10.1.2.3:27017/private_db`;
const WINDOWS_PATH = 'C:\\Users\\GODSON\\private\\keys.pem';

const makeSecret = (label) => crypto.createHash('sha256').update(label).digest('base64url');
const AUTH_TEST_ENV = Object.freeze({
  AUTH_JWT_SECRET: makeSecret('error-contract-jwt-secret'),
  AUTH_REFRESH_TOKEN_PEPPER: makeSecret('error-contract-refresh-pepper'),
  AUTH_JWT_ISSUER: 'tenantos',
  AUTH_JWT_AUDIENCE: 'tenantos-api',
  AUTH_ACCESS_TOKEN_TTL: '15m',
  AUTH_REFRESH_TOKEN_TTL_DAYS: '7',
});

// --- helpers -------------------------------------------------------------

function request(port, { path: requestPath, method = 'GET', host = 'tenantos.local', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const allHeaders = { Host: host, Connection: 'close', ...headers };

    if (body !== undefined) {
      allHeaders['Content-Type'] = 'application/json';
      allHeaders['Content-Length'] = Buffer.byteLength(body);
    }

    const req = http.request(
      { host: '127.0.0.1', port, path: requestPath, method, headers: allHeaders },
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

async function call(target, requestPath, options = {}) {
  const server = target.listen(0, '127.0.0.1');

  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    return await request(server.address().port, { path: requestPath, ...options });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

// Calls that reach a 5xx write to console.error. The log itself is covered by
// log-redaction.test.js, so here the noise is muted.
async function callQuiet(target, requestPath, options) {
  const original = console.error;
  console.error = () => {};

  try {
    return await call(target, requestPath, options);
  } finally {
    console.error = original;
  }
}

function makeApp(routes) {
  const mini = express();
  mini.use(express.json({ limit: '1kb' }));

  for (const [routePath, handler] of Object.entries(routes)) {
    mini.all(routePath, handler);
  }

  mini.use(errorHandler);
  return mini;
}

const throwServiceError = ({ code, message, statusCode, publicMessage }) => () => {
  throw new ServiceError({ code, message, statusCode, publicMessage });
};

const errorBody = (response) => response.body.error;

// --- F2: error codes -----------------------------------------------------

test('F2: trusted ServiceError codes and statuses are preserved', async () => {
  const cases = [
    { code: 'TENANT_NOT_FOUND', statusCode: 404 },
    { code: 'TENANT_INACTIVE', statusCode: 403 },
    { code: 'TENANT_CONTAINER_UNAVAILABLE', statusCode: 503 },
    { code: 'SERVICE_CONFIGURATION_ERROR', statusCode: 500 },
    { code: 'INVALID_TENANT_SLUG', statusCode: 400 },
  ];

  for (const item of cases) {
    const mini = makeApp({
      '/boom': throwServiceError({ ...item, message: 'internal detail', publicMessage: 'public message' }),
    });

    const response = await callQuiet(mini, '/boom');

    assert.equal(response.status, item.statusCode);
    assert.equal(errorBody(response).code, item.code);
    assert.equal(errorBody(response).message, 'public message');
  }
});

test('F2: trusted TenantHostnameError codes and statuses are preserved', async () => {
  const cases = [
    { code: 'TENANT_REQUIRED', status: 400 },
    { code: 'RESERVED_SUBDOMAIN', status: 403 },
    { code: 'UNSUPPORTED_DOMAIN', status: 400 },
    { code: 'INVALID_HOSTNAME', status: 400 },
  ];

  for (const item of cases) {
    const mini = makeApp({
      '/boom': () => {
        throw new TenantHostnameError(item.code, 'safe hostname message', item.status);
      },
    });

    const response = await call(mini, '/boom');

    assert.equal(response.status, item.status);
    assert.equal(errorBody(response).code, item.code);
    assert.equal(errorBody(response).message, 'safe hostname message');
  }
});

test('F2: system error codes are never returned to a client', async () => {
  for (const systemCode of ['ENOENT', 'EACCES', 'E11000', 'ECONNREFUSED']) {
    const mini = makeApp({
      '/server': () => {
        const error = new Error('internal failure');
        error.code = systemCode;
        throw error;
      },
      '/client': () => {
        const error = new Error('internal failure');
        error.code = systemCode;
        error.status = 400;
        throw error;
      },
    });

    const server = await callQuiet(mini, '/server');
    assert.equal(server.status, 500);
    assert.equal(errorBody(server).code, 'INTERNAL_ERROR');
    assert.notEqual(errorBody(server).code, systemCode);

    const client = await call(mini, '/client');
    assert.equal(client.status, 400);
    assert.equal(errorBody(client).code, 'ERROR');
    assert.notEqual(errorBody(client).code, systemCode);
  }
});

test('F2: a plain object with a code property is not trusted', async () => {
  const mini = makeApp({
    '/boom': () => {
      throw { code: 'TENANT_INACTIVE', status: 500, message: 'forged' };
    },
  });

  const response = await callQuiet(mini, '/boom');

  assert.equal(response.status, 500);
  assert.equal(errorBody(response).code, 'INTERNAL_ERROR');
});

test('F2: INVALID_JSON keeps its own code', async () => {
  const response = await call(app, '/api/v1/tenant', {
    method: 'POST',
    host: 'acme.tenantos.local',
    body: '{"a":',
  });

  assert.equal(response.status, 400);
  assert.equal(errorBody(response).code, 'INVALID_JSON');
});

// --- F3: 404 responses ---------------------------------------------------

test('F3: a token in the query string is not reflected in the 404 body', async () => {
  const response = await call(app, `/api/v1/nope?token=${SECRET_TOKEN}`);

  assert.equal(response.status, 404);
  assert.equal(errorBody(response).code, 'NOT_FOUND');
  assert.equal(errorBody(response).message, 'Route GET /api/v1/nope not found');
  assert.equal(response.raw.includes(SECRET_TOKEN), false);
});

test('F3: a password in the query string is not reflected in the 404 body', async () => {
  const response = await call(app, `/api/v1/nope?password=${SECRET_PASSWORD}&user=admin`);

  assert.equal(errorBody(response).message, 'Route GET /api/v1/nope not found');
  assert.equal(response.raw.includes(SECRET_PASSWORD), false);
  assert.equal(response.raw.includes('user=admin'), false);
});

test('F3: a very long path is cut to a safe length', async () => {
  const longPath = `/api/v1/${'a'.repeat(500)}`;
  const response = await call(app, longPath);

  const message = errorBody(response).message;

  assert.equal(response.status, 404);
  assert.equal(message.includes('...'), true);
  assert.equal(message.length <= 200 + 3 + 'Route GET  not found'.length, true);
  assert.equal(message.includes('a'.repeat(300)), false);
});

test('F3: an ordinary unknown route keeps the documented 404 contract', async () => {
  const response = await call(app, '/api/v1/unknown');

  assert.equal(response.status, 404);
  assert.deepEqual(response.body, {
    success: false,
    error: { code: 'NOT_FOUND', message: 'Route GET /api/v1/unknown not found' },
  });
});

test('F3: request headers, cookies and authorization are never echoed', async () => {
  const response = await call(app, '/api/v1/unknown', {
    headers: {
      Authorization: `Bearer ${SECRET_TOKEN}`,
      Cookie: `session=${SECRET_TOKEN}`,
      'X-Api-Key': SECRET_PASSWORD,
    },
  });

  assert.equal(response.status, 404);
  assert.equal(response.raw.includes(SECRET_TOKEN), false);
  assert.equal(response.raw.includes(SECRET_PASSWORD), false);
  assert.deepEqual(Object.keys(response.body).sort(), ['error', 'success']);
  assert.deepEqual(Object.keys(response.body.error).sort(), ['code', 'message']);
});

// --- F4: 4xx messages ----------------------------------------------------

test('F4: a known ServiceError message is preserved for a client error', async () => {
  const mini = makeApp({
    '/boom': throwServiceError({
      code: 'INVALID_TENANT_SLUG',
      message: 'Tenant slug is required',
      statusCode: 400,
      publicMessage: 'Tenant slug is required',
    }),
  });

  const response = await call(mini, '/boom');

  assert.equal(response.status, 400);
  assert.equal(errorBody(response).code, 'INVALID_TENANT_SLUG');
  assert.equal(errorBody(response).message, 'Tenant slug is required');
});

test('F4: a known hostname rejection keeps its message through the real app', async () => {
  const response = await call(app, '/api/v1/tenant', { host: 'api.tenantos.local' });

  assert.equal(response.status, 403);
  assert.equal(errorBody(response).code, 'RESERVED_SUBDOMAIN');
  assert.equal(
    errorBody(response).message,
    'This subdomain is reserved and cannot be used as a tenant'
  );
});

test('F4: invalid JSON keeps its fixed message', async () => {
  const response = await call(app, '/api/v1/tenant', {
    method: 'POST',
    host: 'acme.tenantos.local',
    body: '{"a":',
  });

  assert.equal(response.status, 400);
  assert.equal(errorBody(response).code, 'INVALID_JSON');
  assert.equal(errorBody(response).message, 'Request body contains invalid JSON');
});

test('F4: an oversized request body returns a fixed message', async () => {
  const response = await call(app, '/api/v1/tenant', {
    method: 'POST',
    host: 'acme.tenantos.local',
    body: JSON.stringify({ data: 'x'.repeat(20000) }),
  });

  assert.equal(response.status, 413);
  assert.equal(errorBody(response).message, 'Request body is too large');
  assert.equal(errorBody(response).message.includes('entity too large'), false);
});

test('F4: an arbitrary 400 error does not leak a password or a connection string', async () => {
  const mini = makeApp({
    '/boom': () => {
      const error = new Error(`lookup failed ${FAKE_URI} password=${SECRET_PASSWORD}`);
      error.status = 400;
      error.code = 'E11000';
      throw error;
    },
  });

  const response = await call(mini, '/boom');

  assert.equal(response.status, 400);
  assert.equal(errorBody(response).code, 'ERROR');
  assert.equal(errorBody(response).message, 'Request failed');
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('mongodb://'), false);
  assert.equal(errorBody(response).message.includes('lookup failed'), false);
});

test('F4: an unexpected 4xx status uses a fixed safe message', async () => {
  const cases = [
    { status: 418, message: 'Request failed' },
    { status: 409, message: 'Conflict' },
    { status: 429, message: 'Too many requests, please try again later' },
  ];

  for (const item of cases) {
    const mini = makeApp({
      '/boom': () => {
        const error = new Error(`internal detail ${WINDOWS_PATH}`);
        error.status = item.status;
        throw error;
      },
    });

    const response = await call(mini, '/boom');

    assert.equal(response.status, item.status);
    assert.equal(errorBody(response).message, item.message);
    assert.equal(errorBody(response).message.includes('internal detail'), false);
    assert.equal(errorBody(response).message.includes(WINDOWS_PATH), false);
  }
});

// --- F5: 500 messages from trusted errors --------------------------------

test('F5: a ServiceError 500 keeps its public message and hides its internal one', async () => {
  const mini = makeApp({
    '/boom': throwServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'internal detail: models is null for private_db',
      statusCode: 500,
      publicMessage: 'A valid tenant container is required',
    }),
  });

  const response = await callQuiet(mini, '/boom');

  assert.equal(response.status, 500);
  assert.equal(errorBody(response).code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(errorBody(response).message, 'A valid tenant container is required');

  // Development adds the stack, which repeats the internal text. Only the
  // message field must stay clean here; production is checked in the probe.
  assert.equal(errorBody(response).message.includes('models is null'), false);
  assert.equal(errorBody(response).message.includes('private_db'), false);
  assert.equal(response.raw.includes('"cause"'), false);
});

test('F5: a ServiceError with internal text and no publicMessage uses the fixed fallback', async () => {
  const mini = makeApp({
    '/boom': throwServiceError({
      code: 'INVALID_TENANT_RECORD',
      message: `repository read failed ${FAKE_URI} password=${SECRET_PASSWORD}`,
      statusCode: 500,
    }),
  });

  const response = await callQuiet(mini, '/boom');

  assert.equal(errorBody(response).code, 'INVALID_TENANT_RECORD');
  assert.equal(errorBody(response).message, 'Internal server error');
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('mongodb://'), false);
});

test('F5: ServiceError serialization never includes internal text, cause or stack', () => {
  const error = new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: `driver failed ${FAKE_URI} at ${WINDOWS_PATH}`,
    statusCode: 500,
    cause: new Error(`root cause ${FAKE_URI}`),
  });

  const json = JSON.stringify(error.toJSON());

  assert.deepEqual(error.toJSON(), {
    success: false,
    error: { code: 'SERVICE_CONFIGURATION_ERROR', message: 'Internal server error' },
  });
  assert.equal(error.getPublicMessage(), null);
  assert.equal(error.hasPublicMessage(), false);
  assert.equal(error.internalMessage.includes(SECRET_PASSWORD), true);
  assert.equal(Object.hasOwn(error, 'stack'), true);

  for (const secret of [SECRET_PASSWORD, 'mongodb://', 'root cause', 'driver failed', 'GODSON']) {
    assert.equal(json.includes(secret), false, `toJSON leaked: ${secret}`);
  }

  const safe = new ServiceError({
    code: 'TENANT_NOT_FOUND',
    message: 'lookup failed for a missing record',
    statusCode: 404,
    publicMessage: 'Tenant not found',
  });

  assert.equal(safe.getPublicMessage(), 'Tenant not found');
  assert.equal(safe.hasPublicMessage(), true);
  assert.deepEqual(safe.toJSON(), {
    success: false,
    error: { code: 'TENANT_NOT_FOUND', message: 'Tenant not found' },
  });
  assert.equal(safe.message, 'Tenant not found');
  assert.equal(safe.internalMessage, 'lookup failed for a missing record');
});

test('F5: an internal message alone never becomes the public message', () => {
  const error = new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: 'internal only',
    statusCode: 500,
  });

  assert.equal(error.getPublicMessage(), null);
  assert.equal(error.message, 'Internal server error');
  assert.equal(error.internalMessage, 'internal only');
  assert.equal(error.toJSON().error.message, 'Internal server error');

  const blank = new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: 'internal only',
    statusCode: 500,
    publicMessage: '   ',
  });

  assert.equal(blank.getPublicMessage(), null);
  assert.equal(blank.toJSON().error.message, 'Internal server error');

  const wrongType = new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: 'internal only',
    statusCode: 500,
    publicMessage: { text: 'internal only' },
  });

  assert.equal(wrongType.getPublicMessage(), null);
  assert.equal(wrongType.toJSON().error.message, 'Internal server error');
});

test('F5: a ServiceError 503 keeps its public message', async () => {
  const mini = makeApp({
    '/boom': throwServiceError({
      code: 'TENANT_REPOSITORY_FAILURE',
      message: 'repository failed for private_db',
      statusCode: 503,
      publicMessage: 'Unable to look up tenant',
    }),
  });

  const response = await callQuiet(mini, '/boom');

  assert.equal(response.status, 503);
  assert.equal(errorBody(response).code, 'TENANT_REPOSITORY_FAILURE');
  assert.equal(errorBody(response).message, 'Unable to look up tenant');
  assert.equal(errorBody(response).message.includes('private_db'), false);
});

test('F5: a blank publicMessage never falls back to the secret internal message', async () => {
  const mini = makeApp({
    '/boom': throwServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: `read failed ${FAKE_URI} password=${SECRET_PASSWORD}`,
      statusCode: 500,
      publicMessage: '   ',
    }),
  });

  const response = await callQuiet(mini, '/boom');

  assert.equal(response.status, 500);
  assert.equal(errorBody(response).code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(errorBody(response).message, 'Internal server error');
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('mongodb://'), false);
  assert.equal(errorBody(response).message.includes('read failed'), false);
});

test('F5: an invalid publicMessage uses a fixed safe fallback', async () => {
  const mini = makeApp({
    '/boom': () => {
      throw new ServiceError({
        code: 'SERVICE_CONFIGURATION_ERROR',
        message: `read failed ${FAKE_URI}`,
        statusCode: 500,
        publicMessage: 42,
      });
    },
  });

  const response = await callQuiet(mini, '/boom');

  assert.equal(response.status, 500);
  assert.equal(errorBody(response).code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(errorBody(response).message, 'Internal server error');
});

test('F2: an object with a borrowed ServiceError prototype gains no trusted code', async () => {
  const mini = makeApp({
    '/created': () => {
      const forged = Object.create(ServiceError.prototype);
      forged.code = 'TENANT_INACTIVE';
      forged.statusCode = 500;
      forged.message = `forged failure ${FAKE_URI}`;
      throw forged;
    },
    '/patched': () => {
      const forged = new Error(`forged failure ${FAKE_URI}`);
      Object.setPrototypeOf(forged, ServiceError.prototype);
      forged.code = 'TENANT_INACTIVE';
      forged.statusCode = 500;
      throw forged;
    },
  });

  for (const route of ['/created', '/patched']) {
    const response = await callQuiet(mini, route);

    assert.equal(response.status, 500);
    assert.equal(errorBody(response).code, 'INTERNAL_ERROR');
    assert.notEqual(errorBody(response).code, 'TENANT_INACTIVE');
  }
});

test('F5: a ServiceError without a usable public message falls back to a safe default', async () => {
  const mini = makeApp({
    '/boom': () => {
      throw new ServiceError({
        code: 'SERVICE_CONFIGURATION_ERROR',
        message: '   ',
        statusCode: 500,
        publicMessage: '',
      });
    },
  });

  const response = await callQuiet(mini, '/boom');

  assert.equal(response.status, 500);
  assert.equal(errorBody(response).code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(errorBody(response).message, 'Internal server error');
});

// --- F6: health responses ------------------------------------------------

test('F6: liveness returns only success and message', async () => {
  const response = await call(app, '/api/v1/health');

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    success: true,
    message: 'TenantOS API is running',
  });
});

test('F6: liveness does not disclose the environment name', async () => {
  const response = await call(app, '/api/v1/health');

  assert.equal(response.raw.includes('environment'), false);
  assert.equal(response.raw.includes(config.env), false);
});

test('F6: readiness keeps its dependency shape and adds nothing', async () => {
  const response = await call(app, '/api/v1/health/ready');

  assert.equal(typeof response.body.success, 'boolean');
  assert.deepEqual(Object.keys(response.body.data.dependencies).sort(), [
    'masterDatabase',
    'tenantContainer',
  ]);
  assert.equal(response.raw.includes('environment'), false);
  assert.equal(response.raw.includes('mongodb'), false);
});

// --- development and production child processes --------------------------

const PROBE = path.join(__dirname, 'fixtures', 'error-env-probe.js');
const probeCache = new Map();

function runProbe(nodeEnv) {
  if (probeCache.has(nodeEnv)) {
    return probeCache.get(nodeEnv);
  }

  const result = spawnSync(process.execPath, [PROBE], {
    env: {
      ...process.env,
      NODE_ENV: nodeEnv,
      PORT: '5057',
      MONGO_URI: '',
      MONGO_DB_NAME: '',
      ...AUTH_TEST_ENV,
    },
    encoding: 'utf8',
    timeout: 120000,
  });

  if (result.status !== 0) {
    throw new Error(`probe failed (${nodeEnv}): ${result.stderr || result.stdout}`);
  }

  const lines = String(result.stdout)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{') && line.endsWith('}'));

  assert.equal(lines.length > 0, true, `no summary line from probe: ${result.stdout}`);

  const summary = JSON.parse(lines[lines.length - 1]);
  summary.stdout = result.stdout;
  probeCache.set(nodeEnv, summary);
  return summary;
}

test('child process: production masks unexpected failures and keeps safe messages', () => {
  const probe = runProbe('production');
  const everything = JSON.stringify(probe);

  assert.equal(probe.env, 'production');

  // Unexpected 500: generic code and message, no stack, no secrets.
  assert.equal(probe.unexpected500.status, 500);
  assert.equal(probe.unexpected500.error.code, 'INTERNAL_ERROR');
  assert.equal(probe.unexpected500.error.message, 'Internal server error');
  assert.equal(Object.hasOwn(probe.unexpected500.error, 'stack'), false);
  assert.equal(probe.unexpected500.error.code === 'ENOENT', false);

  // Trusted 500 and 503 keep their public message.
  assert.equal(probe.service500.status, 500);
  assert.equal(probe.service500.error.code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(probe.service500.error.message, 'A valid tenant container is required');
  assert.equal(probe.service503.status, 503);
  assert.equal(probe.service503.error.code, 'TENANT_REPOSITORY_FAILURE');
  assert.equal(probe.service503.error.message, 'Unable to look up tenant');

  // Trusted hostname rejection keeps its code and message.
  assert.equal(probe.tenantHostname403.status, 403);
  assert.equal(probe.tenantHostname403.error.code, 'RESERVED_SUBDOMAIN');

  // Untrusted 400: fixed message and code.
  assert.equal(probe.untrusted400.status, 400);
  assert.equal(probe.untrusted400.error.code, 'ERROR');
  assert.equal(probe.untrusted400.error.message, 'Request failed');

  // A blank publicMessage must not expose the secret internal message.
  assert.equal(probe.service500BlankPublic.status, 500);
  assert.equal(probe.service500BlankPublic.error.code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(probe.service500BlankPublic.error.message, 'Internal server error');
  assert.equal(Object.hasOwn(probe.service500BlankPublic.error, 'stack'), false);

  // A borrowed prototype must not supply a trusted code or text.
  assert.equal(probe.forgedService.status, 500);
  assert.equal(probe.forgedService.error.code, 'INTERNAL_ERROR');
  assert.equal(probe.forgedService.error.message, 'Internal server error');

  // Internal text and a secret cause, with no public message at all.
  assert.equal(probe.service500NoPublic.status, 500);
  assert.equal(probe.service500NoPublic.error.code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(probe.service500NoPublic.error.message, 'Internal server error');
  assert.equal(Object.hasOwn(probe.service500NoPublic.error, 'stack'), false);

  // Body parser cases.
  assert.equal(probe.invalidJson.status, 400);
  assert.equal(probe.invalidJson.error.code, 'INVALID_JSON');
  assert.equal(probe.invalidJson.error.message, 'Request body contains invalid JSON');
  assert.equal(probe.tooLarge.status, 413);
  assert.equal(probe.tooLarge.error.message, 'Request body is too large');

  // 404 without the query string.
  assert.equal(probe.realNotFound.status, 404);
  assert.equal(probe.realNotFound.error.message, 'Route GET /api/v1/missing not found');
  assert.equal(probe.notFoundQuery.status, 404);
  assert.equal(probe.notFoundQuery.error.message, 'Route GET /api/v1/nothing not found');

  // Health has no environment disclosure.
  assert.equal(probe.health.status, 200);
  assert.equal(probe.health.success, true);
  assert.equal(probe.health.message, 'TenantOS API is running');
  assert.deepEqual(Object.keys(probe.health).sort(), ['body', 'message', 'status', 'success']);

  // Nothing sensitive anywhere in the production responses.
  for (const secret of [SECRET_PASSWORD, SECRET_TOKEN, 'mongodb://', '10.1.2.3', 'C:\\', 'private_db', 'ENOENT', 'E11000', 'models is null', '"stack"']) {
    assert.equal(everything.includes(secret), false, `production response leaked: ${secret}`);
  }
});

test('child process: production health does not name the environment', () => {
  const probe = runProbe('production');

  assert.equal(probe.stdout.includes('"environment"'), false);
  assert.equal(probe.stdout.includes('production'), true, 'probe should run in production mode');
  assert.equal(probe.health.message, 'TenantOS API is running');
});

test('child process: development keeps debugging detail but safe public messages', () => {
  const probe = runProbe('development');

  assert.equal(probe.env, 'development');

  // Unexpected 500: the raw text and the stack stay, so local work is possible.
  assert.equal(probe.unexpected500.status, 500);
  assert.equal(probe.unexpected500.error.code, 'INTERNAL_ERROR');
  assert.equal(Object.hasOwn(probe.unexpected500.error, 'stack'), true);
  assert.equal(probe.unexpected500.error.message.includes('ENOENT'), false);

  // Sensitive values are redacted even in development 500 responses.
  assert.equal(probe.unexpected500.error.message.includes(SECRET_PASSWORD), false);
  assert.equal(probe.unexpected500.error.message.includes('mongodb://'), false);
  assert.equal(probe.unexpected500.error.message.includes(WINDOWS_PATH), false);

  // Trusted errors behave the same in both environments.
  assert.equal(probe.service500.error.message, 'A valid tenant container is required');
  assert.equal(probe.service500.error.code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(Object.hasOwn(probe.service500.error, 'stack'), true);
  assert.equal(probe.untrusted400.error.message, 'Request failed');
  assert.equal(probe.untrusted400.error.code, 'ERROR');
  assert.equal(probe.invalidJson.error.code, 'INVALID_JSON');

  // The fixed fallback does not depend on the environment either.
  assert.equal(probe.service500BlankPublic.error.message, 'Internal server error');
  assert.equal(probe.service500BlankPublic.error.code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(probe.service500NoPublic.error.message, 'Internal server error');
  assert.equal(probe.service500NoPublic.error.code, 'SERVICE_CONFIGURATION_ERROR');
  // Development may echo raw text for an untrusted error; only production must
  // hide it (checked in the production test above).
  assert.equal(probe.forgedService.error.code, 'INTERNAL_ERROR');
  assert.notEqual(probe.forgedService.error.code, 'TENANT_INACTIVE');

  // The 404 and health contracts do not depend on the environment.
  assert.equal(probe.realNotFound.error.message, 'Route GET /api/v1/missing not found');
  assert.equal(probe.health.status, 200);
  assert.equal(probe.health.success, true);
  assert.equal(probe.health.message, 'TenantOS API is running');
  assert.deepEqual(Object.keys(probe.health).sort(), ['body', 'message', 'status', 'success']);
});

test('child process: staging sanitizes errors like production', () => {
  const probe = runProbe('staging');
  const everything = JSON.stringify(probe);

  assert.equal(probe.env, 'staging');

  // Unexpected 500: generic message, no stack, no secrets.
  assert.equal(probe.unexpected500.status, 500);
  assert.equal(probe.unexpected500.error.code, 'INTERNAL_ERROR');
  assert.equal(probe.unexpected500.error.message, 'Internal server error');
  assert.equal(Object.hasOwn(probe.unexpected500.error, 'stack'), false);
  assert.equal(probe.unexpected500.error.code === 'ENOENT', false);

  // Trusted 500 and 503 keep their public message.
  assert.equal(probe.service500.status, 500);
  assert.equal(probe.service500.error.code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(probe.service500.error.message, 'A valid tenant container is required');
  assert.equal(probe.service503.status, 503);
  assert.equal(probe.service503.error.code, 'TENANT_REPOSITORY_FAILURE');
  assert.equal(probe.service503.error.message, 'Unable to look up tenant');

  // Untrusted 400: fixed message and code.
  assert.equal(probe.untrusted400.status, 400);
  assert.equal(probe.untrusted400.error.code, 'ERROR');
  assert.equal(probe.untrusted400.error.message, 'Request failed');

  // Nothing sensitive anywhere in the staging responses.
  for (const secret of [SECRET_PASSWORD, SECRET_TOKEN, 'mongodb://', '10.1.2.3', 'C:\\', 'private_db', 'ENOENT', 'E11000', 'models is null', '"stack"']) {
    assert.equal(everything.includes(secret), false, `staging response leaked: ${secret}`);
  }
});

test('child process: test masks unexpected failures and keeps safe messages', () => {
  const probe = runProbe('test');
  const everything = JSON.stringify(probe);

  assert.equal(probe.env, 'test');

  assert.equal(probe.unexpected500.status, 500);
  assert.equal(probe.unexpected500.error.code, 'INTERNAL_ERROR');
  assert.equal(probe.unexpected500.error.message, 'Internal server error');
  assert.equal(Object.hasOwn(probe.unexpected500.error, 'stack'), false);
  assert.equal(probe.unexpected500.error.code === 'ENOENT', false);

  assert.equal(probe.service500.status, 500);
  assert.equal(probe.service500.error.code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(probe.service500.error.message, 'A valid tenant container is required');
  assert.equal(probe.service503.status, 503);
  assert.equal(probe.service503.error.code, 'TENANT_REPOSITORY_FAILURE');
  assert.equal(probe.service503.error.message, 'Unable to look up tenant');

  assert.equal(probe.tenantHostname403.status, 403);
  assert.equal(probe.tenantHostname403.error.code, 'RESERVED_SUBDOMAIN');

  assert.equal(probe.untrusted400.status, 400);
  assert.equal(probe.untrusted400.error.code, 'ERROR');
  assert.equal(probe.untrusted400.error.message, 'Request failed');

  assert.equal(probe.service500BlankPublic.status, 500);
  assert.equal(probe.service500BlankPublic.error.code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(probe.service500BlankPublic.error.message, 'Internal server error');
  assert.equal(Object.hasOwn(probe.service500BlankPublic.error, 'stack'), false);

  assert.equal(probe.forgedService.status, 500);
  assert.equal(probe.forgedService.error.code, 'INTERNAL_ERROR');
  assert.equal(probe.forgedService.error.message, 'Internal server error');

  assert.equal(probe.service500NoPublic.status, 500);
  assert.equal(probe.service500NoPublic.error.code, 'SERVICE_CONFIGURATION_ERROR');
  assert.equal(probe.service500NoPublic.error.message, 'Internal server error');
  assert.equal(Object.hasOwn(probe.service500NoPublic.error, 'stack'), false);

  assert.equal(probe.invalidJson.status, 400);
  assert.equal(probe.invalidJson.error.code, 'INVALID_JSON');
  assert.equal(probe.invalidJson.error.message, 'Request body contains invalid JSON');
  assert.equal(probe.tooLarge.status, 413);
  assert.equal(probe.tooLarge.error.message, 'Request body is too large');

  assert.equal(probe.realNotFound.status, 404);
  assert.equal(probe.realNotFound.error.message, 'Route GET /api/v1/missing not found');
  assert.equal(probe.notFoundQuery.status, 404);
  assert.equal(probe.notFoundQuery.error.message, 'Route GET /api/v1/nothing not found');

  assert.equal(probe.health.status, 200);
  assert.equal(probe.health.success, true);
  assert.equal(probe.health.message, 'TenantOS API is running');
  assert.deepEqual(Object.keys(probe.health).sort(), ['body', 'message', 'status', 'success']);

  for (const secret of [SECRET_PASSWORD, SECRET_TOKEN, 'mongodb://', '10.1.2.3', 'C:\\', 'private_db', 'ENOENT', 'E11000', 'models is null', '"stack"']) {
    assert.equal(everything.includes(secret), false, `test response leaked: ${secret}`);
  }
});
