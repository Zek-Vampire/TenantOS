'use strict';

// Permission authorization middleware.
//
// It reads only the server-created req.auth object and the verified req.tenant
// context. It never authenticates the request and does not access services or
// the database directly. The permission evaluator is obtained from the tenant
// container exposed by appRuntime.getTenantContainer().
//
// Mount this middleware after authentication and tenant resolution. Missing or
// invalid req.auth fails closed with 401. Missing verified tenant context fails
// closed with 403. A cross-tenant principal (req.auth.tenantId !== req.tenant.id)
// fails closed with 403. A normal permission denial returns 403. Operational
// failures from the permission service or runtime return 500.
//
// Role matching is exact and case-sensitive. There is no implicit admin or
// owner hierarchy and no wildcard permission support. Client-supplied roles or
// permissions from body, query, parameters, or headers are never trusted.

const { appRuntime } = require('../runtime/app-runtime');
const { ServiceError } = require('../utils/service-error');

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;

const authenticationRequiredError = () =>
  new ServiceError({
    code: 'AUTHENTICATION_REQUIRED',
    message: 'Missing or invalid authenticated principal',
    statusCode: 401,
    publicMessage: 'Authentication required',
  });

const tenantContextRequiredError = () =>
  new ServiceError({
    code: 'TENANT_CONTEXT_REQUIRED',
    message: 'Missing verified tenant context',
    statusCode: 403,
    publicMessage: 'Tenant context is required',
  });

const permissionDeniedError = () =>
  new ServiceError({
    code: 'PERMISSION_DENIED',
    message: 'Permission denied for the requested resource and action',
    statusCode: 403,
    publicMessage: 'Forbidden',
  });

const authorizationServiceError = (message, cause) =>
  new ServiceError({
    code: 'AUTHORIZATION_SERVICE_ERROR',
    message,
    statusCode: 500,
    publicMessage: 'Authorization service is unavailable',
    cause,
  });

// A verified tenant is a frozen object with an own ordinary data property `id`
// holding a nonempty string. Accessor properties for `id` are rejected.
const isVerifiedTenant = (tenant) => {
  if (
    tenant === null ||
    typeof tenant !== 'object' ||
    Array.isArray(tenant) ||
    Object.isFrozen(tenant) !== true
  ) {
    return false;
  }

  const idDescriptor = Object.getOwnPropertyDescriptor(tenant, 'id');

  return (
    Boolean(idDescriptor) &&
    hasOwn(idDescriptor, 'value') &&
    isNonEmptyString(idDescriptor.value)
  );
};

// A valid principal is a non-null object with own ordinary data properties
// userId, tenantId, and role, each a non-empty string. Inherited properties are
// rejected. Extra own properties are permitted because the principal contract is
// owned by the authentication middleware; this middleware only needs the three
// identity fields required for permission evaluation.
function isValidPrincipal(auth) {
  if (auth === null || typeof auth !== 'object' || Array.isArray(auth)) {
    return false;
  }

  for (const field of ['userId', 'tenantId', 'role']) {
    const descriptor = Object.getOwnPropertyDescriptor(auth, field);
    if (!descriptor || !hasOwn(descriptor, 'value') || !isNonEmptyString(descriptor.value)) {
      return false;
    }
  }

  return true;
}

function validatePermissionConfig(config) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('Permission configuration must be an object');
  }

  if (!isNonEmptyString(config.resource)) {
    throw new TypeError('Permission configuration resource must be a non-empty string');
  }

  if (!isNonEmptyString(config.action)) {
    throw new TypeError('Permission configuration action must be a non-empty string');
  }
}

/**
 * Builds middleware that requires a specific permission on a resource.
 *
 * @param {{ resource: string, action: string }} config
 * @returns {Function} Express middleware
 */
function requirePermission(config) {
  validatePermissionConfig(config);

  const { resource, action } = config;

  return async function requirePermissionMiddleware(req, res, next) {
    const auth = req && req.auth;
    if (!isValidPrincipal(auth)) {
      return next(authenticationRequiredError());
    }

    const tenant = req && req.tenant;
    if (!isVerifiedTenant(tenant)) {
      return next(tenantContextRequiredError());
    }

    if (auth.tenantId !== tenant.id) {
      return next(permissionDeniedError());
    }

    let permissionService;
    try {
      const container = appRuntime.getTenantContainer();
      permissionService = container && container.permissionService;
    } catch (error) {
      return next(authorizationServiceError('Tenant container is unavailable', error));
    }

    if (!permissionService || typeof permissionService.evaluate !== 'function') {
      return next(authorizationServiceError('Permission service is not available'));
    }

    let result;
    try {
      const evaluation = permissionService.evaluate({
        principal: {
          userId: auth.userId,
          tenantId: auth.tenantId,
          role: auth.role,
        },
        resource,
        action,
      });

      result =
        evaluation !== null &&
        typeof evaluation === 'object' &&
        typeof evaluation.then === 'function'
          ? await evaluation
          : evaluation;
    } catch (error) {
      return next(authorizationServiceError('Permission evaluation failed', error));
    }

    if (
      result === null ||
      typeof result !== 'object' ||
      Array.isArray(result) ||
      !hasOwn(result, 'allowed') ||
      typeof result.allowed !== 'boolean'
    ) {
      return next(authorizationServiceError('Permission service returned a malformed result'));
    }

    if (!result.allowed) {
      return next(permissionDeniedError());
    }

    next();
  };
}

module.exports = {
  requirePermission,
};
