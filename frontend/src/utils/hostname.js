/**
 * Browser copy of backend/src/utils/tenant-hostname.js (origin/Godson).
 *
 * Keep these rules in sync with the backend parser:
 *  - Normalize: trim, lowercase, strip one optional port, drop one trailing dot.
 *  - Reject schemes, paths, credentials, whitespace, IPv6 and IP addresses.
 *  - The root domain itself gives no tenant.
 *  - Hosts outside the root domain are unsupported (no tenant).
 *  - A tenant slug is exactly ONE label below VITE_APP_BASE_DOMAIN.
 *  - Nested hosts such as a.b.tenantos.local are invalid.
 *  - Slugs match 1-63 chars: a-z, 0-9 and inner hyphens.
 *  - Reserved labels (www, api, admin, app) never map to a tenant.
 *
 * A valid slug is only a candidate. The backend decides if the tenant exists.
 */

// Default reserved list in backend/src/config/env.js.
const RESERVED_SLUGS = new Set(['www', 'api', 'admin', 'app']);
const MAX_HOSTNAME_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;

export const BASE_DOMAIN = (import.meta.env.VITE_APP_BASE_DOMAIN || 'tenantos.local')
  .trim()
  .toLowerCase()
  .replace(/^\./, '');

/** Development-only preview helper. Never use it for the real tenant demo. */
export const DEV_TENANT_OVERRIDE =
  String(import.meta.env.VITE_ENABLE_DEMO_TOOLS ?? 'false').toLowerCase() === 'true';

export function isValidSlug(slug) {
  return typeof slug === 'string' && slug.length >= 1 && slug.length <= 63 && SLUG_PATTERN.test(slug);
}

function invalid(code, message) {
  return { type: 'invalid', code, message };
}

/** Returns a normalized hostname, or an invalid result. Mirrors backend parser. */
function normalizeHostname(rawHost) {
  if (typeof rawHost !== 'string' || rawHost.trim() === '') {
    return invalid('MISSING_HOSTNAME', 'The request has no hostname');
  }

  let host = rawHost.trim().toLowerCase();

  if (host.startsWith('[')) {
    return invalid('INVALID_HOSTNAME', 'IPv6 hosts cannot identify a tenant');
  }

  if (host.includes('://') || /[/\\?#@\s]/.test(host)) {
    return invalid('INVALID_HOSTNAME', 'The request hostname is malformed');
  }

  const colonIndex = host.indexOf(':');
  if (colonIndex !== -1) {
    const port = host.slice(colonIndex + 1);
    if (host.indexOf(':', colonIndex + 1) !== -1 || !/^\d{1,5}$/.test(port) || Number(port) > 65535) {
      return invalid('INVALID_HOSTNAME', 'The request hostname is malformed');
    }
    host = host.slice(0, colonIndex);
  }

  host = host.replace(/\.$/, '');

  if (IPV4_PATTERN.test(host)) {
    return invalid('INVALID_HOSTNAME', 'IP addresses cannot identify a tenant');
  }

  if (
    host.length === 0 ||
    host.length > MAX_HOSTNAME_LENGTH ||
    host.split('.').some((label) => label.length > MAX_LABEL_LENGTH || !SLUG_PATTERN.test(label))
  ) {
    return invalid('INVALID_HOSTNAME', 'The request hostname is malformed');
  }

  return { type: 'host', hostname: host };
}

/**
 * Classifies a hostname for routing.
 * @returns {{type:'tenant',slug:string,hostname:string}
 *   | {type:'root',hostname:string}
 *   | {type:'unsupported',hostname:string}
 *   | {type:'invalid',code:string,message:string}}
 */
export function classifyHost(rawHost, baseDomain = BASE_DOMAIN) {
  const normalized = normalizeHostname(rawHost);
  if (normalized.type === 'invalid') return normalized;

  const { hostname } = normalized;
  const root = String(baseDomain).trim().toLowerCase();

  if (hostname === root) return { type: 'root', hostname };

  if (!hostname.endsWith(`.${root}`)) return { type: 'unsupported', hostname };

  const subdomain = hostname.slice(0, -(root.length + 1));

  if (subdomain.includes('.')) {
    return invalid('INVALID_HOSTNAME', 'Nested subdomains cannot identify a tenant');
  }
  if (!isValidSlug(subdomain)) {
    return invalid('INVALID_HOSTNAME', 'The request hostname does not contain a valid tenant identifier');
  }
  if (RESERVED_SLUGS.has(subdomain)) {
    return invalid('RESERVED_SUBDOMAIN', 'This subdomain is reserved and cannot be used as a tenant');
  }

  return { type: 'tenant', slug: subdomain, hostname };
}

/**
 * Resolves the URL hostname and an optional development-only ?tenant= value.
 *
 * The hostname always wins. ?tenant= works only when VITE_ENABLE_DEMO_TOOLS is
 * true and only when the hostname is not a tenant subdomain. It is a preview
 * convenience; the backend still resolves the tenant from the Host header.
 */
export function resolveTenantHost({ hostname, search = '', allowDevOverride = DEV_TENANT_OVERRIDE } = {}) {
  const host = classifyHost(hostname);

  if (host.type === 'tenant') {
    return { slug: host.slug, host, source: 'hostname', devOverride: false };
  }

  const canUseOverride =
    allowDevOverride && (host.type === 'root' || host.type === 'unsupported');

  if (canUseOverride) {
    const fromQuery = String(new URLSearchParams(search).get('tenant') || '')
      .trim()
      .toLowerCase();
    if (fromQuery && isValidSlug(fromQuery)) {
      return { slug: fromQuery, host, source: 'dev-override', devOverride: true };
    }
  }

  return { slug: null, host, source: null, devOverride: false };
}

/** Candidate slug for components and tests. Null means "no tenant candidate". */
export function resolveTenantSlug(options = {}) {
  return resolveTenantHost(options).slug;
}
