'use strict';

const { createServices } = require('./services');
const { buildPublicTenantContext } = require('./modules/tenant/tenant.service');
const { ServiceError } = require('./utils/service-error');
const { createAuthStorage: bindAuth } = require('./modules/auth/storage-adapter');
const { isDatabaseName } = require('./config/runtime');

function invalidTenant() {
  return new ServiceError({
    code: 'INVALID_TENANT_RECORD',
    message: 'Invalid tenant assignment',
    publicMessage: 'Tenant configuration is unavailable',
    statusCode: 500,
  });
}

function buildContainer({ master, provider, masterName, auth }) {
  const {
    tenantRepository,
    tenantBrandingRepository: brandingRepository,
  } = master;
  const services = createServices({
    tenantRepository,
    brandingRepository,
    // Check the normalized Mongo ID after lookup, outside the repository catch.
    isValidTenantId: (id) => /^[a-f0-9]{24}$/.test(id),
  }, auth);

  // Only the resource resolver needs the original database assignment.
  // The registry middleware receives an immutable server-side identity.
  function verifiedIdentity(record) {
    return Object.freeze({ id: record.id, ...buildPublicTenantContext(record) });
  }

  const tenantService = Object.freeze({
    async getActiveTenant(slug) {
      return verifiedIdentity(await services.tenantService.getActiveTenant(slug));
    },
    getPublicTenantContext: services.tenantService.getPublicTenantContext,
  });

  async function resolveTenantDatabase(slug) {
    const record = await services.tenantService.getActiveTenant(slug);
    const name = record._internal?.database;
    if (!Object.hasOwn(record, '_internal') || !isDatabaseName(name) ||
        !Object.hasOwn(record._internal, 'database') ||
        [masterName.toLowerCase(), 'admin', 'config', 'local'].includes(name.toLowerCase())) {
      throw invalidTenant();
    }

    const tenant = verifiedIdentity(record);
    try {
      const tenantDb = await provider.getTenantModels(record);
      if (!tenantDb || typeof tenantDb !== 'object' || Array.isArray(tenantDb)) {
        throw new Error('Missing tenant models');
      }
      return { tenant, tenantDb };
    } catch (cause) {
      throw new ServiceError({
        code: 'TENANT_DATABASE_UNAVAILABLE',
        statusCode: 503,
        message: 'Tenant database unavailable',
        publicMessage: 'Tenant database unavailable',
        cause,
      });
    }
  }

  return Object.freeze({
    tenantService,
    tenantConfigService: services.tenantConfigService,
    brandingService: Object.freeze({
      getTenantBranding: services.brandingService.getTenantBranding,
    }),
    resolveTenantDatabase,
    ...(services.authService && { authService: services.authService }),
  });
}

// Supply these hooks to Member 1's createServerLifecycle. The listener,
// readiness transitions and HTTP drain stay under that lifecycle's control.
function createDatabaseHooks(database, config, modelDefinitions = [], createAuthStorage, registrationPolicy) {
  // Keep extra tenant models while registering the package-owned auth schemas exactly once.
  let definitions = modelDefinitions;
  if (config.auth && !createAuthStorage) {
    const authModels = database.authModelDefinitions;
    if (!Array.isArray(authModels) || !['Membership', 'Session'].every(name =>
      authModels.filter(item => item?.name === name && item.schema).length === 1)) {
      throw new ServiceError({ code: 'AUTH_CONFIGURATION_ERROR', message: 'Missing database.authModelDefinitions',
        publicMessage: 'Authentication unavailable' });
    }
    const names = new Set(authModels.map(item => item.name));
    definitions = [...authModels, ...modelDefinitions.filter(item => !names.has(item.name))];
  }
  let provider;
  let closing;
  let draining = false;

  async function connectDatabase() {
    try {
      await database.connectMasterDatabase({ uri: config.mongoUri, dbName: config.mongoDbName });
    } catch {
      throw new Error('Master database connection failed');
    }
  }

  function createContainer({ masterConnection }) {
    if (draining || closing || provider) throw new Error('Tenant container initialization is unavailable');
    try {
      const master = database.createMasterDatabaseProvider({ masterConnection });
      if (config.isProduction && !config.auth) {
        throw new ServiceError({ code: 'AUTH_CONFIGURATION_ERROR', message: 'Missing auth settings',
          publicMessage: 'Authentication unavailable' });
      }
      const modelRegistry = database.createTenantModelRegistry({ modelDefinitions: definitions });
      const connectionManager = database.createTenantConnectionManager({ uri: config.mongoUri });
      provider = database.createTenantDatabaseProvider({ connectionManager, modelRegistry });
      const auth = config.auth || createAuthStorage ? {
        config: config.auth,
        storage: (createAuthStorage ?? bindAuth)({
          database, masterConnection, master, provider, masterName: config.mongoDbName, registrationPolicy,
        }),
      } : undefined;
      return buildContainer({
        auth,
        master, provider, masterName: config.mongoDbName,
      });
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'AUTH_CONFIGURATION_ERROR') throw error;
      throw new Error('Tenant container initialization failed');
    }
  }

  async function closeConnections() {
    const results = await Promise.allSettled([
      Promise.resolve().then(() => provider?.closeAll()),
      Promise.resolve().then(() => database.closeMasterDatabase()),
    ]);
    if (results.some((result) => result.status === 'rejected')) {
      throw new Error('Database cleanup failed');
    }
  }

  return {
    connectDatabase,
    getDatabaseConnection: database.getMasterConnection,
    buildContainer: createContainer,
    stopAcceptingTenantConnections() {
      if (!draining) {
        draining = true;
        // Godson's provider supports draining. Rojin's current release only has closeAll.
        provider?.stopAcceptingNewConnections?.();
      }
    },
    closeDatabase: () => (closing ??= closeConnections()),
  };
}

module.exports = { createDatabaseHooks };
