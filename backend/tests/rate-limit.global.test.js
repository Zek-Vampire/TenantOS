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

function request(port, requestPath = '/api/v1/health') {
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
          resolve({ status: res.statusCode, body, headers: res.headers });
        });
      }
    );

    req.on('error', reject);
    req.end();
  });
}

test('global limiter applies to health and returns the shared 429 body', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    const port = server.address().port;
    const max = config.rateLimit.global.max;

    const first = await request(port);
    assert.equal(first.status, 200);
    assert.equal(first.body.success, true);
    assert.equal(first.body.message, 'TenantOS API is running');

    for (let index = 1; index < max; index += 1) {
      const allowed = await request(port);
      assert.equal(allowed.status, 200, `request ${index + 1} must be allowed`);
    }

    const limited = await request(port);
    assert.equal(limited.status, 429);
    assert.deepEqual(limited.body, EXPECTED_429_BODY);

    const headerNames = Object.keys(limited.headers).map((name) => name.toLowerCase());
    assert.equal(headerNames.includes('ratelimit'), true);
    assert.equal(headerNames.some((name) => name.startsWith('x-ratelimit')), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
