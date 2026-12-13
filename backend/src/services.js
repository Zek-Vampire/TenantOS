'use strict';

const { createTenantService } = require('./modules/tenant/tenant.service');
const { createBrandingService } = require('./modules/tenant/branding.service');
const { createTenantConfigService } = require('./modules/tenant/tenant-config.service');

function createServices(repositories) {
  const tenantService = createTenantService(repositories);
  const brandingService = createBrandingService({
    tenantService,
    brandingRepository: repositories.brandingRepository,
  });
  const tenantConfigService = createTenantConfigService({
    tenantService,
    brandingService,
  });

  return { tenantService, brandingService, tenantConfigService };
}

module.exports = { createServices };
