'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const {
  createRateLimiter,
  rateLimiters,
  RATE_LIMIT_ERROR_CODE,
  RATE_LIMIT_ERROR_MESSAGE,
} = require('../src/middleware/rate-limit.middleware');
const config = require('../src/config/env');

const EXPECTED_429_BODY = {
  success: false,
  error: {
    code: 'TOO_MANY_REQUESTS',
    message: 'Too many requests, please try again later',
  },
};

function request(port, { requestPath = '/limited', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: requestPath,
        method: 'GET',
        headers: { Host: 'tenantos.local', Connection: 'close', ...headers },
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

async function withServer(expressApp, run) {
  const server = expressApp.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    return await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function buildLimitedApp(limiter, trustProxy = false) {
  const mini = express();
  mini.set('trust proxy', trustProxy);
  mini.get('/limited', limiter, (req, res) => res.status(200).json({ success: true, ip: req.ip }));
  return mini;
}

// --- limiter factory -----------------------------------------------------

test('rate limit: createRateLimiter rejects invalid options', () => {
  const invalid = [
    {},
    { windowMs: 0, limit: 1 },
    { windowMs: -1, limit: 1 },
    { windowMs: 1.5, limit: 1 },
    { windowMs: '1000', limit: 1 },
    { windowMs: 1000, limit: 0 },
    { windowMs: 1000, limit: -1 },
    { windowMs: 1000, limit: 1.5 },
    { windowMs: 1000, limit: '1' },
  ];

  for (const options of invalid) {
    assert.throws(() => createRateLimiter(options), RangeError, JSON.stringify(options));
  }
});

test('rate limit: named limiters exist and keep independent default limits', () => {
  assert.equal(typeof rateLimiters.global, 'function');
  assert.equal(typeof rateLimiters.auth, 'function');
  assert.equal(typeof rateLimiters.tenant, 'function');
  assert.equal(typeof rateLimiters.sensitiveWrite, 'function');

  assert.notEqual(rateLimiters.global, rateLimiters.auth);
  assert.notEqual(rateLimiters.auth, rateLimiters.tenant);
  assert.notEqual(rateLimiters.tenant, rateLimiters.sensitiveWrite);

  assert.equal(config.rateLimit.windowMs, config.rateLimit.global.windowMs);
  assert.equal(config.rateLimit.max, config.rateLimit.global.max);

  assert.deepEqual(config.rateLimit.global, { windowMs: 15 * 60 * 1000, max: 100 });
  assert.deepEqual(config.rateLimit.auth, { windowMs: 15 * 60 * 1000, max: 20 });
  assert.deepEqual(config.rateLimit.tenant, { windowMs: 15 * 60 * 1000, max: 60 });
  assert.deepEqual(config.rateLimit.sensitiveWrite, { windowMs: 15 * 60 * 1000, max: 30 });
});

// --- limiter behavior ----------------------------------------------------

test('rate limit: a route limiter returns 429 with the shared error body and standard headers', async () => {
  const limiter = createRateLimiter({ windowMs: 60000, limit: 2 });
  const mini = buildLimitedApp(limiter);

  await withServer(mini, async (port) => {
    const first = await request(port);
    const second = await request(port);
    const third = await request(port);

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);

    assert.equal(third.status, 429);
    assert.deepEqual(third.body, EXPECTED_429_BODY);
    assert.equal(third.body.error.code, RATE_LIMIT_ERROR_CODE);
    assert.equal(third.body.error.message, RATE_LIMIT_ERROR_MESSAGE);

    // Standard draft-8 headers are sent; legacy X-RateLimit-* headers are not.
    const headerNames = Object.keys(third.headers).map((name) => name.toLowerCase());
    assert.equal(headerNames.includes('ratelimit'), true, `headers: ${headerNames.join(', ')}`);
    assert.equal(headerNames.some((name) => name.startsWith('x-ratelimit')), false);

    const allowedHeaderNames = Object.keys(first.headers).map((name) => name.toLowerCase());
    assert.equal(allowedHeaderNames.includes('ratelimit'), true);
    assert.equal(allowedHeaderNames.some((name) => name.startsWith('x-ratelimit')), false);
  });
});

test('rate limit: separate limiter instances keep independent counters', async () => {
  const limiterA = createRateLimiter({ windowMs: 60000, limit: 2 });
  const limiterB = createRateLimiter({ windowMs: 60000, limit: 3 });

  const mini = express();
  mini.get('/a', limiterA, (req, res) => res.status(200).json({ success: true }));
  mini.get('/b', limiterB, (req, res) => res.status(200).json({ success: true }));

  await withServer(mini, async (port) => {
    assert.equal((await request(port, { requestPath: '/a' })).status, 200);
    assert.equal((await request(port, { requestPath: '/a' })).status, 200);
    assert.equal((await request(port, { requestPath: '/a' })).status, 429);

    // Exhausting limiter A must not affect limiter B.
    assert.equal((await request(port, { requestPath: '/b' })).status, 200);
    assert.equal((await request(port, { requestPath: '/b' })).status, 200);
    assert.equal((await request(port, { requestPath: '/b' })).status, 200);
    assert.equal((await request(port, { requestPath: '/b' })).status, 429);
  });
});

// --- client IP and trust proxy ------------------------------------------

test('rate limit: forwarded headers do not bypass the limiter when trust proxy is false', async () => {
  const limiter = createRateLimiter({ windowMs: 60000, limit: 2 });
  const mini = buildLimitedApp(limiter, false);

  await withServer(mini, async (port) => {
    assert.equal(
      (await request(port, { headers: { 'X-Forwarded-For': '203.0.113.1' } })).status,
      200
    );
    assert.equal(
      (await request(port, { headers: { 'X-Forwarded-For': '203.0.113.2' } })).status,
      200
    );

    // All requests come from the same socket address, so changing the spoofed
    // header does not create a new bucket.
    const third = await request(port, { headers: { 'X-Forwarded-For': '203.0.113.3' } });
    assert.equal(third.status, 429);
    assert.deepEqual(third.body, EXPECTED_429_BODY);
  });
});

test('rate limit: with one trusted proxy the rightmost forwarded address is the limiter key', async () => {
  const limiter = createRateLimiter({ windowMs: 60000, limit: 2 });
  const mini = buildLimitedApp(limiter, 1);

  await withServer(mini, async (port) => {
    // Client A uses its limit.
    assert.equal(
      (await request(port, { headers: { 'X-Forwarded-For': '203.0.113.7' } })).status,
      200
    );
    assert.equal(
      (await request(port, { headers: { 'X-Forwarded-For': '203.0.113.7' } })).status,
      200
    );

    // A spoofed extra value on the left does not change the rightmost address
    // appended by the trusted proxy, so client A is still blocked.
    const spoofed = await request(port, {
      headers: { 'X-Forwarded-For': '198.51.100.99, 203.0.113.7' },
    });
    assert.equal(spoofed.status, 429);
    assert.deepEqual(spoofed.body, EXPECTED_429_BODY);

    // Client B has its own bucket.
    const otherClient = await request(port, {
      headers: { 'X-Forwarded-For': '203.0.113.8' },
    });
    assert.equal(otherClient.status, 200);
  });
});
