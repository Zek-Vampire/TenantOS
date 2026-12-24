'use strict';

const config = require('../config/env');
const { parseTenantHost, TenantHostnameError } = require('../utils/tenant-hostname');
const { ServiceError } = require('../utils/service-error');
const { appRuntime } = require('../runtime/app-runtime');

const VERIFIED_TENANT_FIELDS = Object.freeze(['id', 'slug', 'name', 'status']);
const ACTIVE_STATUS = 'active';
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// The tenant slug comes only from the raw HTTP Host header. Do not read
// req.hostname here: when Express trust proxy is enabled, req.hostname can be
// derived from X-Forwarded-Host. A forwarded header must never choose a tenant.
// The Host header only chooses which slug to *try*. It is never a database id,
// and a valid slug does not prove that a tenant exists.
const tenantResolution = (req, res, next) => {
  try {
    const hostHeader = req.headers ? req.headers.host : undefined;
    const result = parseTenantHost(hostHeader, {
      rootDomain: config.rootDomain,
      reservedSubdomains: config.reservedSubdomains,
    });

    // Root-domain requests stay system-level: there is no tenant context.
    // This is only a candidate context derived from the hostname. It never
    // proves that the tenant is registered.
    req.tenantContext =
      result.type === 'tenant'
        ? Object.freeze({ slug: result.slug, hostname: result.hostname })
        : null;

    next();
  } catch (error) {
    next(error);
  }
};

// Guards tenant-only routes. Mount it after tenantResolution.
const requireTenant = (req, res, next) => {
  if (req.tenantContext && req.tenantContext.slug) {
    return next();
  }

  return next(
    new TenantHostnameError('TENANT_REQUIRED', 'This endpoint requires a tenant subdomain', 400)
  );
};

const invalidRecordError = (message) =>
  new ServiceError({
    code: 'INVALID_TENANT_RECORD',
    message,
    statusCode: 500,
    publicMessage: 'Tenant record is malformed',
  });

/**
 * Copies exactly the four approved identity fields into a new frozen object.
 * Private fields such as `_internal.database` are never copied.
 */
const buildVerifiedIdentity = (record, requestedSlug) => {
  // A null/undefined record means the tenant is not registered: 404, not 500.
  if (record === null || record === undefined) {
    throw new ServiceError({
      code: 'TENANT_NOT_FOUND',
      message: 'Tenant not found',
      statusCode: 404,
      publicMessage: 'Tenant not found',
    });
  }

  if (typeof record !== 'object' || Array.isArray(record)) {
    throw invalidRecordError('Tenant record is malformed');
  }

  for (const field of VERIFIED_TENANT_FIELDS) {
    if (!hasOwn(record, field)) {
      throw invalidRecordError(`Tenant record missing required field: ${field}`);
    }
  }

  const { id, slug, name, status } = record;

  if (typeof id !== 'string' || id.trim().length === 0) {
    throw invalidRecordError('Tenant record id must be a nonempty string');
  }

  if (typeof slug !== 'string' || slug.trim().length === 0) {
    throw invalidRecordError('Tenant record slug must be a nonempty string');
  }

  if (slug !== requestedSlug) {
    throw invalidRecordError('Tenant record slug does not match requested slug');
  }

  if (typeof name !== 'string' || name.trim().length === 0) {
    throw invalidRecordError('Tenant record name must be a nonempty string');
  }

  if (typeof status !== 'string' || status.trim().length === 0) {
    throw invalidRecordError('Tenant record status must be a nonempty string');
  }

  if (status !== ACTIVE_STATUS) {
    throw new ServiceError({
      code: 'TENANT_INACTIVE',
      message: 'Tenant is not active',
      statusCode: 403,
      publicMessage: 'Tenant is not active',
    });
  }

  // frontendOrigin is optional: a tenant may not have registered one yet.
  // When present, it must be a nonempty string. It is never accepted from the
  // request body — it comes only from the verified registry record.
  const frontendOrigin =
    typeof record.frontendOrigin === 'string' &&
    record.frontendOrigin.trim().length > 0
      ? record.frontendOrigin.trim()
      : undefined;

  return Object.freeze({ id, slug, name, status, frontendOrigin });
};

/**
 * Registry-backed tenant resolution. Mount after tenantResolution and
 * requireTenant on tenant-only routes that need a proven tenant identity.
 *
 * It obtains the tenant service from the initialized runtime container and
 * queries the master registry. On success it attaches frozen `req.tenant` with
 * exactly id, slug, name and status. It never attaches database configuration.
 * On failure it attaches no `req.tenant`.
 */
const registryTenantResolution = async (req, res, next) => {
  try {
    if (!req.tenantContext || typeof req.tenantContext.slug !== 'string' || !req.tenantContext.slug) {
      throw new TenantHostnameError(
        'TENANT_REQUIRED',
        'This endpoint requires a tenant subdomain',
        400
      );
    }

    // Throws ServiceError 503 TENANT_CONTAINER_UNAVAILABLE when the runtime has
    // no container yet (database not connected or still initializing).
    const container = appRuntime.getTenantContainer();
    const tenantService = container && container.tenantService;

    if (!tenantService || typeof tenantService.getActiveTenant !== 'function') {
      throw new ServiceError({
        code: 'SERVICE_CONFIGURATION_ERROR',
        message: 'Tenant container has no tenantService.getActiveTenant',
        statusCode: 500,
        publicMessage: 'Tenant registry integration is unavailable',
      });
    }

    const requestedSlug = req.tenantContext.slug;
    const record = await tenantService.getActiveTenant(requestedSlug);

    // Only a successful registry lookup creates req.tenant.
    req.tenant = buildVerifiedIdentity(record, requestedSlug);
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = {
  tenantResolution,
  requireTenant,
  registryTenantResolution,
  buildVerifiedIdentity,
};
