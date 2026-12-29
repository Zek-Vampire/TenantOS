const RESERVED_SUBDOMAINS = new Set([
  'www', 'app', 'admin', 'api', 'mail', 'ftp', 'blog', 'shop', 'dev', 'test', 'staging',
  'web', 'www2', 'm', 'mobile', 'status', 'help', 'support', 'docs', 'login', 'signup',
  'register', 'signin', 'signout', 'auth', 'account', 'settings', 'dashboard', 'portal'
]);

export const BASE_DOMAIN = window.location.hostname.includes('.')
  ? window.location.hostname.split('.').slice(-2).join('.')
  : window.location.hostname;

export function isLocalDevHostname(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost');
}

export function isReservedSubdomain(slug) {
  return RESERVED_SUBDOMAINS.has(slug.toLowerCase());
}

function extractSubdomain(hostname, baseDomain) {
  if (!baseDomain || !hostname.endsWith('.' + baseDomain)) return null;
  const prefix = hostname.slice(0, -(baseDomain.length + 1));
  return prefix || null;
}

export function resolveTenantHost({ hostname, search }) {
  const parsed = new URL(`https://${hostname}`);
  const resolvedHostname = parsed.hostname;
  const params = new URLSearchParams(search);

  if (!baseDomain) return { slug: null, devOverride: false, baseDomain: null, host: hostname };

  // Explicit ?tenant= slug in dev mode
  if (isLocalDevHostname(hostname)) {
    const tenantParam = params.get('tenant');
    if (tenantParam && !isReservedSubdomain(tenantParam)) {
      return { slug: tenantParam, devOverride: true, baseDomain, host: hostname };
    }
  }

  const subdomain = extractSubdomain(hostname, baseDomain);
  if (subdomain && !isReservedSubdomain(subdomain)) {
    return { slug: subdomain, devOverride: false, baseDomain, host: hostname };
  }

  return { slug: null, devOverride: false, baseDomain, host: hostname };
}

export function tenantHostFor(slug, { hostname }) {
  if (!slug) return null;
  const base = hostname && hostname.includes('.') ? hostname.split('.').slice(-2).join('.') : null;
  if (!base) return `${slug}.localhost`;
  return `${slug}.${base}`;
}