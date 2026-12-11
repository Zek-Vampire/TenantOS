/**
 * Mirror of backend/src/utils/tenant-hostname.js.
 *
 * Rules (keep in sync with the backend):
 *  - Strip the port and lowercase the hostname.
 *  - Strip a leading "www." label.
 *  - A tenant slug is the first label ONLY when the host has at least 3 labels
 *    (acme.tenantos.local) and the base domain matches VITE_APP_BASE_DOMAIN.
 *  - Bare base domain, "localhost", IPv4/IPv6 and raw platform hosts => null.
 *  - Reserved first labels (www, api, admin, app) never map to a tenant.
 *
 * If the backend rules differ, change this file only.
 */

const RESERVED_SLUGS = new Set(['www', 'api', 'admin', 'app', 'mail']);

export const BASE_DOMAIN = (import.meta.env.VITE_APP_BASE_DOMAIN || 'tenantos.local')
  .toLowerCase()
  .replace(/^\./, '');

function isValidSlug(slug) {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug);
}

export function normalizeHostname(hostname = '') {
  const lower = String(hostname).trim().toLowerCase();
  if (!lower) return '';
  // IPv6 literal, e.g. [::1]:3000
  if (lower.startsWith('[')) return lower.slice(1, lower.indexOf(']'));
  return lower.split(':')[0];
}

/**
 * @param {string} hostname - window.location.hostname (or the full host)
 * @param {string} [baseDomain]
 * @returns {string|null} tenant slug, or null when the host is not tenant-scoped
 */
export function getTenantSlug(hostname, baseDomain = BASE_DOMAIN) {
  const host = normalizeHostname(hostname);
  if (!host) return null;

  if (host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    return null;
  }
  if (host === baseDomain) return null;
  if (!host.endsWith(`.${baseDomain}`)) return null;

  const labels = host.slice(0, -(baseDomain.length + 1)).split('.').filter(Boolean);
  if (labels.length === 0) return null;

  let slug = labels[0];
  if (slug === 'www' && labels.length > 1) slug = labels[1];
  if (RESERVED_SLUGS.has(slug) || !isValidSlug(slug)) return null;
  return slug;
}

/**
 * Dev helper: ?tenant=acme overrides hostname parsing so the app works on
 * platform preview hosts (no wildcard DNS).
 */
export function resolveTenantSlug({ hostname, search = '' } = {}) {
  const fromQuery = new URLSearchParams(search).get('tenant');
  if (fromQuery && isValidSlug(fromQuery.toLowerCase())) return fromQuery.toLowerCase();
  return getTenantSlug(hostname);
}

export function buildTenantUrl(slug, path = '/', baseDomain = BASE_DOMAIN) {
  const protocol = window.location.protocol || 'http:';
  return `${protocol}//${slug}.${baseDomain}${path}`;
}
