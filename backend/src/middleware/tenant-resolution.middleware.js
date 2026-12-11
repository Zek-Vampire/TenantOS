'use strict';

const config = require('../config/env');
const { parseTenantHost, TenantHostnameError } = require('../utils/tenant-hostname');

// Note: req.hostname comes from the Host header. It only chooses which tenant
// slug to *try*. It is never a database id, and a valid slug does not prove that
// a tenant exists. The master database lookup comes in a later phase.
const tenantResolution = (req, res, next) => {
  try {
    const result = parseTenantHost(req.hostname, {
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
