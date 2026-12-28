'use strict';

// Authentication middleware.
//
// It requires a verified req.tenant, reads one Bearer access token from the
// Authorization header, and calls Member 2's authentication service:
//
//   authService.authenticateAccessToken({ accessToken, tenantId: req.tenant.id })
//
// On success it attaches a new frozen req.auth with exactly five fields:
// userId, sessionId, tenantId, role, tokenId.
//
// Rules this module keeps:
// - It never decodes or verifies JWTs. It never accesses MongoDB,
//   repositories, or tenant databases.
// - It never reads identity, tenant, or role values from the body, query
//   parameters, cookies, or unrelated headers.
// - It fails closed. Missing or malformed credentials, an invalid principal,
//   and a tenant mismatch all return the same generic 401 UNAUTHORIZED response.
// - Trusted operational ServiceError failures (5xx, for example service
//   unavailability or configuration errors) are passed through unchanged.

const { appRuntime } = require('../runtime/app-runtime');
const { ServiceError, SERVICE_ERROR_BRAND } = require('../utils/service-error');

const PRINCIPAL_FIELDS = Object.freeze(['userId', 'sessionId', 'tenantId', 'role', 'tokenId']);

// Standard HTTP Bearer scheme: the scheme name is case-insensitive, one or more
// spaces separate it from one token68 credential, and the token has no spaces.
const BEARER_PATTERN = /^Bearer[ ]+([A-Za-z0-9\-._~+/]+=*)$/i;

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;

const unauthorizedError = (message) =>
  new ServiceError({
    code: 'UNAUTHORIZED',
    message,
    statusCode: 401,
    publicMessage: 'Authentication required',
  });

const configurationError = (message, cause) =>
  new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message,
    statusCode: 500,
    publicMessage: 'Authentication service is unavailable',
    cause,
  });

// A verified tenant must be a frozen object with an own ordinary data property
// `id` that holds a nonempty string. Accessor properties for `id` are rejected.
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

// Returns the token, or null when the header is missing or not a valid Bearer
// credential.
function extractBearerToken(authorization) {
  if (typeof authorization !== 'string') {
    return null;
  }

  const match = BEARER_PATTERN.exec(authorization.trim());
  return match ? match[1] : null;
}

// A valid principal is a non-null object with exactly the five approved own
// ordinary data properties, each a nonempty string, and its tenantId must equal
// the verified tenant id. Non-enumerable properties, symbol properties, and
// accessor properties are rejected.
function isValidPrincipal(principal, tenantId) {
  if (principal === null || typeof principal !== 'object' || Array.isArray(principal)) {
    return false;
  }

  if (Reflect.ownKeys(principal).length !== PRINCIPAL_FIELDS.length) {
    return false;
  }

  for (const field of PRINCIPAL_FIELDS) {
    const descriptor = Object.getOwnPropertyDescriptor(principal, field);

    if (!descriptor || !hasOwn(descriptor, 'value') || !isNonEmptyString(descriptor.value)) {
      return false;
    }
  }

  return principal.tenantId === tenantId;
}

// Only genuine ServiceError instances with a 5xx status are operational
// failures that must reach the client unchanged. Everything else from the
// service is treated as an authentication failure.
const isOperationalServiceError = (error) =>
  error instanceof ServiceError &&
  error[SERVICE_ERROR_BRAND] === true &&
  Number.isInteger(error.statusCode) &&
  error.statusCode >= 500;

async function authenticate(req, res, next) {
  try {
    const tenant = req ? req.tenant : undefined;

    if (!isVerifiedTenant(tenant)) {
      throw unauthorizedError('A verified req.tenant is required for authentication');
    }

    const authorization = req.headers ? req.headers.authorization : undefined;
    const accessToken = extractBearerToken(authorization);

    if (!accessToken) {
      throw unauthorizedError('Missing or malformed Bearer credential');
    }

    // Throws 503 TENANT_CONTAINER_UNAVAILABLE when the runtime has no container.
    const container = appRuntime.getTenantContainer();
    const authService = container ? container.authService : undefined;

    if (!authService || typeof authService.authenticateAccessToken !== 'function') {
      throw configurationError(
        'Tenant container must expose authService.authenticateAccessToken(credentials)'
      );
    }

    let principal;

    try {
      principal = await authService.authenticateAccessToken({
        accessToken,
        tenantId: tenant.id,
      });
    } catch (error) {
      if (isOperationalServiceError(error)) {
        next(error);
        return;
      }

      next(unauthorizedError('Authentication service rejected the credential'));
      return;
    }

    if (!isValidPrincipal(principal, tenant.id)) {
      next(unauthorizedError('Authentication service returned an invalid principal'));
      return;
    }

    req.auth = Object.freeze({
      userId: principal.userId,
      sessionId: principal.sessionId,
      tenantId: principal.tenantId,
      role: principal.role,
      tokenId: principal.tokenId,
    });

    next();
  } catch (error) {
    next(error);
  }
}

module.exports = {
  authenticate,
};
