
'use strict';

const {
  createTenantModel,
} = require('../models/tenant.model');

const {
  createTenantBrandingModel,
} = require('../models/tenant-branding.model');

const {
  createTenantRepository,
} = require('../repositories/tenant.repository');

const {
  createTenantBrandingRepository,
} = require('../repositories/tenant-branding.repository');

function createMasterDatabaseProvider({ masterConnection } = {}) {
  if (
    !masterConnection ||
    typeof masterConnection.model !== 'function' ||
    !masterConnection.models
  ) {
    throw new TypeError('A valid master database connection is required');
  }

  const Tenant = createTenantModel(masterConnection);
  const TenantBranding = createTenantBrandingModel(masterConnection);

  const tenantRepository = createTenantRepository({
    Tenant,
  });

  const tenantBrandingRepository = createTenantBrandingRepository({
    TenantBranding,
  });

  return {
    Tenant,
    TenantBranding,
    tenantRepository,
    tenantBrandingRepository,
  };
}

module.exports = {
  createMasterDatabaseProvider,
};
