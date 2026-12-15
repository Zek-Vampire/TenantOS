'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const app = require('../src/app');
const config = require('../src/config/env');

const EXPECTED_429_BODY = {
  success: false,
  error: {
    code: 'TOO_MANY_REQUESTS',
    message: 'Too many requests, please try again later',
  },
};

function request(port, { requestPath = '/', host = 'tenantos.local', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: requestPath,
        method: 'GET',
        headers: { Host: host, Connection: 'close', ...headers },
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
          resolve({ status: res.statusCode, body, headers: res.headers });
        });
      }
    );

    req.on('error', reject);
    req.end();
  });
}

test('tenant route keeps working and its route limiter returns the shared 429 body', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    const port = server.address().port;
    const max = config.rateLimit.tenant.max;

    const first = await request(port, {
      requestPath: '/api/v1/tenant/context',
      host: 'acme.tenantos.local',
    });

    assert.equal(first.status, 200);
    assert.equal(first.body.success, true);
    assert.deepEqual(first.body.data.tenant, {
      slug: 'acme',
      hostname: 'acme.tenantos.local',
    });

    // The first request counts as one of the allowed requests.
    for (let index = 1; index < max; index += 1) {
      const allowed = await request(port, {
        requestPath: '/api/v1/tenant/context',
        host: 'acme.tenantos.local',
      });
      assert.equal(allowed.status, 200, `request ${index + 1} must be allowed`);
    }

    const limited = await request(port, {
      requestPath: '/api/v1/tenant/context',
      host: 'acme.tenantos.local',
    });

    assert.equal(limited.status, 429);
    assert.deepEqual(limited.body, EXPECTED_429_BODY);

    const headerNames = Object.keys(limited.headers).map((name) => name.toLowerCase());
    assert.equal(headerNames.includes('ratelimit'), true);
    assert.equal(headerNames.some((name) => name.startsWith('x-ratelimit')), false);

    // Another hostname gets the same generic 429. The rate limiter does not
    // reveal whether a tenant exists.
    const otherTenant = await request(port, {
      requestPath: '/api/v1/tenant/context',
      host: 'does-not-exist.tenantos.local',
    });

    assert.equal(otherTenant.status, 429);
    assert.deepEqual(otherTenant.body, EXPECTED_429_BODY);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
