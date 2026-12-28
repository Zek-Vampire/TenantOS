'use strict';

// Pure hostname helpers. This module must not import config or any database code:
// hostname parsing produces a *candidate* slug only. Looking a tenant up in the
// master database is a later phase.

const MAX_HOSTNAME_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;

// One DNS label: letters, digits and inner hyphens. No leading or trailing hyphen.
const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;

// Marks a real instance, so an object with a borrowed prototype is not trusted
// by the error handler.
const TENANT_HOSTNAME_ERROR_BRAND = Symbol.for('tenantos.TenantHostnameError');

/**
 * A hostname problem that is safe to return to the client.
 * The centralized error handler reads `status` and `code`.
 */
class TenantHostnameError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'TenantHostnameError';
    this.code = code;
    this.status = status;
    this.expose = true;
    Object.defineProperty(this, TENANT_HOSTNAME_ERROR_BRAND, { value: true });
  }
}

const invalidHostname = (message) => new TenantHostnameError('INVALID_HOSTNAME', message, 400);

/**
 * True only for a syntactically valid DNS hostname: lowercase labels, no port,
 * no IP address, at most 253 characters.
 */
const isValidHostname = (host) => {
  if (typeof host !== 'string' || host.length === 0 || host.length > MAX_HOSTNAME_LENGTH) {
    return false;
  }

  if (IPV4_PATTERN.test(host)) {
    return false;
  }

  const labels = host.split('.');

  return labels.every((label) => label.length <= MAX_LABEL_LENGTH && LABEL_PATTERN.test(label));
};

/**
 * Normalizes a raw Host header value.
 * Accepts an optional port, removes a trailing root dot and lowercases the result.
 * Throws TenantHostnameError for anything else.
 */
const normalizeHostname = (rawHost) => {
  if (typeof rawHost !== 'string' || rawHost.trim() === '') {
    throw new TenantHostnameError('MISSING_HOSTNAME', 'The request has no hostname', 400);
  }

  let host = rawHost.trim().toLowerCase();

  if (host.startsWith('[')) {
    throw invalidHostname('IPv6 hosts cannot identify a tenant');
  }

  // Reject schemes, paths, credentials and whitespace instead of guessing.
  if (host.includes('://') || /[/\\?#@\s]/.test(host)) {
    throw invalidHostname('The request hostname is malformed');
  }

  // Strip an optional port (":5000"). A second colon means IPv6, which is unsupported.
  const colonIndex = host.indexOf(':');
  if (colonIndex !== -1) {
    const port = host.slice(colonIndex + 1);
    if (host.indexOf(':', colonIndex + 1) !== -1 || !/^\d{1,5}$/.test(port)) {
      throw invalidHostname('The request hostname is malformed');
    }
    if (Number(port) > 65535) {
      throw invalidHostname('The request hostname is malformed');
    }
    host = host.slice(0, colonIndex);
  }

  // A single trailing dot is valid in DNS (root label). Drop it.
  host = host.replace(/\.$/, '');

  if (IPV4_PATTERN.test(host)) {
    throw invalidHostname('IP addresses cannot identify a tenant');
  }

  if (!isValidHostname(host)) {
    throw invalidHostname('The request hostname is malformed');
  }

  return host;
};

/**
 * Resolves a raw hostname against the configured root domain.
 *
 * Returns one of:
 *   { type: 'root',   hostname, subdomain: null, slug: null }
 *   { type: 'tenant', hostname, subdomain, slug }
 *
 * Throws TenantHostnameError for missing, malformed, reserved or unsupported hosts.
 * A valid slug means "this hostname is well formed", never "this tenant exists".
 */
const parseTenantHost = (rawHost, options = {}) => {
  const rootDomain = String(options.rootDomain || '')
    .trim()
    .toLowerCase();

  if (!rootDomain) {
    throw new Error('parseTenantHost requires a rootDomain option');
  }

  const reservedSubdomains = new Set(
    (options.reservedSubdomains || [])
      .map((item) => String(item).trim().toLowerCase())
      .filter(Boolean)
  );

  const hostname = normalizeHostname(rawHost);

  if (hostname === rootDomain) {
    return { type: 'root', hostname, subdomain: null, slug: null };
  }

  const suffix = `.${rootDomain}`;

  if (!hostname.endsWith(suffix)) {
    throw new TenantHostnameError(
      'UNSUPPORTED_DOMAIN',
      'The request hostname does not belong to the configured root domain',
      400
    );
  }

  const subdomain = hostname.slice(0, -suffix.length);

  // Only one label of subdomain is supported for now: "a.b.tenantos.local" is not a tenant.
  if (subdomain.includes('.')) {
    throw invalidHostname('Nested subdomains cannot identify a tenant');
  }

  if (!LABEL_PATTERN.test(subdomain) || subdomain.length > MAX_LABEL_LENGTH) {
    throw invalidHostname('The request hostname does not contain a valid tenant identifier');
  }

  if (reservedSubdomains.has(subdomain)) {
    throw new TenantHostnameError(
      'RESERVED_SUBDOMAIN',
      'This subdomain is reserved and cannot be used as a tenant',
      403
    );
  }

  return { type: 'tenant', hostname, subdomain, slug: subdomain };
};

module.exports = {
  MAX_HOSTNAME_LENGTH,
  TenantHostnameError,
  TENANT_HOSTNAME_ERROR_BRAND,
  isValidHostname,
  normalizeHostname,
  parseTenantHost,
};
