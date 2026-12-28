'use strict';

const { ServiceError } = require('./utils/service-error');
const { hasFields } = require('./modules/auth/validation');

// Mount after Member 1's tenantResolution and requireTenant guards.
function createTenantHandlers(runtime) {
  async function publicConfig(req, res) {
    const { tenantConfigService } = runtime.getTenantContainer();
    const data = await tenantConfigService.getPublicTenantConfig(req.tenantContext?.slug);
    res.status(200).json({ success: true, data });
  }

  async function resolveTenantDatabase(req, res, next) {
    const container = runtime.getTenantContainer();
    const { tenant, tenantDb } = await container.resolveTenantDatabase(req.tenantContext?.slug);
    // Models are for downstream server code only. Avoid accidental enumeration.
    Object.defineProperties(req, {
      tenant: { value: tenant, enumerable: false },
      tenantDb: { value: tenantDb, enumerable: false },
    });
    next();
  }

  async function updateFrontendOrigin(req, res) {
    if (!req.auth?.userId) {
      throw new ServiceError({ code: 'UNAUTHORIZED', statusCode: 401,
        message: 'Missing principal', publicMessage: 'Authentication required' });
    }
    if (!req.tenant?.id || req.tenant.status !== 'active' || req.auth.tenantId !== req.tenant.id) {
      throw new ServiceError({ code: 'FORBIDDEN', statusCode: 403,
        message: 'Invalid tenant context', publicMessage: 'Forbidden' });
    }
    if (!hasFields(req.body, ['frontendOrigin'], [], true)) {
      throw new ServiceError({ code: 'INVALID_FRONTEND_ORIGIN', statusCode: 400,
        message: 'Expected frontendOrigin only', publicMessage: 'Invalid frontend origin' });
    }
    const { tenantService } = runtime.getTenantContainer();
    const data = await tenantService.updateFrontendOrigin({
      tenantId: req.tenant.id, slug: req.tenant.slug, frontendOrigin: req.body.frontendOrigin,
    });
    res.status(200).json({ success: true, data });
  }

  return { publicConfig, resolveTenantDatabase, updateFrontendOrigin };
}

module.exports = { createTenantHandlers };
