'use strict';

const { Router } = require('express');
const config = require('../config/env');

const router = Router();

// Lightweight liveness check. It must not touch the database.
router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'TenantOS API is running',
    environment: config.env,
  });
});

module.exports = router;
