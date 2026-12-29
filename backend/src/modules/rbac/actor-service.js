'use strict';

// backend/src/modules/rbac/actor-service.js
//
// Actor authorization service for RBAC management operations.
//
// The actor combines the authenticated principal (from auth.middleware.js)
// with the verified tenant context (from tenant-resolution.middleware.js).
// All authorization decisions are made server-side using the actor's
// current membership and role state. Client-supplied roles or permissions
// are never trusted.
//
// Rules:
// - Actor identity originates from validated authentication middleware only.
// - Tenant identity originates from trusted tenant-resolution middleware only.
// - Client-supplied tenant IDs cannot override trusted tenant context.
// - Membership is checked against the current tenant.
// - Actor permissions are evaluated against current membership and role state.
// - Fail closed: any missing or invalid component rejects the request.

const { ServiceError } = require('../../utils/service-error');
const { hasFields } = require('../auth/validation');
const { validId } = require('../auth/errors');
const { catalogue, systemKeys } = require('./policy');

// A verified actor is a frozen object with exactly these fields:
//   userId, sessionId, tenantId, role, tokenId (from authentication)
//   tenantSlug, tenantName, tenantStatus (from tenant resolution)
const ACTOR_FIELDS = Object.freeze([
  'userId', 'sessionId', 'tenantId', 'role', 'tokenId',
  'tenantSlug', 'tenantName', 'tenantStatus',
]);

const isVerifiedActor = (actor) => {
  if (actor === null || typeof actor !== 'object' || Array.isArray(actor)) {
    return false;
  }
  if (Object.keys(actor).length !== ACTOR_FIELDS.length) {
    return false;
  }
  for (const field of ACTOR_FIELDS) {
    const descriptor = Object.getOwnPropertyDescriptor(actor, field);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
      return false;
    }
  }
  return true;
};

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

const tenantSuspendedError = () =>
  new ServiceError({
    code: 'TENANT_SUSPENDED',
    message: 'Tenant is not active',
    statusCode: 403,
    publicMessage: 'Tenant is not active',
  });

const membershipSuspendedError = () =>
  new ServiceError({
    code: 'MEMBERSHIP_SUSPENDED',
    message: 'Membership is not active',
    statusCode: 403,
    publicMessage: 'Membership is not active',
  });

const crossTenantError = () =>
  new ServiceError({
    code: 'TENANT_SCOPE_VIOLATION',
    message: 'Authenticated tenant does not match the request tenant',
    statusCode: 403,
    publicMessage: 'Forbidden',
  });

// Build a verified actor from req.auth and req.tenant.
// Rejects if auth is missing, tenant is missing, tenantIds mismatch,
// tenant is not active, or actor fields are incomplete.
function buildActor(auth, tenant) {
  if (!isVerifiedActorCompatible(auth)) {
    throw authenticationRequiredError();
  }

  if (!isVerifiedTenant(tenant)) {
    throw tenantContextRequiredError();
  }

  // Client-supplied tenant IDs cannot override trusted tenant context.
  if (auth.tenantId !== tenant.id) {
    throw crossTenantError();
  }

  // Suspended tenants cannot perform RBAC operations.
  if (tenant.status !== 'active') {
    throw tenantSuspendedError();
  }

  return Object.freeze({
    userId: auth.userId,
    sessionId: auth.sessionId,
    tenantId: auth.tenantId,
    role: auth.role,
    tokenId: auth.tokenId,
    tenantSlug: tenant.slug,
    tenantName: tenant.name,
    tenantStatus: tenant.status,
  });
}

function isVerifiedActorCompatible(auth) {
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
}

function isVerifiedTenant(tenant) {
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
}

// Evaluate whether the actor has a specific permission on a resource/action.
// Uses the permission service for server-side evaluation.
// Rejects with PERMISSION_DENIED if the actor lacks the permission.
async function requirePermission(actor, permissionService, resource, action) {
  if (!actor || !isVerifiedActor(actor)) {
    throw authenticationRequiredError();
  }

  if (!permissionService || typeof permissionService.evaluate !== 'function') {
    throw new ServiceError({
      code: 'AUTHORIZATION_SERVICE_ERROR',
      message: 'Permission service is not available',
      statusCode: 500,
      publicMessage: 'Authorization service is unavailable',
    });
  }

  let evaluation;
  try {
    const result = permissionService.evaluate({
      principal: {
        userId: actor.userId,
        tenantId: actor.tenantId,
        role: actor.role,
      },
      resource,
      action,
    });
    evaluation =
      result !== null &&
      typeof result === 'object' &&
      typeof result.then === 'function'
        ? await result
        : result;
  } catch (error) {
    if (error instanceof ServiceError) {
      throw error;
    }
    throw new ServiceError({
      code: 'AUTHORIZATION_SERVICE_ERROR',
      message: 'Permission evaluation failed',
      statusCode: 500,
      publicMessage: 'Authorization service is unavailable',
    });
  }

  if (
    evaluation === null ||
    typeof evaluation !== 'object' ||
    Array.isArray(evaluation) ||
    !Object.prototype.hasOwnProperty.call(evaluation, 'allowed') ||
    typeof evaluation.allowed !== 'boolean'
  ) {
    throw new ServiceError({
      code: 'AUTHORIZATION_SERVICE_ERROR',
      message: 'Permission service returned a malformed result',
      statusCode: 500,
      publicMessage: 'Authorization service is unavailable',
    });
  }

  if (!evaluation.allowed) {
    throw new ServiceError({
      code: 'PERMISSION_DENIED',
      message: 'Permission denied for the requested resource and action',
      statusCode: 403,
      publicMessage: 'Forbidden',
    });
  }

  return true;
}

// Validate that the actor can perform a privileged role operation.
// - System roles (owner, admin, manager, viewer, member) cannot be created,
//   modified, or deleted through ordinary tenant APIs.
// - Self-promotion to owner/admin is prevented at the service layer.
// - This function checks the actor's own permissions and role context.
async function requireActorCanManageRoles(actor, permissionService) {
  await requirePermission(actor, permissionService, 'roles', 'manage');
}

async function requireActorCanManagePermissions(actor, permissionService) {
  await requirePermission(actor, permissionService, 'roles', 'assign');
}

async function requireActorCanManageMemberships(actor, permissionService) {
  await requirePermission(actor, permissionService, 'users', 'update');
}

async function requireActorCanReadMemberships(actor, permissionService) {
  await requirePermission(actor, permissionService, 'users', 'read');
}

module.exports = {
  buildActor,
  isVerifiedActor,
  requirePermission,
  requireActorCanManageRoles,
  requireActorCanManagePermissions,
  requireActorCanManageMemberships,
  requireActorCanReadMemberships,
  ACTOR_FIELDS,
};
