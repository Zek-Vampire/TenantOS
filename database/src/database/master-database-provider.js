'use strict';

const {
  createTenantModel,
} = require('../models/tenant.model');

const {
  createTenantBrandingModel,
} = require('../models/tenant-branding.model');

const {
  createIdentityModel,
} = require('../models/identity.model');

const {
  createTenantRepository,
} = require('../repositories/tenant.repository');

const {
  createTenantBrandingRepository,
} = require('../repositories/tenant-branding.repository');

const {
  createIdentityRepository,
} = require('../repositories/identity.repository');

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
  const Identity = createIdentityModel(masterConnection);

  const tenantRepository = createTenantRepository({
    Tenant,
  });

  const tenantBrandingRepository = createTenantBrandingRepository({
    TenantBranding,
  });

  const identityRepository = createIdentityRepository({
    Identity,
  });

  return {
    Tenant,
    TenantBranding,
    Identity,
    tenantRepository,
    tenantBrandingRepository,
    identityRepository,
  };
}

module.exports = {
  createMasterDatabaseProvider,
};
