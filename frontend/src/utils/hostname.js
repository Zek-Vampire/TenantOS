/**
 * Mirror of backend/src/utils/tenant-hostname.js.
 *
 * Rules (keep in sync with the backend):
 *  - Strip the port, lowercase the host.
 *  - A tenant slug is exactly ONE label below VITE_APP_BASE_DOMAIN
 *    (acme.tenantos.local). Nested hosts such as a.b.tenantos.local are not
 *    tenants, matching the backend parser.
 *  - Bare base domain, localhost and IP addresses give null.
 *  - Reserved labels (www, api, admin, app, mail) never map to a tenant.
 */

const RESERVED_SLUGS = new Set(['www', 'api', 'admin', 'app', 'mail']);

export const BASE_DOMAIN = (import.meta.env.VITE_APP_BASE_DOMAIN || 'tenantos.local')
  .toLowerCase()
  .replace(/^\./, '');

function isValidSlug(slug) {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug);
}

function normalizeHostname(hostname = '') {
  const lower = String(hostname).trim().toLowerCase();
  if (!lower) return '';
  if (lower.startsWith('[')) return lower.slice(1, lower.indexOf(']'));
  return lower.split(':')[0].replace(/\.$/, '');
}

function tenantFromHost(hostname, baseDomain = BASE_DOMAIN) {
  const host = normalizeHostname(hostname);
  if (
    !host ||
    host === 'localhost' ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    !host.endsWith(`.${baseDomain}`)
  ) {
    return null;
  }

  const subdomain = host.slice(0, -(baseDomain.length + 1));
  // One label only: the backend rejects "a.b.tenantos.local".
  if (!subdomain || subdomain.includes('.')) return null;
  if (!isValidSlug(subdomain) || RESERVED_SLUGS.has(subdomain)) return null;
  return subdomain;
}

/**
 * Dev helper: ?tenant=acme wins over hostname parsing, so the app also works
 * on preview hosts that have no wildcard DNS.
 */
export function resolveTenantSlug({ hostname, search = '' } = {}) {
  const fromQuery = new URLSearchParams(search).get('tenant');
  if (fromQuery && isValidSlug(fromQuery.toLowerCase())) return fromQuery.toLowerCase();
  return tenantFromHost(hostname);
}
