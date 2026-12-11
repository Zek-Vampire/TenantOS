'use strict';

const { Router } = require('express');
const { requireTenant } = require('../middleware/tenant-resolution.middleware');

const router = Router();

router.use(requireTenant);

// Echoes the hostname-derived context only. It does not read a database and
// does not say the tenant exists or is active.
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
