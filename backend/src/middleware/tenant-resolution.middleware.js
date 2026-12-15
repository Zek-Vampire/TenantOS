'use strict';

const config = require('../config/env');
const { parseTenantHost, TenantHostnameError } = require('../utils/tenant-hostname');

// The tenant slug comes only from the raw HTTP Host header. Do not read
// req.hostname here: when Express trust proxy is enabled, req.hostname can be
// derived from X-Forwarded-Host. A forwarded header must never choose a tenant.
// The Host header only chooses which slug to *try*. It is never a database id,
// and a valid slug does not prove that a tenant exists.
const tenantResolution = (req, res, next) => {
  try {
    const hostHeader = req.headers ? req.headers.host : undefined;
    const result = parseTenantHost(hostHeader, {
      rootDomain: config.rootDomain,
      reservedSubdomains: config.reservedSubdomains,
    });

    // Root-domain requests stay system-level: there is no tenant context.
    req.tenantContext =
      result.type === 'tenant'
        ? Object.freeze({ slug: result.slug, hostname: result.hostname })
        : null;

    next();
  } catch (error) {
    next(error);
  }
};

// Guards tenant-only routes. Mount it after tenantResolution.
const requireTenant = (req, res, next) => {
  if (req.tenantContext && req.tenantContext.slug) {
    return next();
  }

  return next(
    new TenantHostnameError('TENANT_REQUIRED', 'This endpoint requires a tenant subdomain', 400)
  );
};

module.exports = { tenantResolution, requireTenant };
