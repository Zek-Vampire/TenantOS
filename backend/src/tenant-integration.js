'use strict';

const { createServices } = require('./services');
const { ServiceError } = require('./utils/service-error');
const { isDatabaseName } = require('./config/runtime');

function invalidTenant() {
  return new ServiceError({
    code: 'INVALID_TENANT_RECORD',
    message: 'Invalid tenant assignment',
    publicMessage: 'Tenant configuration is unavailable',
    statusCode: 500,
  });
}

function buildContainer({ database, masterConnection, provider, masterName }) {
  const {
    tenantRepository: repository,
    tenantBrandingRepository: brandingRepository,
  } = database.createMasterDatabaseProvider({ masterConnection });
  if (typeof repository?.findBySlug !== 'function') {
    throw new Error('Missing tenant repository');
  }

  // The Mongo repository stringifies _id, including missing values.
  // Its Tenant schema uses Mongoose's default ObjectId.
  const tenantRepository = {
    async findBySlug(slug) {
      const record = await repository.findBySlug(slug);
      if (record !== null && (typeof record?.id !== 'string' || !/^[a-f0-9]{24}$/.test(record.id))) {
        throw invalidTenant();
      }
      return record;
    },
  };
  const services = createServices({ tenantRepository, brandingRepository });

  async function resolveTenantDatabase(slug) {
    const record = await services.tenantService.getActiveTenant(slug);
    const name = record._internal?.database;
    if (!Object.hasOwn(record, '_internal') || !isDatabaseName(name) ||
        !Object.hasOwn(record._internal, 'database') ||
        [masterName.toLowerCase(), 'admin', 'config', 'local'].includes(name.toLowerCase())) {
      throw invalidTenant();
    }

    const { id, name: tenantName, status } = record;
    const tenant = Object.freeze({ id, slug, name: tenantName, status });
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

  return Object.freeze({ ...services, resolveTenantDatabase });
}

// Supply these hooks to Member 1's createServerLifecycle. The listener,
// readiness transitions and HTTP drain stay under that lifecycle's control.
function createDatabaseHooks(database, config, modelDefinitions = []) {
  let provider;
  let closing;

  async function connectDatabase() {
    try {
      await database.connectMasterDatabase({ uri: config.mongoUri, dbName: config.mongoDbName });
    } catch {
      throw new Error('Master database connection failed');
    }
  }

  function createContainer({ masterConnection }) {
    if (closing || provider) throw new Error('Tenant container initialization is unavailable');
    try {
      const modelRegistry = database.createTenantModelRegistry({ modelDefinitions });
      const connectionManager = database.createTenantConnectionManager({ uri: config.mongoUri });
      provider = database.createTenantDatabaseProvider({ connectionManager, modelRegistry });
      return buildContainer({
        database, masterConnection, provider, masterName: config.mongoDbName,
      });
    } catch {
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
    closeDatabase: () => (closing ??= closeConnections()),
  };
}

module.exports = { createDatabaseHooks };
