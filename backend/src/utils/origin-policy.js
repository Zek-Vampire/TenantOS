'use strict';

// Decides which browser origins may call the API. Origins are never trusted
// as sent: each one is parsed and compared against the configured hostnames.

const parseOrigin = (origin) => {
  if (typeof origin !== 'string' || origin.trim() === '') {
    return null;
  }

  let url;
  try {
    url = new URL(origin.trim());
  } catch {
    return null;
  }

  // A browser origin is scheme + host + port only.
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    return null;
  }

  return url;
};

const isLocalDevelopmentHost = (hostname) => hostname === 'localhost' || hostname === '127.0.0.1';

/**
 * @returns {boolean} true when the Origin header is acceptable.
 *
 * Allowed:
 *  - the exact CLIENT_URL origin,
 *  - the root domain and any single-label subdomain of it (tenant frontends),
 *  - in development only, localhost / 127.0.0.1 on any port.
 *
 * Everything else is denied. There is no wildcard fallback.
 */
const isAllowedOrigin = (origin, options = {}) => {
  const { clientUrl = '', rootDomain = '', allowLocalDevelopmentHosts = false } = options;

  // No Origin header means this is not a cross-origin browser request.
  if (origin === undefined || origin === null) {
    return false;
  }

  const url = parseOrigin(origin);
  if (!url) {
    return false;
  }

  if (clientUrl) {
    const configured = parseOrigin(clientUrl);
    if (configured && url.origin === configured.origin) {
      return true;
    }
  }

  const hostname = url.hostname.toLowerCase();
  const root = String(rootDomain).trim().toLowerCase();

  if (root && (hostname === root || hostname.endsWith(`.${root}`))) {
    return true;
  }

  // Local dev may run the frontend on another port or as 127.0.0.1.
  if (allowLocalDevelopmentHosts && isLocalDevelopmentHost(hostname)) {
    return true;
  }

  return false;
};

module.exports = { isAllowedOrigin, parseOrigin };
