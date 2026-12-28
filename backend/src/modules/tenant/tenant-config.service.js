'use strict';

const { ServiceError } = require('../../utils/service-error');
const { buildPublicTenantContext } = require('./tenant.service');
const { validateBranding } = require('./branding.validator');

/**
 * Public tenant configuration service - combines verified tenant identity
 * and validated branding into a frontend-compatible public object.
 *
 * Factory: createTenantConfigService({ tenantService, brandingService })
 *
 * Public method:
 *   getPublicTenantConfig(slug)
 *
 * The tenant identity and branding originate from the same verified tenant
 * context. A single tenant registry lookup is performed; the branding
 * service's internal helper reuses that verified record, avoiding duplicate
 * registry lookups during configuration assembly.
 *
 * The branding result from the branding service is validated again before
 * being returned, so incomplete or malformed branding can never appear in
 * the public response.
 *
 * Never exposes internal tenant IDs, database names, credentials, _internal,
 * raw Mongoose documents, billing configuration, JWT secrets, password
 * hashes, user records, or permission records. No plan information or
 * feature flags are invented.
 */

const PUBLIC_BRANDING_FIELDS = [
  'displayName',
  'primaryColor',
  'secondaryColor',
  'logoUrl',
  'supportEmail',
];

function isServiceLike(service) {
  return (
    service !== null &&
    service !== undefined &&
    typeof service === 'object' &&
    !Array.isArray(service) &&
    typeof service.getActiveTenant === 'function'
  );
}

function isBrandingServiceLike(service) {
  return (
    service !== null &&
    service !== undefined &&
    typeof service === 'object' &&
    !Array.isArray(service) &&
    typeof service.getBrandingForVerifiedTenant === 'function'
  );
}

const hasOwn = Object.prototype.hasOwnProperty.call.bind(
  Object.prototype.hasOwnProperty,
);

/**
 * Factory that creates a public tenant configuration service.
 *
 * @param {object} params
 * @param {object} params.tenantService - tenant service exposing getActiveTenant(slug)
 * @param {object} params.brandingService - branding service exposing getBrandingForVerifiedTenant(record)
 * @returns {object} service with getPublicTenantConfig(slug)
 */
function createTenantConfigService(params) {
  if (
    params === null ||
    params === undefined ||
    typeof params !== 'object' ||
    Array.isArray(params)
  ) {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Service configuration is required',
      statusCode: 500,
    });
  }

  const { tenantService, brandingService } = params;
  if (
    tenantService === null ||
    tenantService === undefined ||
    typeof tenantService !== 'object' ||
    Array.isArray(tenantService)
  ) {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Tenant service is required',
      statusCode: 500,
    });
  }

  if (!isServiceLike(tenantService)) {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Tenant service must expose getActiveTenant(slug)',
      statusCode: 500,
    });
  }

  if (
    brandingService === null ||
    brandingService === undefined ||
    typeof brandingService !== 'object' ||
    Array.isArray(brandingService)
  ) {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Branding service is required',
      statusCode: 500,
    });
  }

  if (!isBrandingServiceLike(brandingService)) {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Branding service must expose getBrandingForVerifiedTenant(record)',
      statusCode: 500,
    });
  }

  /**
   * Assembles the public tenant configuration for a slug.
   *
   * @param {string} slug
   * @returns {Promise<object>} public tenant configuration
   */
  async function getPublicTenantConfig(slug) {
    // Single tenant registry lookup; validates existence and active status.
    const tenantRecord = await tenantService.getActiveTenant(slug);
    const identity = buildPublicTenantContext(tenantRecord);

    // Reuse the verified record so branding retrieval does not repeat the
    // tenant lookup. The branding service validates ownership and content.
    const branding = await brandingService.getBrandingForVerifiedTenant(
      tenantRecord,
    );

    // Fail closed: require a valid branding object with all five approved
    // properties as own properties. Validate the constructed object using
    // the existing branding validator before returning.
    if (
      branding === null ||
      branding === undefined ||
      typeof branding !== 'object' ||
      Array.isArray(branding)
    ) {
      throw new ServiceError({
        code: 'INVALID_BRANDING_RECORD',
        message: 'Branding record is required for public tenant configuration',
        statusCode: 500,
      });
    }

    for (const field of PUBLIC_BRANDING_FIELDS) {
      if (!hasOwn(branding, field)) {
        throw new ServiceError({
          code: 'INVALID_BRANDING_RECORD',
          message: `Branding record missing required field: ${field}`,
          statusCode: 500,
        });
      }
    }

    // Construct a fresh allowlisted public object as defense in depth, so
    // private metadata can never leak through.
    const publicBranding = {};
    for (const field of PUBLIC_BRANDING_FIELDS) {
      const value = branding[field];
      if (typeof value === 'string') {
        publicBranding[field] = value;
      }
    }

    // Validate the constructed object to ensure completeness and validity.
    const validatedBranding = validateBranding(publicBranding);

    return {
      ...identity,
      branding: validatedBranding,
    };
  }

  return {
    getPublicTenantConfig,
  };
}

module.exports = { createTenantConfigService };
