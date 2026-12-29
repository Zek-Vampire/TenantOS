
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
  createProvisioningIdempotencyModel,
} = require('../models/provisioning-idempotency.model');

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

const {
  createProvisioningIdempotencyRepository,
} = require('../repositories/provisioning-idempotency.repository');

const {
  createSecurityPersistenceProvider,
} = require('./security-persistence-provider');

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

  const ProvisioningIdempotency =
    createProvisioningIdempotencyModel(masterConnection);

  const tenantRepository = createTenantRepository({
    Tenant,
  });

  const tenantBrandingRepository = createTenantBrandingRepository({
    TenantBranding,
  });

  const identityRepository = createIdentityRepository({
    Identity,
  });

  const provisioningIdempotencyRepository =
    createProvisioningIdempotencyRepository({
      ProvisioningIdempotency,
    });

  const provisioningOperationRepository =
    createProvisioningOperationRepository({
      ProvisioningOperation,
      provisioningIdempotencyRepository,
    });

  return {
    Tenant,
    TenantBranding,
    Identity,
    ProvisioningOperation,
    ProvisioningIdempotency,
    tenantRepository,
    tenantBrandingRepository,
    identityRepository,
    provisioningOperationRepository,
    provisioningIdempotencyRepository,

    createSecurityPersistence(options = {}) {
      return createSecurityPersistenceProvider({
        ...options,
        masterConnection,
      });
    },
  };
}

module.exports = {
  createMasterDatabaseProvider,
};
