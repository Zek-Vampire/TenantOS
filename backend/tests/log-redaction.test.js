'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const config = require('../src/config/env');
const { redact } = require('../src/utils/log-redaction');
const errorHandler = require('../src/middleware/error.middleware');
const { ServiceError } = require('../src/utils/service-error');

// --- helpers -------------------------------------------------------------

const SECRET_PASSWORD = 's3cret-p4ss';
const SECRET_TOKEN = 'tok_live_abc123';
const WINDOWS_DIR = 'C:\\Vampire Projects\\github_repo\\TenantOS\\backend\\src\\server.js:42';

function assertNoSecrets(text) {
  assert.equal(text.includes(SECRET_PASSWORD), false, `password leaked: ${text}`);
  assert.equal(text.includes(SECRET_TOKEN), false, `token leaked: ${text}`);
  assert.equal(text.includes('mongodb://'), false, `mongodb uri leaked: ${text}`);
  assert.equal(text.includes('mongodb+srv://'), false, `mongodb uri leaked: ${text}`);
  assert.equal(text.includes('C:\\'), false, `windows path leaked: ${text}`);
  assert.equal(text.includes('/home/'), false, `unix path leaked: ${text}`);
}

function request(server, { path = '/', method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: server.address().port,
        path,
        method,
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
          resolve({ status: res.statusCode, body });
        });
      }
    );

    req.on('error', reject);
    req.end();
  });
}

// Runs a request with console.error captured, so the test can inspect the log.
async function withCapturedLog(app, path) {
  const lines = [];
  const original = console.error;

  console.error = (...args) => {
    lines.push(args.map((part) => String(part)).join(' '));
  };

  const server = app.listen(0);

  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });

    const response = await request(server, { path });
    return { response, log: lines.join('\n'), lines };
  } finally {
    console.error = original;
    await new Promise((resolve) => server.close(resolve));
  }
}

function buildApp(routes) {
  const app = express();

  for (const [path, handler] of Object.entries(routes)) {
    app.get(path, handler);
  }

  app.use(errorHandler);
  return app;
}

// --- redact(): connection strings ---------------------------------------

test('redact: removes a MongoDB URI that contains a username and password', () => {
  const text = `connect failed mongodb://admin:${SECRET_PASSWORD}@10.1.2.3:27017/db?authSource=admin`;

  const result = redact(text);

  assert.equal(result, 'connect failed [redacted-mongodb-uri]');
  assertNoSecrets(result);
  assert.equal(result.includes('admin'), false);
  assert.equal(result.includes('10.1.2.3'), false);
});

test('redact: removes a mongodb+srv URI with credentials', () => {
  const text = `MongooseServerSelectionError: mongodb+srv://app:${SECRET_PASSWORD}@cluster0.example.net/mongo`;

  const result = redact(text);

  assert.equal(result, 'MongooseServerSelectionError: [redacted-mongodb-uri]');
  assertNoSecrets(result);
});

test('redact: removes credentials from other URI schemes but keeps the host', () => {
  const result = redact(`redis://cacheuser:${SECRET_PASSWORD}@cache.internal:6379/0`);

  assert.equal(result, 'redis://[redacted-credentials]@cache.internal:6379/0');
  assertNoSecrets(result);
});

test('redact: removes a bearer token and keeps the word Bearer', () => {
  const result = redact(`upstream said Authorization: Bearer ${SECRET_TOKEN}`);

  assert.equal(result, 'upstream said Authorization: Bearer [redacted]');
  assertNoSecrets(result);
});

test('redact: removes basic credentials', () => {
  const result = redact('Proxy-Authorization: Basic YWRtaW46czNjcmV0');

  assert.equal(result.includes('YWRtaW46czNjcmV0'), false);
});

// --- redact(): assignments and tokens -----------------------------------

test('redact: removes a token and a password given as query parameters', () => {
  const result = redact(`/api/v1/tenant?token=${SECRET_TOKEN}&password=${SECRET_PASSWORD}`);

  assert.equal(result, '/api/v1/tenant?token=[redacted]&password=[redacted]');
  assertNoSecrets(result);
});

test('redact: removes secret values written with a colon', () => {
  const result = redact(`client_secret: ${SECRET_PASSWORD} apiKey=${SECRET_TOKEN}`);

  assert.equal(result, 'client_secret: [redacted] apiKey=[redacted]');
  assertNoSecrets(result);
});

// --- redact(): filesystem paths -----------------------------------------

test('redact: removes a Windows path that contains spaces', () => {
  const result = redact(`open failed at ${WINDOWS_DIR}`);

  assert.equal(result, 'open failed at [redacted-path]');
  assertNoSecrets(result);
  assert.equal(result.includes('GODSON'), false);
});

test('redact: removes a Unix path', () => {
  const result = redact('ENOENT: no such file or directory /home/deploy/.ssh/id_rsa');

  assert.equal(result, 'ENOENT: no such file or directory [redacted-path]');
  assertNoSecrets(result);
});

test('redact: removes a UNC network path', () => {
  const result = redact('cannot read \\\\fileserver\\share\\creds.json');

  assert.equal(result.includes('fileserver'), false);
});

// --- redact(): ordinary and malformed input -----------------------------

test('redact: leaves ordinary debugging messages unchanged', () => {
  const messages = [
    'Tenant service is not ready',
    'connect ECONNREFUSED 127.0.0.1:27099',
    'Route GET /api/v1/tenant not found',
    'Validation failed: name is required',
    'Request body contains invalid JSON',
    'Master database is not connected',
    'MongooseServerSelectionError: connect ETIMEDOUT 127.0.0.1:27017',
    '/api/v1/tenant?limit=10',
  ];

  for (const message of messages) {
    assert.equal(redact(message), message);
  }
});

test('redact: handles malformed and unexpected error text without throwing', () => {
  assert.equal(redact(undefined), 'undefined');
  assert.equal(redact(null), 'null');
  assert.equal(redact(''), '');
  assert.equal(redact(42), '42');
  assert.equal(redact({ code: 'ETIMEDOUT' }), '[object Object]');
  assert.equal(redact(Symbol('boom')), 'Symbol(boom)');

  const hostile = {
    toString() {
      throw new Error('cannot convert');
    },
  };
  assert.equal(redact(hostile), '[unprintable value]');
});

test('redact: is stable when its own placeholder is redacted again', () => {
  const once = redact(`mongodb://admin:${SECRET_PASSWORD}@host/db at C:\\secret\\app.js:1`);

  assert.equal(redact(once), once);
  assertNoSecrets(once);
});

test('redact: removes every secret when a message has more than one', () => {
  const result = redact(
    `first mongodb://a:${SECRET_PASSWORD}@h1/db then mongodb://b:${SECRET_PASSWORD}@h2/db token=${SECRET_TOKEN}`
  );

  assert.equal(result.includes(SECRET_PASSWORD), false);
  assertNoSecrets(result);
});

// --- error middleware integration ---------------------------------------

test('error middleware: a 500 log line is redacted but the error response keeps its shape', async () => {
  const app = buildApp({
    '/api/v1/boom': () => {
      throw new Error(
        `connect ECONNREFUSED mongodb://admin:${SECRET_PASSWORD}@10.1.2.3:27017 at ${WINDOWS_DIR}`
      );
    },
  });

  const { response, log } = await withCapturedLog(app, '/api/v1/boom');

  assert.equal(response.status, 500);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, 'INTERNAL_ERROR');

  assert.match(log, /^\[error\] GET \/api\/v1\/boom - /);
  assert.match(log, /connect ECONNREFUSED \[redacted-mongodb-uri\] at \[redacted-path\]/);
  assertNoSecrets(log);
  assert.equal(log.includes('at [redacted-path]'), true);
});

test('error middleware: a token in the request URL is not written to the log', async () => {
  const app = buildApp({
    '/api/v1/tenant': () => {
      throw new Error('lookup failed');
    },
  });

  const { response, log } = await withCapturedLog(app, `/api/v1/tenant?token=${SECRET_TOKEN}`);

  assert.equal(response.status, 500);
  assertNoSecrets(log);
  assert.match(log, /^\[error\] GET \/api\/v1\/tenant\?token=\[redacted\] - lookup failed$/);
});

test('error middleware: a 5xx ServiceError log stays readable and the response is unchanged', async () => {
  const app = buildApp({
    '/api/v1/tenant': () => {
      throw new ServiceError({
        code: 'TENANT_CONTAINER_UNAVAILABLE',
        message: 'Tenant service is not ready',
        statusCode: 503,
        publicMessage: 'Tenant service is not ready',
      });
    },
  });

  const { response, log } = await withCapturedLog(app, '/api/v1/tenant');

  assert.equal(response.status, 503);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, 'TENANT_CONTAINER_UNAVAILABLE');
  assert.equal(response.body.error.message, 'Tenant service is not ready');

  // The stack is added only in development, exactly as before this change.
  assert.equal(Object.hasOwn(response.body.error, 'stack'), config.isDevelopment);
  assert.equal(log, '[error] GET /api/v1/tenant - Tenant service is not ready');
});

test('error middleware: a 5xx ServiceError log keeps the private diagnostic redacted and returns only the public message', async () => {
  const app = buildApp({
    '/api/v1/tenant': () => {
      throw new ServiceError({
        code: 'AUTH_REPOSITORY_FAILURE',
        message: `session lookup failed mongodb://admin:${SECRET_PASSWORD}@10.1.2.3:27017/private_db at ${WINDOWS_DIR}`,
        statusCode: 503,
        publicMessage: 'Authentication unavailable',
        cause: new Error(`driver failed mongodb://admin:${SECRET_PASSWORD}@10.1.2.3:27017/private_db`),
      });
    },
  });

  const { response, log } = await withCapturedLog(app, '/api/v1/tenant');

  assert.equal(response.status, 503);
  assert.equal(response.body.error.code, 'AUTH_REPOSITORY_FAILURE');
  assert.equal(response.body.error.message, 'Authentication unavailable');

  assert.match(log, /^\[error\] GET \/api\/v1\/tenant - /);
  assert.match(log, /session lookup failed \[redacted-mongodb-uri\] at \[redacted-path\]/);
  assertNoSecrets(log);

  const raw = JSON.stringify(response.body);
  assert.equal(raw.includes(SECRET_PASSWORD), false);
  assert.equal(raw.includes('mongodb://'), false);
  assert.equal(raw.includes('session lookup failed'), false);
  assert.equal(raw.includes('driver failed'), false);
});

test('error middleware: an error with no message is still logged and answered', async () => {
  const app = buildApp({
    '/api/v1/blank': () => {
      const error = new Error();
      error.message = '';
      throw error;
    },
  });

  const { response, log } = await withCapturedLog(app, '/api/v1/blank');

  assert.equal(response.status, 500);
  assert.equal(response.body.error.code, 'INTERNAL_ERROR');
  assert.equal(log, '[error] GET /api/v1/blank - no message');
});

test('error middleware: 4xx responses are not written to the error log', async () => {
  const app = buildApp({
    '/api/v1/client-error': () => {
      throw new ServiceError({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant not found',
        statusCode: 404,
        publicMessage: 'Tenant not found',
      });
    },
  });

  const { response, lines } = await withCapturedLog(app, '/api/v1/client-error');

  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'TENANT_NOT_FOUND');
  assert.deepEqual(lines, []);
});
