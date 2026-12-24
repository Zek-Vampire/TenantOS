'use strict';

// Syntax and canonicalization belong to the database model.
function allowedFrontendOrigin(value, normalize, isDevelopment = false, slug) {
  if (typeof value !== 'string' || typeof normalize !== 'function') return null;
  const origin = normalize(value);
  // Even an incorrectly configured normalizer must not approve a URL with a
  // path, userinfo, wildcard, query, fragment or noncanonical serialization.
  if (!isSerializedOrigin(origin)) return null;
  if (origin.startsWith('https://')) return origin;
  if (isDevelopment === true && origin.startsWith('http://') &&
      ['localhost', '127.0.0.1', ...(slug ? [slug + '.localhost'] : [])].includes(new URL(origin).hostname)) return origin;
  return null;
}

function isSerializedOrigin(value) {
  if (typeof value !== 'string' || !value || /[*,]/.test(value)) return false;
  const url = URL.parse(value);
  return !!url && ['https:', 'http:'].includes(url.protocol) && url.origin === value;
}

module.exports = { allowedFrontendOrigin, isSerializedOrigin };
