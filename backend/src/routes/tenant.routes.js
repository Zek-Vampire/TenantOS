'use strict';

const { Router } = require('express');
const {
  requireTenant,
  registryTenantResolution,
} = require('../middleware/tenant-resolution.middleware');
const { rateLimiters } = require('../middleware/rate-limit.middleware');
const { appRuntime } = require('../runtime/app-runtime');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/authorization.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { validateBody } = require('../validators/validation');
const { tenantAwareCors, validateTenantOrigin } = require('../middleware/tenant-cors.middleware');
const { createTenantIntegration } = require('../tenant-integration');
const { OWNER, ADMIN } = require('../modules/auth/roles');
const { ServiceError } = require('../utils/service-error');

const router = Router();

// Mounted once for every route in this router. Do not add it again per route.
router.use(rateLimiters.tenant);
router.use(requireTenant);

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const frontendOriginBodySchema = {
  frontendOrigin: {},
};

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
router.get('/', registryTenantResolution, tenantAwareCors, (req, res) => {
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

// Ensures the authenticated principal belongs to the same tenant resolved from
// the hostname. Never reads tenant id or role from the request body.
const matchAuthenticatedTenant = (req, res, next) => {
  const auth = req && req.auth;
  const tenant = req && req.tenant;

  if (
    auth === null ||
    typeof auth !== 'object' ||
    Array.isArray(auth) ||
    !hasOwn(auth, 'tenantId') ||
    typeof auth.tenantId !== 'string' ||
    auth.tenantId.trim().length === 0
  ) {
    return next(
      new ServiceError({
        code: 'UNAUTHORIZED',
        message: 'Missing or invalid authenticated principal tenant',
        statusCode: 401,
        publicMessage: 'Authentication required',
      })
    );
  }

  if (
    !tenant ||
    typeof tenant.id !== 'string' ||
    tenant.id.trim().length === 0 ||
    auth.tenantId !== tenant.id
  ) {
    return next(
      new ServiceError({
        code: 'FORBIDDEN',
        message: 'Authenticated tenant does not match the request tenant',
        statusCode: 403,
        publicMessage: 'Forbidden',
      })
    );
  }

  next();
};

// PATCH /api/v1/tenant/frontend-origin
//
// Updates the verified tenant's frontend origin. The tenant id comes only from
// req.tenant (resolved from the Host header and verified by the registry). The
// request body may carry frontendOrigin only; tenant ids and roles are never
// accepted from the body. Middleware order:
//   registryTenantResolution -> authenticate -> matchAuthenticatedTenant ->
//   requireRole(Owner, Admin) -> handler
router.patch(
  '/frontend-origin',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  validateTenantOrigin,
  requireRole(OWNER, ADMIN),
  requirePermission({ resource: 'tenant_settings', action: 'update' }),
  validateBody(frontendOriginBodySchema),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const integration = createTenantIntegration({
      tenantService: container.tenantService,
    });

    const { frontendOrigin } = req.validated.body;
    const updated = await integration.updateFrontendOrigin({
      tenantId: req.tenant.id,
      frontendOrigin,
    });

    res.status(200).json({
      success: true,
      data: { tenant: updated },
    });
  }
);

// OPTIONS preflight for frontend-origin - tenant-aware CORS handles this
// before authentication, so preflight requests don't require credentials.
router.options(
  '/frontend-origin',
  registryTenantResolution,
  tenantAwareCors
);

module.exports = router;
