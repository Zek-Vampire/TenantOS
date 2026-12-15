'use strict';

const { Router } = require('express');
const { requireTenant } = require('../middleware/tenant-resolution.middleware');
const { rateLimiters } = require('../middleware/rate-limit.middleware');
const { appRuntime } = require('../runtime/app-runtime');

const router = Router();

// Mounted once for every route in this router. Do not add it again per route.
router.use(rateLimiters.tenant);
router.use(requireTenant);

// GET /api/v1/tenant
//
// The slug comes only from req.tenantContext, which the hostname middleware
// built from the Host header. Headers, query strings and bodies never choose
// the tenant. The master database decides whether the tenant exists and is
// active.
router.get('/', async (req, res) => {
  // Throws ServiceError 503 TENANT_CONTAINER_UNAVAILABLE when the runtime has
  // no container yet (database not connected or still initializing).
  const container = appRuntime.getTenantContainer();

  const tenant = await container.tenantService.getActiveTenant(req.tenantContext.slug);

  // Explicit allowlist. The service record may also carry private fields such
  // as _internal.database, so it is never serialized directly.
  res.status(200).json({
    success: true,
    data: {
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      status: tenant.status,
    },
  });
});

// Kept for existing callers. It echoes the hostname-derived context only and
// does not read the database.
router.get('/context', (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      tenant: {
        slug: req.tenantContext.slug,
        hostname: req.tenantContext.hostname,
      },
    },
  });
});

module.exports = router;
