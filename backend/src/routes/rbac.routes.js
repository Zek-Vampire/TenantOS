'use strict';

// backend/src/routes/rbac.routes.js
//
// RBAC HTTP routes for role, permission, and membership management.
//
// Every route:
// 1. Requires authentication (authenticate).
// 2. Resolves tenant context (registryTenantResolution).
// 3. Creates a verified actor context (actorContext).
// 4. Validates request parameters and body.
// 5. Applies authorization middleware (requireRoles*/requireUsers*).
// 6. Calls the correct service.
// 7. Returns consistent response envelopes.
//
// Route middleware order:
//   registryTenantResolution -> tenantAwareCors -> authenticate ->
//   actorContext -> requireRolesX|requireUsersX -> validateBody -> handler
//
// Status codes:
//   400 invalid input
//   401 unauthenticated
//   403 insufficient permissions or tenant suspended
//   404 missing resource
//   409 revision/conflict errors
//   500 unexpected internal failures

'use strict';

const { Router } = require('express');
const {
  registryTenantResolution,
  requireTenant,
} = require('../middleware/tenant-resolution.middleware');
const { authenticate } = require('../middleware/auth.middleware');
const { actorContext, requireActor } = require('../middleware/actor.middleware');
const {
  requireRolesRead,
  requireRolesCreate,
  requireRolesUpdate,
  requireRolesDelete,
  requireRolesAssign,
  requireUsersRead,
  requireUsersUpdate,
  requireUsersInvite,
  requireUsersRemove,
} = require('../middleware/rbac-actor.middleware');
const { validateBody, validateParams } = require('../validators/validation');
const { tenantAwareCors } = require('../middleware/tenant-cors.middleware');
const { appRuntime } = require('../runtime/app-runtime');
const { ServiceError } = require('../utils/service-error');
const { validId } = require('../modules/auth/errors');

const router = Router();

// ---- Validation schemas ----

const roleIdParamSchema = {
  roleId: { type: 'string', required: true, minLength: 24, maxLength: 24 },
};

const userIdParamSchema = {
  userId: { type: 'string', required: true, minLength: 24, maxLength: 24 },
};

const permissionIdParamSchema = {
  permissionId: { type: 'string', required: true, minLength: 24, maxLength: 24 },
};

const createRoleBodySchema = {
  key: { type: 'string', required: true, minLength: 1, maxLength: 64 },
  name: { type: 'string', required: true, minLength: 1, maxLength: 128 },
  description: { type: 'string', required: false, maxLength: 512 },
};

const updateRoleBodySchema = {
  expectedRevision: { type: 'string', required: true },
  name: { type: 'string', required: true, minLength: 1, maxLength: 128 },
  description: { type: 'string', required: false, maxLength: 512 },
};

const assignPermissionsBodySchema = {
  expectedRevision: { type: 'string', required: true },
  permissionIds: {
    type: 'string',
    required: true,
  },
};

const changeRoleBodySchema = {
  roleKey: { type: 'string', required: true, minLength: 1, maxLength: 64 },
  expectedRole: { type: 'string', required: false, minLength: 1, maxLength: 64 },
};

const inviteBodySchema = {
  email: { type: 'string', required: true, minLength: 1, maxLength: 254, pattern: /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u },
  roleKey: { type: 'string', required: true, minLength: 1, maxLength: 64 },
};

const membershipStatusBodySchema = {
  status: { type: 'string', required: true, minLength: 1, maxLength: 64 },
};

// ---- Helper: get role service from container ----

const getRoleService = () => {
  try {
    const container = appRuntime.getTenantContainer();
    return container && container.roleService;
  } catch {
    return undefined;
  }
};

const serviceUnavailableError = () =>
  new ServiceError({
    code: 'AUTHORIZATION_SERVICE_ERROR',
    message: 'RBAC service is not available',
    statusCode: 500,
    publicMessage: 'Authorization service is unavailable',
  });

const invitationsNotSupportedError = () =>
  new ServiceError({
    code: 'INVITATIONS_NOT_SUPPORTED',
    statusCode: 501,
    message: 'User invitations are not supported yet',
    publicMessage: 'User invitations are not supported yet',
  });

// ---- GET /api/v1/rbac/roles - List roles ----

router.get(
  '/roles',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireRolesRead(),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.list !== 'function') {
      throw serviceUnavailableError();
    }

    const roles = await roleService.list({ tenantId: req.actor.tenantId });

    res.status(200).json({
      success: true,
      data: { roles },
    });
  }
);

// ---- GET /api/v1/rbac/roles/:roleId - Get role by ID ----

router.get(
  '/roles/:roleId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireRolesRead(),
  validateParams(roleIdParamSchema),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.findById !== 'function') {
      throw serviceUnavailableError();
    }

    const role = await roleService.findById({
      tenantId: req.actor.tenantId,
      roleId: req.params.roleId,
    });

    res.status(200).json({
      success: true,
      data: { role },
    });
  }
);

// ---- POST /api/v1/rbac/roles - Create custom role ----

router.post(
  '/roles',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireRolesCreate(),
  validateBody(createRoleBodySchema),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.create !== 'function') {
      throw serviceUnavailableError();
    }

    const { key, name, description } = req.validated.body;

    const created = await roleService.create({
      tenantId: req.actor.tenantId,
      key,
      name,
      description,
    });

    res.status(201).json({
      success: true,
      data: { role: created },
    });
  }
);

// ---- PATCH /api/v1/rbac/roles/:roleId - Update custom role ----

router.patch(
  '/roles/:roleId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireRolesUpdate(),
  validateParams(roleIdParamSchema),
  validateBody(updateRoleBodySchema),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.update !== 'function') {
      throw serviceUnavailableError();
    }

    const { name, description } = req.validated.body;

    const updated = await roleService.update({
      tenantId: req.actor.tenantId,
      roleId: req.params.roleId,
      expectedRevision: req.validated.body.expectedRevision,
      name,
      description,
    });

    res.status(200).json({
      success: true,
      data: { role: updated },
    });
  }
);

// ---- DELETE /api/v1/rbac/roles/:roleId - Delete custom role ----

router.delete(
  '/roles/:roleId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireRolesDelete(),
  validateParams(roleIdParamSchema),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.delete !== 'function') {
      throw serviceUnavailableError();
    }

    const deleted = await roleService.delete({
      tenantId: req.actor.tenantId,
      roleId: req.params.roleId,
      expectedRevision: req.query.expectedRevision
        ? Number(req.query.expectedRevision)
        : undefined,
    });

    res.status(200).json({
      success: true,
      data: { role: deleted },
    });
  }
);

// ---- GET /api/v1/rbac/permissions - List available permissions ----

router.get(
  '/permissions',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireRolesRead(),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.list !== 'function') {
      throw serviceUnavailableError();
    }

    const roles = await roleService.list({ tenantId: req.actor.tenantId });

    // Return the permission catalogue from the policy
    const { catalogue } = require('../modules/rbac/policy');

    res.status(200).json({
      success: true,
      data: {
        permissions: catalogue.map((p) => ({ key: p.key, resource: p.resource, action: p.action })),
        roles,
      },
    });
  }
);

// ---- GET /api/v1/rbac/roles/:roleId/permissions - Get role permissions ----

router.get(
  '/roles/:roleId/permissions',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireRolesRead(),
  validateParams(roleIdParamSchema),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.findById !== 'function') {
      throw serviceUnavailableError();
    }

    const role = await roleService.findById({
      tenantId: req.actor.tenantId,
      roleId: req.params.roleId,
    });

    res.status(200).json({
      success: true,
      data: { role, permissions: role.permissions || [] },
    });
  }
);

// ---- POST /api/v1/rbac/roles/:roleId/permissions - Assign permissions ----

router.post(
  '/roles/:roleId/permissions',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireRolesAssign(),
  validateParams(roleIdParamSchema),
  validateBody(assignPermissionsBodySchema),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.assignPermissions !== 'function') {
      throw serviceUnavailableError();
    }

    const { permissionIds } = req.validated.body;
    const ids = Array.isArray(permissionIds) ? permissionIds : [permissionIds];

    const updated = await roleService.assignPermissions({
      tenantId: req.actor.tenantId,
      roleId: req.params.roleId,
      permissionIds: ids,
      expectedRevision: req.validated.body.expectedRevision,
    });

    res.status(200).json({
      success: true,
      data: { role: updated },
    });
  }
);

// ---- DELETE /api/v1/rbac/roles/:roleId/permissions/:permissionId - Remove permission ----

router.delete(
  '/roles/:roleId/permissions/:permissionId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireRolesUpdate(),
  validateParams(roleIdParamSchema),
  validateParams(permissionIdParamSchema),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.removePermission !== 'function') {
      throw serviceUnavailableError();
    }

    const updated = await roleService.removePermission({
      tenantId: req.actor.tenantId,
      roleId: req.params.roleId,
      permissionId: req.params.permissionId,
      expectedRevision: req.query.expectedRevision
        ? Number(req.query.expectedRevision)
        : undefined,
    });

    res.status(200).json({
      success: true,
      data: { role: updated },
    });
  }
);

// ---- GET /api/v1/rbac/memberships - List tenant members ----

router.get(
  '/memberships',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireUsersRead(),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const scoped = container && container.rbacRepositoryProvider;
    if (!scoped) {
      throw serviceUnavailableError();
    }

    const call = await scoped({ tenantId: req.actor.tenantId });
    const members = await call('membershipRepository', 'findMembersByTenant', {});

    const search = String(req.query?.search || '')
      .trim()
      .toLowerCase();
    let items = members.map(member => ({
      id: member.userId,
      userId: member.userId,
      role: member.role,
      status: member.status,
    }));

    if (search) {
      items = items.filter(item =>
        `${item.userId} ${item.role} ${item.status}`.toLowerCase().includes(search)
      );
    }
    if (req.query?.status) {
      items = items.filter(item => item.status === req.query.status);
    }

    res.status(200).json({
      success: true,
      data: { items, total: items.length },
    });
  }
);

// ---- GET /api/v1/rbac/memberships/:userId - Get member details ----

router.get(
  '/memberships/:userId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireUsersRead(),
  validateParams(userIdParamSchema),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.findById !== 'function') {
      throw serviceUnavailableError();
    }

    // Use assignRole's internal lookup pattern to get member info
    // We need to find the membership by userId. The role service doesn't
    // expose a direct membership lookup, but we can use the scoped provider.
    const container = appRuntime.getTenantContainer();
    const scoped = container && container.rbacRepositoryProvider;
    if (!scoped) {
      throw serviceUnavailableError();
    }

    const call = await scoped({ tenantId: req.actor.tenantId });
    const membership = await call('membershipRepository', 'findByUserAndTenant', {
      userId: req.params.userId,
    });

    if (!membership) {
      throw new ServiceError({
        code: 'MEMBERSHIP_NOT_FOUND',
        message: 'Membership not found',
        statusCode: 404,
        publicMessage: 'Member not found',
      });
    }

    res.status(200).json({
      success: true,
      data: { membership },
    });
  }
);

// ---- PATCH /api/v1/rbac/memberships/:userId/role - Change member role ----

router.patch(
  '/memberships/:userId/role',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireUsersUpdate(),
  validateParams(userIdParamSchema),
  validateBody(changeRoleBodySchema),
  async (req, res) => {
    const roleService = getRoleService();
    if (!roleService || typeof roleService.assignRole !== 'function') {
      throw serviceUnavailableError();
    }

    const { roleKey } = req.validated.body;

    const updated = await roleService.assignRole({
      tenantId: req.actor.tenantId,
      userId: req.params.userId,
      roleKey,
      expectedRole: req.validated.body.expectedRole,
    });

    res.status(200).json({
      success: true,
      data: { membership: updated },
    });
  }
);

// ---- OPTIONS preflight for RBAC routes ----

router.options(
  '/roles',
  registryTenantResolution,
  tenantAwareCors
);

router.options(
  '/roles/:roleId',
  registryTenantResolution,
  tenantAwareCors
);

router.options(
  '/permissions',
  registryTenantResolution,
  tenantAwareCors
);

router.options(
  '/memberships',
  registryTenantResolution,
  tenantAwareCors
);

router.options(
  '/memberships/:userId',
  registryTenantResolution,
  tenantAwareCors
);

// ---- POST /api/v1/rbac/users/invitations - Invite a new member ----

router.post(
  '/users/invitations',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireUsersInvite(),
  validateBody(inviteBodySchema),
  async () => {
    // Invitations are not implemented yet. Never create an active membership
    // in place of a real invitation workflow.
    throw invitationsNotSupportedError();
  }
);

// ---- PATCH /api/v1/rbac/memberships/:userId - Change membership status ----

router.patch(
  '/memberships/:userId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireUsersUpdate(),
  validateParams(userIdParamSchema),
  validateBody(membershipStatusBodySchema),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const scoped = container && container.rbacRepositoryProvider;
    if (!scoped) {
      throw serviceUnavailableError();
    }

    const call = await scoped({ tenantId: req.actor.tenantId });
    const updated = await call('membershipRepository', 'updateStatus', {
      userId: req.params.userId,
      status: req.validated.body.status,
    });

    res.status(200).json({
      success: true,
      data: { membership: updated },
    });
  }
);

// ---- DELETE /api/v1/rbac/memberships/:userId - Remove a member ----

router.delete(
  '/memberships/:userId',
  registryTenantResolution,
  tenantAwareCors,
  authenticate,
  actorContext(),
  ...requireUsersRemove(),
  validateParams(userIdParamSchema),
  async (req, res) => {
    const container = appRuntime.getTenantContainer();
    const scoped = container && container.rbacRepositoryProvider;
    if (!scoped) {
      throw serviceUnavailableError();
    }

    const call = await scoped({ tenantId: req.actor.tenantId });
    await call('membershipRepository', 'remove', {
      userId: req.params.userId,
    });

    res.status(200).json({
      success: true,
      data: { ok: true },
    });
  }
);

module.exports = router;
