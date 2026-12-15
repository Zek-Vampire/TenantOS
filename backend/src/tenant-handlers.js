'use strict';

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

  return { publicConfig, resolveTenantDatabase };
}

module.exports = { createTenantHandlers };
