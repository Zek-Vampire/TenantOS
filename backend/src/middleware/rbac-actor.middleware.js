'use strict';

// backend/src/middleware/rbac-actor.middleware.js
//
// RBAC actor authorization middleware for specific management operations.
//
// Each middleware:
// 1. Requires a verified req.actor (from actor.middleware.js).
// 2. Obtains the permission service from the tenant container.
// 3. Evaluates the specific resource/action permission.
// 4. Fails closed: 401 if unauthenticated, 403 if unauthorized,
//    500 if the authorization service is unavailable.
//
// Client-supplied roles or permissions are never trusted. All authorization
// decisions are made server-side using the actor's current membership
// and role state.
//
// Mount these after actorContext() on RBAC routes.

const { appRuntime } = require('../runtime/app-runtime');
const { requireActor } = require('./actor.middleware');
const { requirePermission } = require('../modules/rbac/actor-service');

const getPermissionService = () => {
  try {
    const container = appRuntime.getTenantContainer();
    return container && container.permissionService;
  } catch {
    return undefined;
  }
};

const requireRolesRead = () => {
  return [
    requireActor(),
    function requireRolesReadMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'roles', 'read')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireRolesCreate = () => {
  return [
    requireActor(),
    function requireRolesCreateMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'roles', 'create')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireRolesUpdate = () => {
  return [
    requireActor(),
    function requireRolesUpdateMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'roles', 'update')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireRolesDelete = () => {
  return [
    requireActor(),
    function requireRolesDeleteMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'roles', 'delete')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireRolesAssign = () => {
  return [
    requireActor(),
    function requireRolesAssignMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'roles', 'assign')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireUsersRead = () => {
  return [
    requireActor(),
    function requireUsersReadMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'users', 'read')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireUsersUpdate = () => {
  return [
    requireActor(),
    function requireUsersUpdateMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'users', 'update')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireUsersInvite = () => {
  return [
    requireActor(),
    function requireUsersInviteMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'users', 'invite')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireUsersRemove = () => {
  return [
    requireActor(),
    function requireUsersRemoveMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'users', 'remove')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireBillingRead = () => {
  return [
    requireActor(),
    function requireBillingReadMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'billing', 'read')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireBrandingRead = () => {
  return [
    requireActor(),
    function requireBrandingReadMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'branding', 'read')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireBrandingUpdate = () => {
  return [
    requireActor(),
    function requireBrandingUpdateMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'branding', 'update')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireTenantSettingsRead = () => {
  return [
    requireActor(),
    function requireTenantSettingsReadMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'tenant_settings', 'read')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

const requireTenantSettingsUpdate = () => {
  return [
    requireActor(),
    function requireTenantSettingsUpdateMiddleware(req, res, next) {
      const permissionService = getPermissionService();
      if (!permissionService || typeof permissionService.evaluate !== 'function') {
        return next(
          new (require('../utils/service-error').ServiceError)({
            code: 'AUTHORIZATION_SERVICE_ERROR',
            message: 'Permission service is not available',
            statusCode: 500,
            publicMessage: 'Authorization service is unavailable',
          })
        );
      }
      requirePermission(req.actor, permissionService, 'tenant_settings', 'update')
        .then(() => next())
        .catch((error) => next(error));
    },
  ];
};

module.exports = {
  requireRolesRead,
  requireRolesCreate,
  requireRolesUpdate,
  requireRolesDelete,
  requireRolesAssign,
  requireUsersRead,
  requireUsersUpdate,
  requireUsersInvite,
  requireUsersRemove,
  requireBillingRead,
  requireBrandingRead,
  requireBrandingUpdate,
  requireTenantSettingsRead,
  requireTenantSettingsUpdate,
};
