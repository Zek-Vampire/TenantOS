'use strict';

const { Router } = require('express');
const config = require('../config/env');
const { tenantResolution } = require('../middleware/tenant-resolution.middleware');
const tenantRoutes = require('./tenant.routes');

const router = Router();

// Lightweight liveness check. It must not touch the database and must work on
// any host (root domain, IP, load-balancer probe), so it stays before tenant
// resolution.
router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'TenantOS API is running',
    environment: config.env,
  });
});

// Everything below this line is tenant-aware and needs a hostname on the
// configured root domain. The root domain itself resolves to a null context.
router.use(tenantResolution);

router.use('/tenant', tenantRoutes);

module.exports = router;
