'use strict';

const { ServiceError } = require('../../utils/service-error');
const {
  validateBranding,
  buildDefaultBranding,
} = require('./branding.validator');
const { validateSlug } = require('./tenant.service');

/**
 * Branding service - retrieves and validates tenant branding configuration.
 *
 * Factory: createBrandingService({ tenantService, brandingRepository })
 *
 * Public method:
 *   getTenantBranding(slug) - full workflow from slug to validated branding
 *
 * Internal helper:
 *   getBrandingForVerifiedTenant(tenantRecord) - skips tenant registry
 *   lookup; argument must originate from tenantService.getActiveTenant().
 *   Internal only; never exposed to HTTP clients.
 *
 * Dependencies are injected so the service remains independent of
 * Member 4's MongoDB implementation and can be tested without Express,
 * Mongoose, or network access.
 */

const BRANDING_SERVICE_ERROR = 'SERVICE_CONFIGURATION_ERROR';

function isServiceLike(service) {
  return (
    service !== null &&
    service !== undefined &&
    typeof service === 'object' &&
    !Array.isArray(service) &&
    typeof service.getActiveTenant === 'function'
  );
}

function isBrandingRepositoryLike(repository) {
  return (
    repository !== null &&
    repository !== undefined &&
    typeof repository === 'object' &&
    !Array.isArray(repository) &&
    typeof repository.findByTenantId === 'function'
  );
}

const hasOwn = Object.prototype.hasOwnProperty.call.bind(
  Object.prototype.hasOwnProperty,
);

/**
 * Sanitizes an unexpected repository exception into a standardized
 * BRANDING_REPOSITORY_FAILURE. The original error is preserved only as the
 * internal cause; the public message is always generic. Repository-supplied
 * ServiceError instances are not trusted.
 *
 * @param {unknown} error
 * @returns {ServiceError}
 */
function sanitizeRepositoryError(error) {
  return new ServiceError({
    code: 'BRANDING_REPOSITORY_FAILURE',
    message: 'Unable to retrieve tenant branding',
    statusCode: 503,
    publicMessage: 'Unable to retrieve tenant branding',
    cause: error,
  });
}

/**
 * Validates that a supplied tenant record is a well-formed active tenant
 * record suitable for trusted internal use. This is structural validation
 * only; it does not prove the provenance of an arbitrary active tenant
 * object. The argument must originate from tenantService.getActiveTenant().
 *
 * Rejects suspended, provisioning, missing-status, unexpected-status,
 * missing-identity-field, inherited-field, malformed-ID and invalid-slug
 * records. Never queries the branding repository for invalid records.
 *
 * @param {unknown} tenantRecord
 * @returns {object} the validated tenant record
 */
function validateVerifiedTenantRecord(tenantRecord) {
  if (
    tenantRecord === null ||
    tenantRecord === undefined ||
    typeof tenantRecord !== 'object' ||
    Array.isArray(tenantRecord)
  ) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      message: 'Verified tenant record is required to retrieve branding',
      statusCode: 500,
    });
  }

  // All identity fields must be own properties, not inherited.
  for (const field of ['id', 'slug', 'name', 'status']) {
    if (!hasOwn(tenantRecord, field)) {
      throw new ServiceError({
        code: 'INVALID_BRANDING_RECORD',
        message: `Verified tenant record missing required field: ${field}`,
        statusCode: 500,
      });
    }
  }

  const id = tenantRecord.id;
  const slug = tenantRecord.slug;
  const name = tenantRecord.name;
  const status = tenantRecord.status;

  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      message: 'Verified tenant record id must be a nonempty string',
      statusCode: 500,
    });
  }

  if (typeof slug !== 'string' || slug.trim().length === 0) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      message: 'Verified tenant record slug must be a nonempty string',
      statusCode: 500,
    });
  }

  // Reuse the existing slug contract for structural validation.
  try {
    validateSlug(slug);
  } catch (error) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      message: 'Verified tenant record slug is malformed',
      statusCode: 500,
      cause: error,
    });
  }

  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new ServiceError({
      code: 'INVALID_BRANDING_RECORD',
      message: 'Verified tenant record name must be a nonempty string',
      statusCode: 500,
    });
  }

  if (status !== 'active') {
    throw new ServiceError({
      code: 'TENANT_INACTIVE',
      message: 'Verified tenant record is not active',
      statusCode: 403,
    });
  }

  return tenantRecord;
}

/**
 * Factory that creates a tenant branding service.
 *
 * @param {object} params
 * @param {object} params.tenantService - tenant service exposing getActiveTenant(slug)
 * @param {object} params.brandingRepository - repository exposing findByTenantId(tenantId)
 * @returns {object} service with getTenantBranding and internal getBrandingForVerifiedTenant
 */
function createBrandingService(params) {
  if (
    params === null ||
    params === undefined ||
    typeof params !== 'object' ||
    Array.isArray(params)
  ) {
    throw new ServiceError({
      code: BRANDING_SERVICE_ERROR,
      message: 'Service configuration is required',
      statusCode: 500,
    });
  }

  const { tenantService, brandingRepository } = params;
  if (
    tenantService === null ||
    tenantService === undefined ||
    typeof tenantService !== 'object' ||
    Array.isArray(tenantService)
  ) {
    throw new ServiceError({
      code: BRANDING_SERVICE_ERROR,
      message: 'Tenant service is required',
      statusCode: 500,
    });
  }

  if (!isServiceLike(tenantService)) {
    throw new ServiceError({
      code: BRANDING_SERVICE_ERROR,
      message: 'Tenant service must expose getActiveTenant(slug)',
      statusCode: 500,
    });
  }

  if (
    brandingRepository === null ||
    brandingRepository === undefined ||
    typeof brandingRepository !== 'object' ||
    Array.isArray(brandingRepository)
  ) {
    throw new ServiceError({
      code: BRANDING_SERVICE_ERROR,
      message: 'Branding repository is required',
      statusCode: 500,
    });
  }

  if (!isBrandingRepositoryLike(brandingRepository)) {
    throw new ServiceError({
      code: BRANDING_SERVICE_ERROR,
      message: 'Branding repository must expose findByTenantId(tenantId)',
      statusCode: 500,
    });
  }

  /**
   * Internal helper that operates on an already verified active tenant
   * record. It does not re-query the tenant registry. The argument must
   * originate from tenantService.getActiveTenant(); arbitrary objects must
   * not be treated as authenticated tenant contexts. Internal only — never
   * exposed directly to HTTP clients.
   *
   * Structurally validates the supplied tenant record before accessing the
   * branding repository. Invalid or inactive records never trigger a
   * branding repository query.
   *
   * @param {object} tenantRecord - verified active tenant record
   * @returns {Promise<object>} validated branding object
   */
  async function getBrandingForVerifiedTenant(tenantRecord) {
    validateVerifiedTenantRecord(tenantRecord);

    const tenantId = tenantRecord.id;
    let brandingRecord;

    try {
      brandingRecord = await brandingRepository.findByTenantId(tenantId);
    } catch (error) {
      throw sanitizeRepositoryError(error);
    }

    // Repository explicitly returned null: no custom branding configured.
    if (brandingRecord === null) {
      return buildDefaultBranding(tenantRecord.name);
    }

    // Repository returned undefined or an unexpected result shape.
    if (brandingRecord === undefined || typeof brandingRecord !== 'object' || Array.isArray(brandingRecord)) {
      throw new ServiceError({
        code: 'INVALID_BRANDING_RECORD',
        message: 'Branding repository returned an unexpected result',
        statusCode: 500,
      });
    }

    // tenantId and branding must be own properties of the returned record.
    if (!hasOwn(brandingRecord, 'tenantId') || !hasOwn(brandingRecord, 'branding')) {
      throw new ServiceError({
        code: 'INVALID_BRANDING_RECORD',
        message: 'Branding record missing required ownership or branding fields',
        statusCode: 500,
      });
    }

    // Ownership check: the returned record must belong to the verified tenant.
    if (
      typeof brandingRecord.tenantId !== 'string' ||
      brandingRecord.tenantId !== tenantId
    ) {
      throw new ServiceError({
        code: 'BRANDING_TENANT_MISMATCH',
        message: 'Branding record does not belong to the verified tenant',
        statusCode: 500,
      });
    }

    // Validate the nested branding object (server-side data integrity).
    return validateBranding(brandingRecord.branding);
  }

  /**
   * Public method. Resolves the slug through the tenant service, verifies
   * the tenant is active, then retrieves and validates its branding.
   *
   * @param {string} slug
   * @returns {Promise<object>} validated public branding object
   */
  async function getTenantBranding(slug) {
    // getActiveTenant validates the slug, checks existence, and fail-closes
    // on any non-active status. It also validates the returned tenant record.
    const tenantRecord = await tenantService.getActiveTenant(slug);
    return getBrandingForVerifiedTenant(tenantRecord);
  }

  return {
    getTenantBranding,
    getBrandingForVerifiedTenant,
  };
}

module.exports = { createBrandingService };
