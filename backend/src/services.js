'use strict';

const { createTenantService } = require('./modules/tenant/tenant.service');
const { createBrandingService } = require('./modules/tenant/branding.service');
const { createTenantConfigService } = require('./modules/tenant/tenant-config.service');
const { composeAuth } = require('./modules/auth');

function createServices(repositories, auth) {
  const tenantService = createTenantService(repositories);
  const brandingService = createBrandingService({
    tenantService,
    brandingRepository: repositories.brandingRepository,
  });
  const tenantConfigService = createTenantConfigService({
    tenantService,
    brandingService,
  });

  const services = { tenantService, brandingService, tenantConfigService };
  if (auth !== undefined) services.authService = composeAuth(auth?.storage, auth?.config);
  return services;
}

module.exports = { createServices };
