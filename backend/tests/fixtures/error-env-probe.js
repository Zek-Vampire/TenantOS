'use strict';

// Runs in a child process so one environment setting can be tested at a time.
// It answers a fixed set of error cases and prints one JSON summary line.
// It never touches MongoDB and it never opens a fixed port.

const http = require('node:http');
const express = require('express');

const app = require('../../src/app');
const errorHandler = require('../../src/middleware/error.middleware');
const notFound = require('../../src/middleware/not-found.middleware');
const { ServiceError } = require('../../src/utils/service-error');
const { TenantHostnameError } = require('../../src/utils/tenant-hostname');

const SECRET_PASSWORD = 's3cret-p4ss';
const SECRET_TOKEN = 'tok_live_abc123';
const WINDOWS_PATH = 'C:\\Users\\GODSON\\private\\keys.pem';

const FAKE_URI = `mongodb://admin:${SECRET_PASSWORD}@10.1.2.3:27017/private_db`;

function request(server, { path, method = 'GET', host = 'tenantos.local', body } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host, Connection: 'close' };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }

    const req = http.request(
      { host: '127.0.0.1', port: server.address().port, path, method, headers },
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

          resolve({ status: res.statusCode, body: parsed });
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

async function call(server, options) {
  const result = await request(server, options);

  return {
    status: result.status,
    body: typeof result.body,
    error: result.body && typeof result.body === 'object' ? result.body.error : undefined,
    data: result.body && typeof result.body === 'object' ? result.body.data : undefined,
    success: result.body && typeof result.body === 'object' ? result.body.success : undefined,
    message: result.body && typeof result.body === 'object' ? result.body.message : undefined,
    raw: typeof result.body === 'string' ? result.body : undefined,
  };
}

const mini = express();
mini.use(express.json({ limit: '1kb' }));

mini.post('/invalid-json', (req, res) => {
  res.status(200).json({ ok: true });
});

mini.post('/too-large', (req, res) => {
  res.status(200).json({ ok: true });
});

mini.get('/unexpected-500', () => {
  const error = new Error(`read failed ${WINDOWS_PATH} ${FAKE_URI}`);
  error.code = 'ENOENT';
  throw error;
});

mini.get('/service-500', () => {
  throw new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: 'internal detail: models is null for private_db',
    statusCode: 500,
    publicMessage: 'A valid tenant container is required',
  });
});

mini.get('/service-503', () => {
  throw new ServiceError({
    code: 'TENANT_REPOSITORY_FAILURE',
    message: 'repository failed for private_db',
    statusCode: 503,
    publicMessage: 'Unable to look up tenant',
  });
});

mini.get('/tenant-hostname-403', () => {
  throw new TenantHostnameError(
    'RESERVED_SUBDOMAIN',
    'This subdomain is reserved and cannot be used as a tenant',
    403
  );
});

mini.get('/untrusted-400', () => {
  const error = new Error(`lookup failed ${FAKE_URI} password=${SECRET_PASSWORD}`);
  error.status = 400;
  error.code = 'E11000';
  throw error;
});

// A genuine ServiceError with a blank public message and a secret internal one.
mini.get('/service-500-blank-public', () => {
  throw new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: `read failed ${FAKE_URI}`,
    statusCode: 500,
    publicMessage: '   ',
  });
});

// Internal diagnostic text and a secret cause, with no publicMessage at all.
mini.get('/service-500-no-public', () => {
  throw new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message: `internal detail: ${FAKE_URI}`,
    statusCode: 500,
    cause: new Error(`driver said ${FAKE_URI} password=${SECRET_PASSWORD}`),
  });
});

// An object that borrows the ServiceError prototype: not a genuine instance.
mini.get('/forged-service', () => {
  const forged = Object.create(ServiceError.prototype);
  forged.code = 'TENANT_INACTIVE';
  forged.statusCode = 500;
  forged.message = `forged failure ${FAKE_URI}`;
  throw forged;
});

mini.use(errorHandler);

const notFoundOnly = express();
notFoundOnly.use(notFound);

async function run() {
  const summary = { env: process.env.NODE_ENV };

  const appServer = app.listen(0);
  const miniServer = mini.listen(0);
  const notFoundServer = notFoundOnly.listen(0);

  await Promise.all([appServer, miniServer, notFoundServer].map((server) => new Promise((resolve) => {
    server.once('listening', resolve);
  })));

  try {
    summary.health = await call(appServer, { path: '/api/v1/health' });
    summary.realNotFound = await call(appServer, { path: `/api/v1/missing?token=${SECRET_TOKEN}` });
    summary.unexpected500 = await call(miniServer, { path: '/unexpected-500' });
    summary.service500 = await call(miniServer, { path: '/service-500' });
    summary.service503 = await call(miniServer, { path: '/service-503' });
    summary.tenantHostname403 = await call(miniServer, { path: '/tenant-hostname-403' });
    summary.untrusted400 = await call(miniServer, { path: '/untrusted-400' });
    summary.service500BlankPublic = await call(miniServer, { path: '/service-500-blank-public' });
    summary.forgedService = await call(miniServer, { path: '/forged-service' });
    summary.service500NoPublic = await call(miniServer, { path: '/service-500-no-public' });
    summary.invalidJson = await call(miniServer, {
      path: '/invalid-json',
      method: 'POST',
      body: '{"a":',
    });
    summary.tooLarge = await call(miniServer, {
      path: '/too-large',
      method: 'POST',
      body: JSON.stringify({ data: 'x'.repeat(2000) }),
    });
    summary.notFoundQuery = await call(notFoundServer, {
      path: `/api/v1/nothing?password=${SECRET_PASSWORD}&token=${SECRET_TOKEN}`,
    });
  } finally {
    await Promise.all(
      [appServer, miniServer, notFoundServer].map(
        (server) => new Promise((resolve) => server.close(resolve))
      )
    );
  }

  console.log(JSON.stringify(summary));
}

run().catch((error) => {
  console.error('probe failed:', error && error.message);
  process.exit(1);
});
