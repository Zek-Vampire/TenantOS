'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ENV_PATH = path.join(__dirname, '..', 'src', 'config', 'env.js');
const makeSecret = (label) => crypto.createHash('sha256').update(label).digest('base64url');

const VALID_AUTH = Object.freeze({
  AUTH_JWT_SECRET: makeSecret('config-test-jwt-secret'),
  AUTH_REFRESH_TOKEN_PEPPER: makeSecret('config-test-refresh-pepper'),
  AUTH_JWT_ISSUER: 'tenantos',
  AUTH_JWT_AUDIENCE: 'tenantos-api',
  AUTH_ACCESS_TOKEN_TTL: '15m',
  AUTH_REFRESH_TOKEN_TTL_DAYS: '7',
});

function buildEnv({ includeAuth = true, overrides = {} } = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('AUTH_')) {
      env[key] = value;
    }
  }

  Object.assign(env, {
    NODE_ENV: 'production',
    PORT: '5057',
    CLIENT_URL: 'http://tenantos.local:5173',
    ROOT_DOMAIN: 'tenantos.local',
    MONGO_URI: '',
    MONGO_DB_NAME: '',
  });

  if (includeAuth) {
    Object.assign(env, VALID_AUTH);
  }

  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }

  return env;
}

function probe({ includeAuth = true, overrides = {} } = {}) {
  const code = `const c = require(${JSON.stringify(ENV_PATH)});
console.log(JSON.stringify({
  hasAuth: c.auth !== undefined,
  authKeys: Object.keys(c.auth || {}).sort(),
  issuer: c.auth?.issuer,
  audience: c.auth?.audience,
  seconds: c.auth?.seconds,
  days: c.auth?.days,
  secretType: typeof c.auth?.secret,
  pepperType: typeof c.auth?.pepper,
  rootKeys: Object.keys(c),
  json: JSON.stringify(c),
  authJson: JSON.stringify(c.auth || null),
}));`;

  return spawnSync(process.execPath, ['-e', code], {
    env: buildEnv({ includeAuth, overrides }),
    encoding: 'utf8',
    timeout: 60000,
  });
}

function parse(result) {
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const lines = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'));
  assert.ok(lines.length > 0, result.stdout);
  return JSON.parse(lines[lines.length - 1]);
}

function failureOutput(result) {
  assert.notEqual(result.status, 0);
  return `${result.stdout}\n${result.stderr}`;
}

test('auth config: valid production settings load without exposing secrets', () => {
  const result = parse(probe());
  const output = `${result.json}\n${result.authJson}`;

  assert.equal(result.hasAuth, true);
  assert.deepEqual(result.authKeys, ['audience', 'days', 'issuer', 'seconds']);
  assert.equal(result.issuer, 'tenantos');
  assert.equal(result.audience, 'tenantos-api');
  assert.equal(result.seconds, 900);
  assert.equal(result.days, 7);
  assert.equal(result.secretType, 'string');
  assert.equal(result.pepperType, 'string');
  assert.equal(result.rootKeys.includes('auth'), false);
  assert.equal(output.includes(VALID_AUTH.AUTH_JWT_SECRET), false);
  assert.equal(output.includes(VALID_AUTH.AUTH_REFRESH_TOKEN_PEPPER), false);
});

test('auth config: production fails safely when authentication settings are missing', () => {
  const output = failureOutput(probe({ includeAuth: false }));

  assert.match(output, /Authentication configuration is invalid/);
  assert.match(output, /AUTH_JWT_SECRET/);
  assert.match(output, /AUTH_REFRESH_TOKEN_PEPPER/);
  assert.match(output, /Invalid environment configuration/);
});

test('auth config: malformed production values fail safely without echoing values', () => {
  const cases = [
    { AUTH_JWT_SECRET: 'too-short-secret' },
    { AUTH_REFRESH_TOKEN_PEPPER: VALID_AUTH.AUTH_JWT_SECRET },
    { AUTH_ACCESS_TOKEN_TTL: '0m' },
    { AUTH_ACCESS_TOKEN_TTL: '15' },
    { AUTH_REFRESH_TOKEN_TTL_DAYS: '1000' },
    { AUTH_REFRESH_TOKEN_TTL_DAYS: '7.5' },
    { AUTH_JWT_ISSUER: 'bad issuer' },
    { AUTH_JWT_AUDIENCE: '' },
    { AUTH_REFRESH_TOKEN_PEPPER: undefined },
  ];

  for (const overrides of cases) {
    const result = probe({ overrides });
    const output = failureOutput(result);

    assert.match(output, /Authentication configuration is invalid/);
    assert.match(output, /AUTH_JWT_SECRET/);
    for (const value of Object.values(overrides)) {
      if (typeof value === 'string' && value.length >= 8) {
        assert.equal(output.includes(value), false, `output must not include ${value}`);
      }
    }
    assert.equal(output.includes(VALID_AUTH.AUTH_JWT_SECRET), false);
    assert.equal(output.includes(VALID_AUTH.AUTH_REFRESH_TOKEN_PEPPER), false);
  }
});

test('auth config: development and test may start without authentication settings', () => {
  for (const env of ['development', 'test']) {
    const result = parse(probe({
      includeAuth: false,
      overrides: { NODE_ENV: env },
    }));

    assert.equal(result.hasAuth, false);
    assert.deepEqual(result.authKeys, []);
    assert.equal(result.secretType, 'undefined');
    assert.equal(result.pepperType, 'undefined');
  }
});

test('auth config: development and test reject a partial authentication configuration', () => {
  for (const env of ['development', 'test']) {
    const output = failureOutput(probe({
      includeAuth: false,
      overrides: {
        NODE_ENV: env,
        AUTH_JWT_SECRET: VALID_AUTH.AUTH_JWT_SECRET,
      },
    }));

    assert.match(output, /Authentication configuration is invalid/);
    assert.equal(output.includes(VALID_AUTH.AUTH_JWT_SECRET), false);
  }
});
