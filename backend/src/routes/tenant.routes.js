'use strict';

const { Router } = require('express');
const {
  requireTenant,
  registryTenantResolution,
} = require('../middleware/tenant-resolution.middleware');
const { rateLimiters } = require('../middleware/rate-limit.middleware');

const router = Router();

// Mounted once for every route in this router. Do not add it again per route.
router.use(rateLimiters.tenant);
router.use(requireTenant);

// GET /api/v1/tenant/context
//
// Candidate hostname context only. It reads req.tenantContext built from the
// raw Host header and never reads the database. It does not prove that the
// tenant is registered.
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

// GET /api/v1/tenant
//
// The slug comes only from req.tenantContext, which the hostname middleware
// built from the Host header. Headers, query strings and bodies never choose
// the tenant. registryTenantResolution queries the master registry and attaches
// the verified identity to req.tenant. The handler returns exactly the three
// public fields from that verified identity.
router.get('/', registryTenantResolution, (req, res) => {
  const tenant = req.tenant;

  res.status(200).json({
    success: true,
    data: {
      slug: tenant.slug,
      name: tenant.name,
      status: tenant.status,
    },
  });
});

module.exports = router;
