'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ENV_PATH = path.join(__dirname, '..', 'src', 'config', 'env.js');
const makeSecret = (label) => crypto.createHash('sha256').update(label).digest('base64url');
const AUTH_TEST_ENV = Object.freeze({
  AUTH_JWT_SECRET: makeSecret('env-parsing-jwt-secret'),
  AUTH_REFRESH_TOKEN_PEPPER: makeSecret('env-parsing-refresh-pepper'),
  AUTH_JWT_ISSUER: 'tenantos',
  AUTH_JWT_AUDIENCE: 'tenantos-api',
  AUTH_ACCESS_TOKEN_TTL: '15m',
  AUTH_REFRESH_TOKEN_TTL_DAYS: '7',
});

const BLANK_RATE_LIMIT_ENV = {
  TRUST_PROXY: '',
  RATE_LIMIT_GLOBAL_WINDOW_MS: '',
  RATE_LIMIT_GLOBAL_MAX: '',
  RATE_LIMIT_AUTH_WINDOW_MS: '',
  RATE_LIMIT_AUTH_MAX: '',
  RATE_LIMIT_TENANT_WINDOW_MS: '',
  RATE_LIMIT_TENANT_MAX: '',
  RATE_LIMIT_WRITE_WINDOW_MS: '',
  RATE_LIMIT_WRITE_MAX: '',
};

function runConfigProbe(extraEnv) {
  const code = `const c = require(${JSON.stringify(ENV_PATH)}); console.log(JSON.stringify({
  env: c.env,
  isDevelopment: c.isDevelopment,
  isTest: c.isTest,
  isStaging: c.isStaging,
  isProduction: c.isProduction,
  port: c.port,
  global: c.rateLimit.global,
  auth: c.rateLimit.auth,
  tenant: c.rateLimit.tenant,
  sensitiveWrite: c.rateLimit.sensitiveWrite,
}));`;

  return spawnSync(process.execPath, ['-e', code], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '5057',
      MONGO_URI: '',
      MONGO_DB_NAME: '',
      ...BLANK_RATE_LIMIT_ENV,
      ...AUTH_TEST_ENV,
      ...extraEnv,
    },
    encoding: 'utf8',
    timeout: 60000,
  });
}

function readOutcome(result) {
  if (result.status !== 0) {
    return { ok: false, output: `${result.stdout}\n${result.stderr}` };
  }

  const lines = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'));

  assert.equal(lines.length > 0, true, result.stdout);
  return { ok: true, config: JSON.parse(lines[lines.length - 1]) };
}

test('env parsing: valid decimal integers are accepted within bounds', () => {
  const outcome = readOutcome(
    runConfigProbe({
      PORT: '5099',
      RATE_LIMIT_GLOBAL_MAX: '250',
      RATE_LIMIT_GLOBAL_WINDOW_MS: '120000',
      RATE_LIMIT_AUTH_MAX: '1',
      RATE_LIMIT_TENANT_WINDOW_MS: '1000',
      RATE_LIMIT_WRITE_MAX: '1000000',
    })
  );

  assert.equal(outcome.ok, true, outcome.output);
  assert.equal(outcome.config.port, 5099);
  assert.equal(outcome.config.global.max, 250);
  assert.equal(outcome.config.global.windowMs, 120000);
  assert.equal(outcome.config.auth.max, 1);
  assert.equal(outcome.config.tenant.windowMs, 1000);
  assert.equal(outcome.config.sensitiveWrite.max, 1000000);
});

test('env parsing: empty and whitespace-only values use the documented defaults', () => {
  const outcome = readOutcome(
    runConfigProbe({
      PORT: '',
      RATE_LIMIT_GLOBAL_MAX: '   ',
      RATE_LIMIT_TENANT_WINDOW_MS: '',
    })
  );

  assert.equal(outcome.ok, true, outcome.output);
  assert.equal(outcome.config.port, 5000);
  assert.equal(outcome.config.global.max, 100);
  assert.equal(outcome.config.tenant.windowMs, 15 * 60 * 1000);
});

test('env parsing: non-decimal rate-limit formats are rejected', () => {
  const invalidValues = ['1e3', '0x10', '1.5', '-5', '+5', 'abc', '12abc', ' '];

  for (const value of invalidValues) {
    const result = runConfigProbe({ RATE_LIMIT_GLOBAL_MAX: value });
    const output = `${result.stdout}\n${result.stderr}`;

    if (value === ' ') {
      // Whitespace-only is treated as unset and uses the fallback default.
      assert.equal(result.status, 0, output);
      continue;
    }

    assert.notEqual(result.status, 0, `value must be rejected: ${JSON.stringify(value)}`);
    assert.match(output, /RATE_LIMIT_GLOBAL_MAX/);
    assert.match(output, /Invalid environment configuration/);
  }
});

test('env parsing: out-of-range rate-limit values are rejected', () => {
  const cases = [
    { name: 'RATE_LIMIT_GLOBAL_MAX', value: '0' },
    { name: 'RATE_LIMIT_GLOBAL_MAX', value: '1000001' },
    { name: 'RATE_LIMIT_TENANT_WINDOW_MS', value: '999' },
    { name: 'RATE_LIMIT_TENANT_WINDOW_MS', value: '86400001' },
  ];

  for (const item of cases) {
    const result = runConfigProbe({ [item.name]: item.value });
    const output = `${result.stdout}\n${result.stderr}`;

    assert.notEqual(result.status, 0, `${item.name}=${item.value} must be rejected`);
    assert.match(output, new RegExp(item.name));
    assert.match(output, /Invalid environment configuration/);
  }
});

test('env parsing: non-decimal PORT formats are rejected', () => {
  for (const value of ['1e3', '0x10', '1.5', '-1', 'abc', '65536', '0']) {
    const result = runConfigProbe({ PORT: value });
    const output = `${result.stdout}\n${result.stderr}`;

    assert.notEqual(result.status, 0, `PORT=${value} must be rejected`);
    assert.match(output, /PORT/);
    assert.match(output, /Invalid environment configuration/);
  }
});

test('env parsing: invalid NODE_ENV values are rejected', () => {
  for (const value of ['qa', 'staging1', 'PRODUCTION', 'prod', 'staging-dev']) {
    const result = runConfigProbe({ NODE_ENV: value });
    const output = `${result.stdout}\n${result.stderr}`;

    assert.notEqual(result.status, 0, `NODE_ENV=${JSON.stringify(value)} must be rejected`);
    assert.match(output, /NODE_ENV/);
    assert.match(output, /Invalid environment configuration/);
  }
});

test('env parsing: staging is a valid environment with safe flags', () => {
  const outcome = readOutcome(runConfigProbe({ NODE_ENV: 'staging' }));

  assert.equal(outcome.ok, true, outcome.output);
  assert.equal(outcome.config.env, 'staging');
  assert.equal(outcome.config.isStaging, true);
  assert.equal(outcome.config.isProduction, false);
  assert.equal(outcome.config.isDevelopment, false);
  assert.equal(outcome.config.isTest, false);
});

test('env parsing: an explicitly supplied NODE_ENV is respected and not overridden', () => {
  for (const value of ['test', 'staging', 'production']) {
    const outcome = readOutcome(runConfigProbe({ NODE_ENV: value }));

    assert.equal(outcome.ok, true, outcome.output);
    assert.equal(outcome.config.env, value);
  }
});
