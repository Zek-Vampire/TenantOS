'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  TenantHostnameError,
  isValidHostname,
  normalizeHostname,
  parseTenantHost,
} = require('../src/utils/tenant-hostname');

const LOCAL = Object.freeze({
  rootDomain: 'localhost',
  reservedSubdomains: ['www', 'api', 'admin', 'app'],
});

const PRODUCTION = Object.freeze({
  rootDomain: 'tenantos.com',
  reservedSubdomains: ['www', 'api', 'admin', 'app'],
});

const isError = (code, status) => (error) =>
  error instanceof TenantHostnameError && error.code === code && error.status === status;

test('normalizeHostname lowercases, strips ports and trailing dots', () => {
  assert.equal(normalizeHostname('Acme.LocalHost:5173'), 'acme.localhost');
  assert.equal(normalizeHostname('  acme.localhost.  '), 'acme.localhost');
  assert.equal(normalizeHostname('ACME.TENANTOS.COM:443'), 'acme.tenantos.com');
});

test('isValidHostname rejects IPs, ports and bad labels', () => {
  assert.equal(isValidHostname('acme.localhost'), true);
  assert.equal(isValidHostname('127.0.0.1'), false);
  assert.equal(isValidHostname('acme.localhost:5000'), false);
  assert.equal(isValidHostname('-acme.localhost'), false);
  assert.equal(isValidHostname('acme..localhost'), false);
  assert.equal(isValidHostname(''), false);
});

// 1. Valid tenant hostname.
test('extracts a tenant slug from a valid hostname', () => {
  const result = parseTenantHost('acme.localhost', LOCAL);

  assert.equal(result.type, 'tenant');
  assert.equal(result.slug, 'acme');
  assert.equal(result.hostname, 'acme.localhost');
});

// 2. Multiple different tenants.
test('extracts different slugs for different hostnames', () => {
  assert.equal(parseTenantHost('ghouls.localhost', LOCAL).slug, 'ghouls');
  assert.equal(parseTenantHost('zekyre.localhost', LOCAL).slug, 'zekyre');
  assert.equal(parseTenantHost('ghouls.tenantos.com', PRODUCTION).slug, 'ghouls');
});

// 3. Localhost development hostname.
test('supports localhost tenant hostnames', () => {
  const result = parseTenantHost('zekyre.localhost', LOCAL);

  assert.equal(result.type, 'tenant');
  assert.equal(result.slug, 'zekyre');
});

// 4. Hostname with a port.
test('handles hostnames with a port', () => {
  assert.equal(parseTenantHost('acme.localhost:5000', LOCAL).slug, 'acme');
  assert.equal(parseTenantHost('acme.tenantos.com:8080', PRODUCTION).slug, 'acme');
});

// 5. Root domain.
test('treats the root domain as system-level', () => {
  const result = parseTenantHost('localhost', LOCAL);

  assert.equal(result.type, 'root');
  assert.equal(result.slug, null);
  assert.equal(parseTenantHost('tenantos.com', PRODUCTION).type, 'root');
});

// 6. Reserved subdomain.
test('rejects reserved subdomains', () => {
  for (const name of ['www', 'api', 'admin', 'app']) {
    assert.throws(
      () => parseTenantHost(`${name}.localhost`, LOCAL),
      isError('RESERVED_SUBDOMAIN', 403),
      `${name} must be rejected`
    );
  }

  assert.throws(() => parseTenantHost('WWW.localhost', LOCAL), isError('RESERVED_SUBDOMAIN', 403));
});

// 7. Invalid tenant slug.
test('rejects invalid tenant slugs', () => {
  assert.throws(
    () => parseTenantHost('bad_tenant.localhost', LOCAL),
    isError('INVALID_HOSTNAME', 400)
  );
  assert.throws(() => parseTenantHost('-acme.localhost', LOCAL), isError('INVALID_HOSTNAME', 400));
  assert.throws(() => parseTenantHost('acme-.localhost', LOCAL), isError('INVALID_HOSTNAME', 400));
  assert.throws(
    () => parseTenantHost(`${'a'.repeat(64)}.localhost`, LOCAL),
    isError('INVALID_HOSTNAME', 400)
  );
});

// 8. Unsupported domain.
test('rejects hostnames outside the root domain', () => {
  assert.throws(
    () => parseTenantHost('acme.example.com', LOCAL),
    isError('UNSUPPORTED_DOMAIN', 400)
  );
  assert.throws(
    () => parseTenantHost('evil-localhost', LOCAL),
    isError('UNSUPPORTED_DOMAIN', 400)
  );
  // A domain that only ends with the same letters is not a subdomain.
  assert.throws(
    () => parseTenantHost('acmetenantos.com', PRODUCTION),
    isError('UNSUPPORTED_DOMAIN', 400)
  );
});

// 9. Missing hostname.
test('rejects a missing hostname', () => {
  assert.throws(() => parseTenantHost(undefined, LOCAL), isError('MISSING_HOSTNAME', 400));
  assert.throws(() => parseTenantHost('', LOCAL), isError('MISSING_HOSTNAME', 400));
  assert.throws(() => parseTenantHost('   ', LOCAL), isError('MISSING_HOSTNAME', 400));
});

// 10. Unknown or malformed host.
test('rejects malformed hostnames', () => {
  const malformed = [
    'http://acme.localhost',
    'acme.localhost/path',
    'acme..localhost',
    'user@acme.localhost',
    'acme localhost',
    '127.0.0.1',
    '[::1]',
    'acme.localhost:port',
    'a.b.localhost',
  ];

  for (const host of malformed) {
    assert.throws(
      () => parseTenantHost(host, LOCAL),
      isError('INVALID_HOSTNAME', 400),
      `${host} must be rejected`
    );
  }
});

test('requires a rootDomain option', () => {
  assert.throws(() => parseTenantHost('acme.localhost'), /rootDomain/);
});
