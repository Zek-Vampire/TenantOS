'use strict';

// backend/src/middleware/actor.middleware.js
//
// Actor context middleware.
//
// Combines the authenticated principal (req.auth from auth.middleware.js)
// with the verified tenant context (req.tenant from tenant-resolution.middleware.js)
// into a verified req.actor object. All RBAC authorization decisions are made
// server-side using the actor's current membership and role state.
//
// Mount this middleware after authentication and tenant resolution.
// Missing or invalid req.auth fails closed with 401.
// Missing or invalid req.tenant fails closed with 403.
// Cross-tenant principals fail closed with 403.
// Suspended tenants fail closed with 403.
//
// Client-supplied tenant IDs, roles, or permissions from body, query,
// parameters, or headers are never trusted.

const { appRuntime } = require('../runtime/app-runtime');
const { buildActor, isVerifiedActor } = require('../modules/rbac/actor-service');

const actorRequiredError = () =>
  new (require('../utils/service-error').ServiceError)({
    code: 'AUTHENTICATION_REQUIRED',
    message: 'Missing or invalid authenticated principal',
    statusCode: 401,
    publicMessage: 'Authentication required',
  });

const tenantContextRequiredError = () =>
  new (require('../utils/service-error').ServiceError)({
    code: 'TENANT_CONTEXT_REQUIRED',
    message: 'Missing verified tenant context',
    statusCode: 403,
    publicMessage: 'Tenant context is required',
  });

const crossTenantError = () =>
  new (require('../utils/service-error').ServiceError)({
    code: 'TENANT_SCOPE_VIOLATION',
    message: 'Authenticated tenant does not match the request tenant',
    statusCode: 403,
    publicMessage: 'Forbidden',
  });

const tenantSuspendedError = () =>
  new (require('../utils/service-error').ServiceError)({
    code: 'TENANT_SUSPENDED',
    message: 'Tenant is not active',
    statusCode: 403,
    publicMessage: 'Tenant is not active',
  });

const isVerifiedTenant = (tenant) => {
  if (tenant === null || typeof tenant !== 'object' || Array.isArray(tenant)) {
    return false;
  }
  if (!Object.isFrozen(tenant)) {
    return false;
  }
  const idDescriptor = Object.getOwnPropertyDescriptor(tenant, 'id');
  const slugDescriptor = Object.getOwnPropertyDescriptor(tenant, 'slug');
  return (
    Boolean(idDescriptor) &&
    Object.prototype.hasOwnProperty.call(idDescriptor, 'value') &&
    typeof idDescriptor.value === 'string' &&
    idDescriptor.value.trim().length > 0 &&
    Boolean(slugDescriptor) &&
    Object.prototype.hasOwnProperty.call(slugDescriptor, 'value') &&
    typeof slugDescriptor.value === 'string' &&
    slugDescriptor.value.trim().length > 0
  );
};

const isAuthCompatible = (auth) => {
  if (auth === null || typeof auth !== 'object' || Array.isArray(auth)) {
    return false;
  }
  for (const field of ['userId', 'sessionId', 'tenantId', 'role', 'tokenId']) {
    const descriptor = Object.getOwnPropertyDescriptor(auth, field);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
      return false;
    }
    const value = descriptor.value;
    if (typeof value !== 'string' || value.trim().length === 0) {
      return false;
    }
  }
  return true;
};

function actorContext() {
  return function actorContextMiddleware(req, res, next) {
    const auth = req && req.auth;
    const tenant = req && req.tenant;

    if (!isAuthCompatible(auth)) {
      return next(actorRequiredError());
    }

    if (!isVerifiedTenant(tenant)) {
      return next(tenantContextRequiredError());
    }

    // Client-supplied tenant IDs cannot override trusted tenant context.
    if (auth.tenantId !== tenant.id) {
      return next(crossTenantError());
    }

    // Suspended tenants cannot perform RBAC operations.
    if (tenant.status !== 'active') {
      return next(tenantSuspendedError());
    }

    // Attach the verified actor. Frozen, server-side only.
    req.actor = Object.freeze({
      userId: auth.userId,
      sessionId: auth.sessionId,
      tenantId: auth.tenantId,
      role: auth.role,
      tokenId: auth.tokenId,
      tenantSlug: tenant.slug,
      tenantName: tenant.name,
      tenantStatus: tenant.status,
    });

    next();
  };
}

// Require a verified actor on the request. Used by RBAC routes that need
// the actor before calling the actor-service permission evaluator.
function requireActor() {
  return function requireActorMiddleware(req, res, next) {
    if (!req.actor || !isVerifiedActor(req.actor)) {
      return next(actorRequiredError());
    }
    next();
  };
}

module.exports = {
  actorContext,
  requireActor,
};
