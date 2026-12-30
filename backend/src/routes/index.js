'use strict';

const { Router } = require('express');
const { appRuntime } = require('../runtime/app-runtime');
const { tenantResolution } = require('../middleware/tenant-resolution.middleware');
const tenantRoutes = require('./tenant.routes');
const authRoutes = require('./auth.routes');
const billingRoutes = require('./billing.routes');

const router = Router();

// Lightweight liveness check. It must not touch the database and must work on
// any host (root domain, IP, load-balancer probe), so it stays before tenant
// resolution.
// The body is public and unauthenticated, so it says nothing about the runtime
// environment. Deployment details belong in logs, not in a response.
router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'TenantOS API is running',
  });
});

// Readiness check. It reports dependency state only: no database query, no
// connection string, no error details. It stays on any host, like /health.
router.get('/health/ready', (req, res) => {
  const readiness = appRuntime.getReadiness();

  res.status(readiness.ready ? 200 : 503).json({
    success: readiness.ready,
    data: {
      ready: readiness.ready,
      dependencies: {
        masterDatabase: readiness.database,
        tenantContainer: readiness.tenantContainer,
      },
    },
  });
});

// Everything below this line is tenant-aware and needs a hostname on the
// configured root domain. The root domain itself resolves to a null context.
router.use(tenantResolution);

router.use('/tenant', tenantRoutes);
router.use('/auth', authRoutes);
router.use('/billing', billingRoutes);

module.exports = router;
