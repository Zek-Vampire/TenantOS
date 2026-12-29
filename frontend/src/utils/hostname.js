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
 * Local development fallback (never active in a production build):
 *  - <slug>.localhost is a tenant host. Browsers resolve *.localhost to
 *    loopback, so no hosts file entry is needed.
 *  - ?tenant=<slug> works on localhost and other local dev hosts.
 *
 * A valid slug is only a candidate. The backend decides if the tenant exists.
 */

// Default reserved list in backend/src/config/env.js.
const RESERVED_SLUGS = new Set(['www', 'api', 'admin', 'app']);
const MAX_HOSTNAME_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const LOCALHOST_SUFFIX = '.localhost';

export const BASE_DOMAIN = (import.meta.env.VITE_APP_BASE_DOMAIN || 'tenantos.local')
  .trim()
  .toLowerCase()
  .replace(/^\./, '');

/** Explicit development-only preview helper (VITE_ENABLE_DEMO_TOOLS=true). */
export const DEV_TENANT_OVERRIDE =
  String(import.meta.env.VITE_ENABLE_DEMO_TOOLS ?? 'false').toLowerCase() === 'true';

/**
 * Local development host support. Vite sets import.meta.env.DEV to true in
 * `vite dev` and in tests. A production build has DEV=false, so the
 * *.localhost and ?tenant= fallbacks are off unless demo tools are explicitly
 * enabled for a local mock/preview build.
 */
export const DEV_HOST_FALLBACK_ENABLED =
  Boolean(import.meta.env.DEV) ||
  DEV_TENANT_OVERRIDE ||
  String(import.meta.env.VITE_ENABLE_LOCALHOST_TENANTS ?? 'false').toLowerCase() === 'true';

export function isValidSlug(slug) {
  return typeof slug === 'string' && slug.length >= 1 && slug.length <= 63 && SLUG_PATTERN.test(slug);
}

export function isReservedSlug(slug) {
  return RESERVED_SLUGS.has(String(slug || '').toLowerCase());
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

/** True for localhost and any *.localhost name (already normalized). */
export function isLocalDevHostname(rawHost) {
  const normalized = normalizeHostname(rawHost);
  if (normalized.type !== 'host') return false;
  return normalized.hostname === 'localhost' || normalized.hostname.endsWith(LOCALHOST_SUFFIX);
}

function classifyLocalhost(hostname) {
  if (!hostname.endsWith(LOCALHOST_SUFFIX)) return null;
  const subdomain = hostname.slice(0, -LOCALHOST_SUFFIX.length);

  if (subdomain.includes('.')) {
    return invalid('INVALID_HOSTNAME', 'Nested subdomains cannot identify a tenant');
  }
  if (!isValidSlug(subdomain)) {
    return invalid('INVALID_HOSTNAME', 'The request hostname does not contain a valid tenant identifier');
  }
  if (RESERVED_SLUGS.has(subdomain)) {
    return invalid('RESERVED_SUBDOMAIN', 'This subdomain is reserved and cannot be used as a tenant');
  }

  return { type: 'tenant', slug: subdomain, hostname, devLocalhost: true };
}

/**
 * Classifies a hostname for routing.
 * @returns {{type:'tenant',slug:string,hostname:string,devLocalhost?:boolean}
 *   | {type:'root',hostname:string}
 *   | {type:'unsupported',hostname:string}
 *   | {type:'invalid',code:string,message:string}}
 */
export function classifyHost(rawHost, baseDomain = BASE_DOMAIN, options = {}) {
  const allowLocalhost = options.allowLocalhost ?? DEV_HOST_FALLBACK_ENABLED;
  const normalized = normalizeHostname(rawHost);
  if (normalized.type === 'invalid') return normalized;

  const { hostname } = normalized;

  // Local development: <slug>.localhost never needs a hosts file entry.
  if (allowLocalhost) {
    const localTenant = classifyLocalhost(hostname);
    if (localTenant) return localTenant;
  }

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
 * The hostname always wins. ?tenant= works only in development and only when
 * the hostname is not a tenant subdomain. By default it is limited to local
 * hosts (localhost), so a preview or foreign host cannot switch tenant with a
 * query string. Passing allowDevOverride: true/false overrides that check for
 * tests and explicit demo builds. It is only a routing hint; the backend
 * still resolves the tenant from the Host header.
 */
export function resolveTenantHost({
  hostname,
  search = '',
  allowDevOverride,
  allowLocalhost,
} = {}) {
  const host = classifyHost(hostname, BASE_DOMAIN, { allowLocalhost });

  if (host.type === 'tenant') {
    return { slug: host.slug, host, source: 'hostname', devOverride: false };
  }

  const explicit = allowDevOverride !== undefined;
  const devEnabled = explicit ? allowDevOverride : DEV_HOST_FALLBACK_ENABLED;
  const hostAllowsOverride =
    explicit || DEV_TENANT_OVERRIDE || isLocalDevHostname(host.hostname);
  const canUseOverride =
    devEnabled &&
    hostAllowsOverride &&
    (host.type === 'root' || host.type === 'unsupported');

  if (canUseOverride) {
    const fromQuery = String(new URLSearchParams(search).get('tenant') || '')
      .trim()
      .toLowerCase();
    if (fromQuery && isValidSlug(fromQuery) && !isReservedSlug(fromQuery)) {
      return { slug: fromQuery, host, source: 'dev-override', devOverride: true };
    }
  }

  return { slug: null, host, source: null, devOverride: false };
}

/** Candidate slug for components and tests. Null means "no tenant candidate". */
export function resolveTenantSlug(options = {}) {
  return resolveTenantHost(options).slug;
}

/* ---------- URL helpers (single source for tenant links) ---------- */

function currentLocation() {
  if (typeof window !== 'undefined' && window.location) return window.location;
  return { protocol: 'http:', hostname: 'localhost', port: '' };
}

/**
 * True when links should use the *.localhost dev scheme instead of the
 * production base domain.
 */
export function usesDevLocalhost(hostname, { allowLocalhost = DEV_HOST_FALLBACK_ENABLED } = {}) {
  return Boolean(allowLocalhost) && isLocalDevHostname(hostname);
}

/** Visible hostname for a tenant. Uses *.localhost only in local dev. */
export function tenantHostFor(
  slug,
  { hostname = currentLocation().hostname, allowLocalhost = DEV_HOST_FALLBACK_ENABLED } = {}
) {
  if (!slug) return null;
  return usesDevLocalhost(hostname, { allowLocalhost })
    ? `${slug}.localhost`
    : `${slug}.${BASE_DOMAIN}`;
}

/** Hostname for the bare workspace launcher (all workspaces). */
export function launcherHostFor({
  hostname = currentLocation().hostname,
  allowLocalhost = DEV_HOST_FALLBACK_ENABLED,
} = {}) {
  return usesDevLocalhost(hostname, { allowLocalhost }) ? 'localhost' : BASE_DOMAIN;
}

function originFor(hostname, locationLike, options) {
  const protocol = locationLike?.protocol || 'http:';
  const port = locationLike?.port ? `:${locationLike.port}` : '';
  return `${protocol}//${hostname}${port}`;
}

/** Absolute URL for a tenant workspace, e.g. http://acme.localhost:3000. */
export function buildTenantUrl(slug, locationLike = currentLocation(), options = {}) {
  const host = tenantHostFor(slug, {
    hostname: locationLike?.hostname,
    ...options,
  });
  return originFor(host, locationLike, options);
}

/** Absolute URL for the workspace launcher, e.g. http://localhost:3000. */
export function buildLauncherUrl(locationLike = currentLocation(), options = {}) {
  const host = launcherHostFor({
    hostname: locationLike?.hostname,
    ...options,
  });
  return originFor(host, locationLike, options);
}
