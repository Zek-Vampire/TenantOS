'use strict';

// Syntax and canonicalization belong to the database model.
function allowedFrontendOrigin(value, normalize, isDevelopment = false, slug) {
  if (typeof value !== 'string' || typeof normalize !== 'function') return null;
  const origin = normalize(value);
  if (!origin) return null;
  if (origin.startsWith('https://')) return origin;
  if (isDevelopment === true && origin.startsWith('http://') &&
      ['localhost', '127.0.0.1', ...(slug ? [slug + '.localhost'] : [])].includes(new URL(origin).hostname)) return origin;
  return null;
}

module.exports = { allowedFrontendOrigin };
