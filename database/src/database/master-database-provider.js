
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
  createProvisioningOperationModel,
} = require('../models/provisioning-operation.model');

const {
  createTenantRepository,
} = require('../repositories/tenant.repository');

const {
  createTenantBrandingRepository,
} = require('../repositories/tenant-branding.repository');

const {
  createIdentityRepository,
} = require('../repositories/identity.repository');

const {
  createProvisioningOperationRepository,
} = require('../repositories/provisioning-operation.repository');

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
  const ProvisioningOperation =
    createProvisioningOperationModel(masterConnection);

  const tenantRepository = createTenantRepository({
    Tenant,
  });

  const tenantBrandingRepository = createTenantBrandingRepository({
    TenantBranding,
  });

  const identityRepository = createIdentityRepository({
    Identity,
  });

  const provisioningOperationRepository =
    createProvisioningOperationRepository({
      ProvisioningOperation,
    });

  return {
    Tenant,
    TenantBranding,
    Identity,
    ProvisioningOperation,
    tenantRepository,
    tenantBrandingRepository,
    identityRepository,
    provisioningOperationRepository,
  };
}

module.exports = {
  createMasterDatabaseProvider,
};
