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
const { validateBody, validateParams, validateQuery } = require('../validators/validation');
const { tenantAwareCors, validateTenantOrigin } = require('../middleware/tenant-cors.middleware');
const { createTenantIntegration } = require('../tenant-integration');
const { OWNER, ADMIN } = require('../modules/auth/roles');
const { ServiceError } = require('../utils/service-error');
const { catalogue } = require('../modules/rbac/policy');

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

// ========================================================================
// RBAC management API
// All routes are tenant-scoped: tenant identity comes only from the verified
// req.tenant (resolved from the Host header and registry). Client-supplied
// tenant IDs, roles, or permissions are never trusted.
// ========================================================================

const roleIdParamSchema = {
  roleId: { required: true, pattern: /^[a-z][a-z0-9_-]{0,63}$/ },
};

const userIdParamSchema = {
  userId: { required: true },
};

const createRoleBodySchema = {
  key: { required: true, pattern: /^[a-z][a-z0-9_-]{0,63}$/ },
  name: { required: true },
  description: {},
};

const updateRoleBodySchema = {
  name: { required: true },
  description: {},
  expectedRevision: { required: true },
};

const deleteRoleBodySchema = {
  expectedRevision: { required: true },
};

const assignPermissionsBodySchema = {
  expectedRevision: { required: true },
};

const updateMembershipBodySchema = {
  role: { required: true, pattern: /^[a-z][a-z0-9_-]{0,63}$/ },
  expectedRole: { required: true, pattern: /^[a-z][a-z0-9_-]{0,63}$/ },
  expectedRevision: { required: true },
};

function requireRoleService(container) {
  if (!container || typeof container !== 'object' || Array.isArray(container)) {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Tenant container is not available',
      statusCode: 503,
      publicMessage: 'Authorization service is not ready',
    });
  }
  const roleService = container.roleService;
  if (!roleService || typeof roleService.list !== 'function') {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Role service is not available',
      statusCode: 503,
      publicMessage: 'Authorization service is not ready',
    });
  }
  return roleService;
}

// GET /api/v1/tenant/roles
router.get(
  '/roles',
  registryTenantResolution,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'roles', action: 'read' }),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const roleService = requireRoleService(container);
    const roles = await roleService.list({ tenantId: req.tenant.id });

    res.status(200).json({
      success: true,
      data: { roles: roles.data },
    });
  }
);

// GET /api/v1/tenant/roles/:roleId
router.get(
  '/roles/:roleId',
  registryTenantResolution,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'roles', action: 'read' }),
  validateParams(roleIdParamSchema),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const roleService = requireRoleService(container);
    const role = await roleService.findById({
      tenantId: req.tenant.id,
      roleId: req.validated.params.roleId,
    });

    res.status(200).json({
      success: true,
      data: { role: role.data },
    });
  }
);

// POST /api/v1/tenant/roles
router.post(
  '/roles',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'roles', action: 'create' }),
  rateLimiters.sensitiveWrite,
  validateBody(createRoleBodySchema),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const roleService = requireRoleService(container);
    const { key, name, description } = req.validated.body;
    const created = await roleService.create({
      tenantId: req.tenant.id,
      key,
      name,
      ...(description !== undefined ? { description } : {}),
    });

    res.status(201).json({
      success: true,
      data: { role: created.data },
    });
  }
);

// PATCH /api/v1/tenant/roles/:roleId
router.patch(
  '/roles/:roleId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'roles', action: 'update' }),
  rateLimiters.sensitiveWrite,
  validateParams(roleIdParamSchema),
  validateBody(updateRoleBodySchema),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const roleService = requireRoleService(container);
    const { name, description } = req.validated.body;
    const expectedRevision = Number(req.body.expectedRevision);
    const updated = await roleService.update({
      tenantId: req.tenant.id,
      roleId: req.validated.params.roleId,
      name,
      ...(description !== undefined ? { description } : {}),
      expectedRevision,
    });

    res.status(200).json({
      success: true,
      data: { role: updated.data },
    });
  }
);

// DELETE /api/v1/tenant/roles/:roleId
router.delete(
  '/roles/:roleId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'roles', action: 'delete' }),
  rateLimiters.sensitiveWrite,
  validateParams(roleIdParamSchema),
  validateQuery(deleteRoleBodySchema),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const roleService = requireRoleService(container);
    const deleted = await roleService.delete({
      tenantId: req.tenant.id,
      roleId: req.validated.params.roleId,
      expectedRevision: Number(req.validated.query.expectedRevision),
    });

    res.status(200).json({
      success: true,
      data: { role: deleted.data },
    });
  }
);

// GET /api/v1/tenant/permissions
router.get(
  '/permissions',
  registryTenantResolution,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'roles', action: 'read' }),
  async (req, res) => {
    const permissions = catalogue.map(p => ({ key: p.key, resource: p.resource, action: p.action }));

    res.status(200).json({
      success: true,
      data: { permissions },
    });
  }
);

// GET /api/v1/tenant/roles/:roleId/permissions
router.get(
  '/roles/:roleId/permissions',
  registryTenantResolution,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'roles', action: 'read' }),
  validateParams(roleIdParamSchema),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const roleService = requireRoleService(container);
    const result = await roleService.findRolePermissions({
      tenantId: req.tenant.id,
      roleId: req.validated.params.roleId,
    });

    res.status(200).json({
      success: true,
      data: result.data,
    });
  }
);

// POST /api/v1/tenant/roles/:roleId/permissions
router.post(
  '/roles/:roleId/permissions',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'roles', action: 'assign' }),
  rateLimiters.sensitiveWrite,
  validateParams(roleIdParamSchema),
  validateBody(assignPermissionsBodySchema, { rejectUnknownFields: false }),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const roleService = requireRoleService(container);
    const { expectedRevision } = req.validated.body;
    const { permissionIds } = req.body;
    if (!Array.isArray(permissionIds) || !permissionIds.length ||
        !permissionIds.every(id => typeof id === 'string' && id.trim().length > 0)) {
      throw new ServiceError({
        code: 'VALIDATION_ERROR',
        message: 'permissionIds must be a non-empty array of non-empty strings',
        statusCode: 400,
        publicMessage: 'permissionIds must be a non-empty array of non-empty strings',
      });
    }
    if (new Set(permissionIds).size !== permissionIds.length) {
      throw new ServiceError({
        code: 'VALIDATION_ERROR',
        message: 'permissionIds contains duplicate entries',
        statusCode: 400,
        publicMessage: 'permissionIds contains duplicate entries',
      });
    }

    const updated = await roleService.assignPermissions({
      tenantId: req.tenant.id,
      roleId: req.validated.params.roleId,
      permissionIds,
      expectedRevision: Number(expectedRevision),
      actingUserId: req.auth.userId,
    });

    res.status(200).json({
      success: true,
      data: { role: updated.data },
    });
  }
);

// GET /api/v1/tenant/memberships
router.get(
  '/memberships',
  registryTenantResolution,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'users', action: 'read' }),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const roleService = requireRoleService(container);
    const result = await roleService.listMemberships({ tenantId: req.tenant.id });

    res.status(200).json({
      success: true,
      data: result.data,
    });
  }
);

// PATCH /api/v1/tenant/memberships/:userId
router.patch(
  '/memberships/:userId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  matchAuthenticatedTenant,
  requirePermission({ resource: 'users', action: 'update' }),
  rateLimiters.sensitiveWrite,
  validateParams(userIdParamSchema),
  validateBody(updateMembershipBodySchema),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const roleService = requireRoleService(container);
    const { role, expectedRole, expectedRevision } = req.validated.body;
    const updated = await roleService.assignRole({
      tenantId: req.tenant.id,
      userId: req.validated.params.userId,
      roleKey: role,
      expectedRole,
      expectedRevision: Number(expectedRevision),
      actingUserId: req.auth.userId,
    });

    res.status(200).json({
      success: true,
      data: { membership: updated.data },
    });
  }
);

module.exports = router;
