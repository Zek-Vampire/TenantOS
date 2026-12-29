'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { loadRuntimeConfig } = require('../src/config/runtime');

const production = {
  NODE_ENV: 'production',
  PORT: '443',
  CLIENT_URL: 'https://client.example',
};

test('development defaults are frozen and exclude unrelated environment fields', () => {
  const config = loadRuntimeConfig({ PRIVATE_VALUE: 'excluded' });
  assert.ok(Object.isFrozen(config));
  assert.deepEqual(config, {
    env: 'development',
    isDevelopment: true,
    isTest: false,
    isProduction: false,
    port: 5000,
    clientUrl: 'http://tenantos.local:5173',
  });
});

test('each load independently resolves mode, port and client origin', () => {
  const config = loadRuntimeConfig({ ...production, CLIENT_URL: 'https://client.example:443/' });
  assert.deepEqual(config, {
    env: 'production',
    isProduction: true,
    isTest: false,
    isDevelopment: false,
    port: 443,
    clientUrl: production.CLIENT_URL,
  });
  const next = loadRuntimeConfig({ NODE_ENV: 'test', PORT: '65535' });
  assert.equal(next.isTest, true);
  assert.equal(next.port, 65535);
  assert.equal(next.isProduction, false);
});

test('production requires explicit port and secure client origin', () => {
  for (const key of ['PORT', 'CLIENT_URL']) {
    const env = { ...production };
    delete env[key];
    assert.throws(() => loadRuntimeConfig(env), new RegExp(key + ' is required'));
  }
  assert.throws(() => loadRuntimeConfig({
    ...production, CLIENT_URL: 'http://client.example',
  }), /CLIENT_URL/);
});

test('invalid modes and ports never fall back to development defaults', () => {
  for (const NODE_ENV of ['', ' production', 'prod', null]) {
    assert.throws(() => loadRuntimeConfig({ NODE_ENV }), /NODE_ENV/);
  }
  for (const PORT of ['', ' ', '0', '65536', '1.2', '1e3', '0xff', '12x', '-1', null]) {
    assert.throws(() => loadRuntimeConfig({ PORT }), /PORT/);
  }
});

test('malformed and credential-bearing client origins are rejected', () => {
  for (const CLIENT_URL of [
    '', 'example.com', 'ftp://client.example', 'http:///example', 'https://host:0',
    'https://user@host', 'https://host/path', 'https://host?q', 'https://host#x',
    'https://host\n', 'https://host:99999', null,
  ]) {
    assert.throws(() => loadRuntimeConfig({ CLIENT_URL }), /CLIENT_URL/);
  }
});

function run(script, env) {
  return spawnSync(process.execPath, [join(__dirname, '../src', script)], {
    env: { ...env, TENANTOS_SKIP_DOTENV: '1' }, encoding: 'utf8', timeout: 5000,
  });
}

test('configuration CLI reads process.env silently and never echoes rejected values', () => {
  const marker = 'private-test-marker';
  const valid = run('config/runtime.js', { ...production, PRIVATE_VALUE: marker });
  assert.equal(valid.status, 0);
  assert.equal(valid.stdout + valid.stderr, '');
  for (const key of Object.keys(production)) {
    const result = run('config/runtime.js', { ...production, [key]: marker });
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(key));
    assert.ok(!(result.stdout + result.stderr).includes(marker));
  }
});

test('production startup rejects implicit development mode and incomplete configuration', () => {
  assert.match(run('start.js', { CLIENT_URL: production.CLIENT_URL }).stderr, /NODE_ENV/);
  // The assembled dotenv module validates auth before runtime checks the port.
  const key = () => require('node:crypto').randomBytes(32).toString('base64url');
  const settings = { NODE_ENV: 'production', CLIENT_URL: production.CLIENT_URL,
    AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key() };
  assert.match(run('start.js', settings).stderr, /PORT is required/);
  const missingAuth = run('start.js', production);
  assert.equal(missingAuth.status, 1);
  assert.match(missingAuth.stderr, /authentication configuration/i);
});

test('production startup checks Mongo configuration before loading database bindings', () => {
  const key = () => require('node:crypto').randomBytes(32).toString('base64url');
  const env = { ...production, AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key() };
  assert.match(run('start.js', env).stderr, /MONGO_URI/);
  assert.match(run('start.js', { ...env, MONGO_URI: 'mongodb://registry.example' }).stderr, /MONGO_DB_NAME/);
});
