'use strict';

const { ServiceError } = require('./utils/service-error');
const { validateTenantId } = require('./modules/tenant/tenant.service');

/**
 * Builds the tenant integration object that exposes tenant mutation operations
 * to the HTTP layer.
 *
 * It preserves:
 *   - tenant verification: it operates only on a verified tenant id supplied by
 *     the caller (the verified req.tenant.id), never on a client-supplied id;
 *   - private-field protections: it returns only the allowlisted public fields,
 *     never the full database record, private configuration, or credentials.
 *
 * It never accepts tenant ids or roles from the request body.
 *
 * @param {object} params
 * @param {object} params.tenantService - tenant service exposing updateFrontendOrigin
 * @returns {object} frozen integration object with updateFrontendOrigin
 */
function createTenantIntegration({ tenantService } = {}) {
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

  if (typeof tenantService.updateFrontendOrigin !== 'function') {
    throw new ServiceError({
      code: 'SERVICE_CONFIGURATION_ERROR',
      message: 'Tenant service must expose updateFrontendOrigin({ tenantId, frontendOrigin })',
      statusCode: 500,
    });
  }

  /**
   * Updates the frontend origin for the verified tenant. Returns only public
   * tenant data; private fields and internal diagnostics are never exposed.
   *
   * @param {object} params
   * @param {string} params.tenantId - verified tenant id (from req.tenant.id)
   * @param {string|undefined} params.frontendOrigin - origin to set, or blank to clear
   * @returns {Promise<object>} public tenant data
   */
  async function updateFrontendOrigin({ tenantId, frontendOrigin } = {}) {
    const id = validateTenantId(tenantId);
    const updated = await tenantService.updateFrontendOrigin({ tenantId: id, frontendOrigin });

    return {
      slug: updated.slug,
      name: updated.name,
      status: updated.status,
      ...(updated.frontendOrigin !== undefined ? { frontendOrigin: updated.frontendOrigin } : {}),
    };
  }

  return Object.freeze({
    updateFrontendOrigin,
  });
}

module.exports = { createTenantIntegration };
