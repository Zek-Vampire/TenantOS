'use strict';

const {
  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,
} = require('./database/master-connection');

const {
  createMasterDatabaseProvider,
} = require('./database/master-database-provider');

const {
  createTenantConnectionManager,
} = require('./database/tenant-connection-manager');

const {
  createTenantDatabaseProvider,
} = require('./database/tenant-database-provider');

const {
  createTenantModel,
} = require('./models/tenant.model');

const {
  createTenantBrandingModel,
} = require('./models/tenant-branding.model');

const {
  createTenantModelRegistry,
} = require('./models/tenant-model-registry');

const {
  createTenantRepository,
} = require('./repositories/tenant.repository');

const {
  createTenantBrandingRepository,
} = require('./repositories/tenant-branding.repository');

module.exports = {
  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,

  createMasterDatabaseProvider,

  createTenantConnectionManager,
  createTenantDatabaseProvider,

  createTenantModel,
  createTenantBrandingModel,
  createTenantModelRegistry,

  createTenantRepository,
  createTenantBrandingRepository,
};
