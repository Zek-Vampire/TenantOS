'use strict';

const { createTenantService } = require('./modules/tenant/tenant.service');
const { createBrandingService } = require('./modules/tenant/branding.service');
const { createTenantConfigService } = require('./modules/tenant/tenant-config.service');
const { composeAuth } = require('./modules/auth');
const { createPermissionService } = require('./modules/rbac/permission.service');
const { createRoleService } = require('./modules/rbac/role.service');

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
  if (repositories.rbacRepositoryProvider !== undefined) {
    services.permissionService = createPermissionService(repositories.rbacRepositoryProvider);
    services.roleService = createRoleService(repositories.rbacRepositoryProvider);
    if (repositories.rbacRepositoryProvider !== null &&
        typeof repositories.rbacRepositoryProvider.initializeTenantRbac === 'function') {
      services.initializeTenantRbac = repositories.rbacRepositoryProvider.initializeTenantRbac;
    }
  }
  return services;
}

module.exports = { createServices };
