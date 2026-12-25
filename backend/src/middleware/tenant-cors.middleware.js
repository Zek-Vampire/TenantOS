'use strict';

const { parseOrigin } = require('../utils/origin-policy');
const { ServiceError } = require('../utils/service-error');

/**
 * Tenant-aware CORS middleware.
 *
 * Sets Access-Control-Allow-Origin for a verified tenant's registered
 * frontendOrigin, never using the global CLIENT_URL as a fallback. Mounted
 * after registryTenantResolution so req.tenant is available.
 *
 * - No verified tenant or no registered frontend origin: leaves CORS headers
 *   untouched (global CORS may have handled CLIENT_URL).
 * - Exact normalized origin equality: scheme + host + port must match.
 * - When a tenant has a registered frontendOrigin, tenant-specific CORS always
 *   takes precedence over global CORS for that tenant's routes. Conflicting
 *   global headers are removed.
 * - OPTIONS preflight responds immediately with allowed methods and headers.
 * - Never uses wildcard origins with credentials.
 */
function tenantAwareCors(req, res, next) {
  const origin = req.headers.origin;
  const tenant = req.tenant;

  // No verified tenant or no registered frontend origin: leave CORS headers
  // untouched (global CORS may have handled CLIENT_URL).
  if (!tenant || !tenant.frontendOrigin) {
    return next();
  }

  const parsedRequestOrigin = origin ? parseOrigin(origin) : null;
  const parsedTenantOrigin = parseOrigin(tenant.frontendOrigin);

  // If the tenant has a registered frontendOrigin but the request doesn't
  // provide a valid origin that matches it exactly, remove any CORS headers
  // that global CORS may have set. Tenant-scoped routes never fall back to
  // CLIENT_URL.
  if (!parsedRequestOrigin || !parsedTenantOrigin || parsedRequestOrigin.origin !== parsedTenantOrigin.origin) {
    res.removeHeader('access-control-allow-origin');
    res.removeHeader('access-control-allow-credentials');
    res.removeHeader('access-control-allow-methods');
    res.removeHeader('access-control-allow-headers');
    res.vary('Origin');
    return next();
  }

  // Match found — always set tenant-specific CORS headers, overriding any
  // global CORS headers that may have been set for CLIENT_URL.
  res.set('access-control-allow-origin', parsedRequestOrigin.origin);
  res.set('access-control-allow-credentials', 'true');
  res.vary('Origin');

  // OPTIONS preflight: respond immediately with allowed methods and headers.
  if (req.method === 'OPTIONS') {
    res.set('access-control-allow-methods', 'GET, PATCH, POST, OPTIONS');
    res.set('access-control-allow-headers', 'content-type, authorization');
    return res.status(204).end();
  }

  next();
}

/**
 * Tenant-specific Origin validation for cookie-authenticated state-changing
 * requests. Uses the verified tenant's registered frontendOrigin, never the
 * global CLIENT_URL. Mounted after registryTenantResolution so req.tenant is
 * available.
 *
 * - Fail closed if no verified tenant context.
 * - Fail closed if the tenant has no registered frontend origin.
 * - Missing Origin header must not be treated as a trusted non-browser request.
 * - Exact normalized origin equality: scheme + host + port must match.
 */
function validateTenantOrigin(req, res, next) {
  const origin = req.headers.origin;
  const tenant = req.tenant;

  // Fail closed if no verified tenant context.
  if (!tenant || typeof tenant !== 'object' || Array.isArray(tenant)) {
    return next(
      new ServiceError({
        code: 'FORBIDDEN',
        message: 'Verified tenant context is required',
        statusCode: 403,
        publicMessage: 'Forbidden',
      })
    );
  }

  const frontendOrigin = tenant.frontendOrigin;

  // Fail closed if the tenant has no registered frontend origin.
  if (!frontendOrigin || typeof frontendOrigin !== 'string') {
    return next(
      new ServiceError({
        code: 'FORBIDDEN',
        message: 'Tenant frontend origin is not configured',
        statusCode: 403,
        publicMessage: 'Forbidden',
      })
    );
  }

  // Missing Origin header must not be treated as a trusted non-browser request.
  if (!origin || typeof origin !== 'string') {
    return next(
      new ServiceError({
        code: 'FORBIDDEN',
        message: 'Origin header required',
        statusCode: 403,
        publicMessage: 'Forbidden',
      })
    );
  }

  const parsedRequestOrigin = parseOrigin(origin);
  if (!parsedRequestOrigin) {
    return next(
      new ServiceError({
        code: 'FORBIDDEN',
        message: 'Origin not allowed',
        statusCode: 403,
        publicMessage: 'Forbidden',
      })
    );
  }

  const parsedTenantOrigin = parseOrigin(frontendOrigin);
  if (!parsedTenantOrigin) {
    return next(
      new ServiceError({
        code: 'FORBIDDEN',
        message: 'Tenant frontend origin is invalid',
        statusCode: 403,
        publicMessage: 'Forbidden',
      })
    );
  }

  // Exact normalized origin equality: scheme + host + port must match exactly.
  if (parsedRequestOrigin.origin !== parsedTenantOrigin.origin) {
    return next(
      new ServiceError({
        code: 'FORBIDDEN',
        message: 'Origin not allowed',
        statusCode: 403,
        publicMessage: 'Forbidden',
      })
    );
  }

  next();
}

module.exports = {
  tenantAwareCors,
  validateTenantOrigin,
};
