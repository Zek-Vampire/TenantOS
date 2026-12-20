'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const express = require('express');

const app = require('../src/app');
const config = require('../src/config/env');
const { parseTrustProxy, MAX_TRUST_PROXY_HOPS } = require('../src/utils/trust-proxy');

const ENV_PATH = path.join(__dirname, '..', 'src', 'config', 'env.js');

function request(port, { requestPath = '/ip', host = 'tenantos.local', headers = {} } = {}) {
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
          resolve({ status: res.statusCode, body });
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

function buildIpApp(trustProxy) {
  const mini = express();
  mini.set('trust proxy', trustProxy);
  mini.get('/ip', (req, res) => {
    res.json({ ip: req.ip, ips: req.ips });
  });
  return mini;
}

const isLoopback = (ip) => /^(::ffff:)?127\.0\.0\.1$/.test(ip) || ip === '::1';

const crypto = require('node:crypto');
const makeSecret = (label) => crypto.createHash('sha256').update(label).digest('base64url');
const AUTH_TEST_ENV = Object.freeze({
  AUTH_JWT_SECRET: makeSecret('trust-proxy-jwt-secret'),
  AUTH_REFRESH_TOKEN_PEPPER: makeSecret('trust-proxy-refresh-pepper'),
  AUTH_JWT_ISSUER: 'tenantos',
  AUTH_JWT_AUDIENCE: 'tenantos-api',
  AUTH_ACCESS_TOKEN_TTL: '15m',
  AUTH_REFRESH_TOKEN_TTL_DAYS: '7',
});

function runConfigProbe(extraEnv) {
  return spawnSync(process.execPath, ['-e', `require(${JSON.stringify(ENV_PATH)})`], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '5057',
      MONGO_URI: '',
      MONGO_DB_NAME: '',
      ...AUTH_TEST_ENV,
      ...extraEnv,
    },
    encoding: 'utf8',
    timeout: 60000,
  });
}

function runConfigValueProbe(trustProxy) {
  const code = `const c = require(${JSON.stringify(ENV_PATH)}); console.log(JSON.stringify({ trustProxy: c.trustProxy }));`;
  return spawnSync(process.execPath, ['-e', code], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '5057',
      MONGO_URI: '',
      MONGO_DB_NAME: '',
      ...AUTH_TEST_ENV,
      TRUST_PROXY: trustProxy,
    },
    encoding: 'utf8',
    timeout: 60000,
  });
}

// --- parser --------------------------------------------------------------

test('trust proxy: unset, empty and false mean no trusted proxy', () => {
  for (const raw of [undefined, null, '', '   ', 'false', 'FALSE', 'False', '0']) {
    assert.deepEqual(parseTrustProxy(raw), { ok: true, value: false }, `input: ${String(raw)}`);
  }
});

test('trust proxy: an integer hop count from 1 to 10 is accepted', () => {
  for (let hops = 1; hops <= MAX_TRUST_PROXY_HOPS; hops += 1) {
    assert.deepEqual(parseTrustProxy(String(hops)), { ok: true, value: hops });
  }

  assert.deepEqual(parseTrustProxy(' 2 '), { ok: true, value: 2 });
});

test('trust proxy: true, wildcard and malformed values are rejected', () => {
  const invalid = ['true', 'TRUE', '*', '-1', '11', '1.5', 'abc', 'loopback', '1,2', '"1"', 1];

  for (const raw of invalid) {
    const result = parseTrustProxy(raw);
    assert.equal(result.ok, false, `input must be rejected: ${String(raw)}`);
    assert.match(result.error, /TRUST_PROXY/);
  }
});

// --- configuration -------------------------------------------------------

test('trust proxy: the default app configuration trusts no proxy', () => {
  assert.equal(config.trustProxy, false);
  assert.equal(app.get('trust proxy'), config.trustProxy);
});

test('trust proxy: a valid environment value configures the hop count', () => {
  const result = runConfigValueProbe('2');

  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'));

  assert.equal(lines.length > 0, true, result.stdout);
  assert.equal(JSON.parse(lines[lines.length - 1]).trustProxy, 2);
});

test('trust proxy: invalid environment values stop startup', () => {
  for (const value of ['true', '*', '11', 'abc', '-1']) {
    const result = runConfigProbe({ TRUST_PROXY: value });
    const output = `${result.stdout}\n${result.stderr}`;

    assert.notEqual(result.status, 0, `TRUST_PROXY=${value} must fail`);
    assert.match(output, /TRUST_PROXY/);
    assert.match(output, /Invalid environment configuration/);
  }
});

// --- request client IP behavior -----------------------------------------

test('trust proxy: forwarded headers are ignored when trust proxy is false', async () => {
  await withServer(buildIpApp(false), async (port) => {
    const response = await request(port, {
      headers: { 'X-Forwarded-For': '203.0.113.50' },
    });

    assert.equal(response.status, 200);
    assert.equal(isLoopback(response.body.ip), true, `unexpected ip: ${response.body.ip}`);
    assert.notEqual(response.body.ip, '203.0.113.50');
    assert.deepEqual(response.body.ips, []);
  });
});

test('trust proxy: one trusted hop uses the rightmost forwarded address', async () => {
  await withServer(buildIpApp(1), async (port) => {
    const single = await request(port, {
      headers: { 'X-Forwarded-For': '198.51.100.7' },
    });

    assert.equal(single.status, 200);
    assert.equal(single.body.ip, '198.51.100.7');

    // The trusted proxy appends the real client on the right. Extra values on
    // the left were supplied by the client and must not become req.ip.
    const spoofedPrefix = await request(port, {
      headers: { 'X-Forwarded-For': '203.0.113.9, 198.51.100.7' },
    });

    assert.equal(spoofedPrefix.body.ip, '198.51.100.7');
    assert.notEqual(spoofedPrefix.body.ip, '203.0.113.9');
  });
});

test('trust proxy: two trusted hops use the second address from the right', async () => {
  await withServer(buildIpApp(2), async (port) => {
    const response = await request(port, {
      headers: { 'X-Forwarded-For': '203.0.113.9, 198.51.100.7, 192.0.2.10' },
    });

    assert.equal(response.body.ip, '198.51.100.7');
  });
});
