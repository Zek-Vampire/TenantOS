'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  TenantHostnameError,
  isValidHostname,
  normalizeHostname,
  parseTenantHost,
} = require('../src/utils/tenant-hostname');

const ROOT = Object.freeze({
  rootDomain: 'tenantos.local',
  reservedSubdomains: ['www', 'api', 'admin', 'app'],
});

// A second root proves the parser is driven by configuration, not hardcoded.
const PRODUCTION = Object.freeze({
  rootDomain: 'tenantos.com',
  reservedSubdomains: ['www', 'api', 'admin', 'app'],
});

const isError = (code, status) => (error) =>
  error instanceof TenantHostnameError && error.code === code && error.status === status;

test('normalizeHostname lowercases, strips ports and trailing dots', () => {
  assert.equal(normalizeHostname('Acme.Tenantos.Local:5173'), 'acme.tenantos.local');
  assert.equal(normalizeHostname('  acme.tenantos.local.  '), 'acme.tenantos.local');
  assert.equal(normalizeHostname('ACME.TENANTOS.COM:443'), 'acme.tenantos.com');
});

test('isValidHostname rejects IPs, ports and bad labels', () => {
  assert.equal(isValidHostname('acme.tenantos.local'), true);
  assert.equal(isValidHostname('tenantos.local'), true);
  assert.equal(isValidHostname('127.0.0.1'), false);
  assert.equal(isValidHostname('acme.tenantos.local:5000'), false);
  assert.equal(isValidHostname('-acme.tenantos.local'), false);
  assert.equal(isValidHostname('acme..tenantos.local'), false);
  assert.equal(isValidHostname(''), false);
});

// 1. Valid tenant hostname.
test('extracts a tenant slug from a valid hostname', () => {
  const result = parseTenantHost('acme.tenantos.local', ROOT);

  assert.equal(result.type, 'tenant');
  assert.equal(result.slug, 'acme');
  assert.equal(result.subdomain, 'acme');
  assert.equal(result.hostname, 'acme.tenantos.local');
});

// 2. Multiple different tenants.
test('extracts different slugs for different hostnames', () => {
  assert.equal(parseTenantHost('acme.tenantos.local', ROOT).slug, 'acme');
  assert.equal(parseTenantHost('ghouls.tenantos.local', ROOT).slug, 'ghouls');
  assert.equal(parseTenantHost('ghouls.tenantos.com', PRODUCTION).slug, 'ghouls');
});

test('supports one-level tenant subdomains', () => {
  for (const slug of ['acme', 'ghouls', 'acme-corp', 'a', '0']) {
    const result = parseTenantHost(`${slug}.tenantos.local`, ROOT);

    assert.equal(result.type, 'tenant');
    assert.equal(result.slug, slug);
  }
});

// 3. Root domain.
test('treats the root domain as system-level', () => {
  const result = parseTenantHost('tenantos.local', ROOT);

  assert.equal(result.type, 'root');
  assert.equal(result.slug, null);
  assert.equal(result.subdomain, null);
  assert.equal(result.hostname, 'tenantos.local');
  assert.equal(parseTenantHost('tenantos.com', PRODUCTION).type, 'root');
});

// 4. Hostname with a port.
test('handles hostnames with a port', () => {
  assert.equal(parseTenantHost('acme.tenantos.local:5000', ROOT).slug, 'acme');
  assert.equal(parseTenantHost('ghouls.tenantos.local:5173', ROOT).slug, 'ghouls');
  assert.equal(parseTenantHost('tenantos.local:3000', ROOT).type, 'root');
  assert.equal(parseTenantHost('acme.tenantos.com:8080', PRODUCTION).slug, 'acme');
});

// 5. Reserved subdomain.
test('rejects reserved subdomains', () => {
  for (const name of ['www', 'api', 'admin', 'app']) {
    assert.throws(
      () => parseTenantHost(`${name}.tenantos.local`, ROOT),
      isError('RESERVED_SUBDOMAIN', 403),
      `${name} must be rejected`
    );
  }

  assert.throws(() => parseTenantHost('WWW.tenantos.local', ROOT), isError('RESERVED_SUBDOMAIN', 403));
});

// 6. Invalid tenant slug.
test('rejects invalid tenant slugs', () => {
  assert.throws(
    () => parseTenantHost('bad_tenant.tenantos.local', ROOT),
    isError('INVALID_HOSTNAME', 400)
  );
  assert.throws(
    () => parseTenantHost('-acme.tenantos.local', ROOT),
    isError('INVALID_HOSTNAME', 400)
  );
  assert.throws(
    () => parseTenantHost('acme-.tenantos.local', ROOT),
    isError('INVALID_HOSTNAME', 400)
  );
  assert.throws(
    () => parseTenantHost(`${'a'.repeat(64)}.tenantos.local`, ROOT),
    isError('INVALID_HOSTNAME', 400)
  );
});

// 7. Nested subdomain.
test('rejects nested subdomains', () => {
  assert.throws(
    () => parseTenantHost('a.b.tenantos.local', ROOT),
    isError('INVALID_HOSTNAME', 400)
  );
  assert.throws(
    () => parseTenantHost('www.acme.tenantos.local', ROOT),
    isError('INVALID_HOSTNAME', 400)
  );
});

// 8. Unsupported domain.
test('rejects hostnames outside the root domain', () => {
  assert.throws(
    () => parseTenantHost('acme.example.com', ROOT),
    isError('UNSUPPORTED_DOMAIN', 400)
  );
  assert.throws(
    () => parseTenantHost('evil-tenantos.local', ROOT),
    isError('UNSUPPORTED_DOMAIN', 400)
  );
  // A host that only contains the root domain is not a subdomain of it.
  assert.throws(
    () => parseTenantHost('acme.tenantos.local.evil.com', ROOT),
    isError('UNSUPPORTED_DOMAIN', 400)
  );
  assert.throws(
    () => parseTenantHost('acmetenantos.local', ROOT),
    isError('UNSUPPORTED_DOMAIN', 400)
  );
  // The previous development root is no longer accepted.
  assert.throws(() => parseTenantHost('acme.localhost', ROOT), isError('UNSUPPORTED_DOMAIN', 400));
  assert.throws(
    () => parseTenantHost('acmetenantos.com', PRODUCTION),
    isError('UNSUPPORTED_DOMAIN', 400)
  );
});

// 9. Missing hostname.
test('rejects a missing hostname', () => {
  assert.throws(() => parseTenantHost(undefined, ROOT), isError('MISSING_HOSTNAME', 400));
  assert.throws(() => parseTenantHost('', ROOT), isError('MISSING_HOSTNAME', 400));
  assert.throws(() => parseTenantHost('   ', ROOT), isError('MISSING_HOSTNAME', 400));
});

// 10. Unknown or malformed host.
test('rejects malformed hostnames', () => {
  const malformed = [
    'http://acme.tenantos.local',
    'acme.tenantos.local/path',
    'acme..tenantos.local',
    'user@acme.tenantos.local',
    'acme tenantos.local',
    '127.0.0.1',
    '[::1]',
    'acme.tenantos.local:port',
  ];

  for (const host of malformed) {
    assert.throws(
      () => parseTenantHost(host, ROOT),
      isError('INVALID_HOSTNAME', 400),
      `${host} must be rejected`
    );
  }
});

test('requires a rootDomain option', () => {
  assert.throws(() => parseTenantHost('acme.tenantos.local'), /rootDomain/);
});
