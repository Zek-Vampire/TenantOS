'use strict';

const { createServices } = require('./services');
const { hasFields } = require('./modules/auth/validation');
const { isSerializedOrigin } = require('./modules/tenant/frontend-origin');
const { buildPublicTenantContext, validateSlug, validateOriginUpdate } = require('./modules/tenant/tenant.service');
const { ServiceError } = require('./utils/service-error');
const { createBilling } = require('./modules/billing');
const { createAuthStorage: bindAuth, resolveTenantAssignment } = require('./modules/auth/storage-adapter');
const { runtimeRbacProvider } = require('./modules/rbac/repositories');
const { isDatabaseName } = require('./config/runtime');

function invalidTenant() {
  return new ServiceError({
    code: 'INVALID_TENANT_RECORD',
    message: 'Invalid tenant assignment',
    publicMessage: 'Tenant configuration is unavailable',
    statusCode: 500,
  });
}

function buildContainer({ master, provider, masterName, auth, normalizeFrontendOrigin, isDevelopment,
  rbacRepositoryProvider, composeBilling }) {
  const {
    tenantRepository,
    tenantBrandingRepository: brandingRepository,
  } = master;
  const services = createServices({
    tenantRepository,
    normalizeFrontendOrigin,
    isDevelopment,
    brandingRepository,
    rbacRepositoryProvider,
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
    async resolveOriginSlug(tenantId) {
      if (typeof tenantId !== 'string' || !/^[a-f0-9]{24}$/.test(tenantId)) throw invalidTenant();
      let row;
      try {
        // The repository ID projection omits slug. Read only the binding
        // from the same master provider, never a client header or body.
        row = await master.Tenant.findById(tenantId).select('_id slug').lean();
      } catch {
        throw new ServiceError({ code: 'TENANT_REPOSITORY_FAILURE', statusCode: 503,
          message: 'Tenant lookup failed', publicMessage: 'Unable to update tenant' });
      }
      if (String(row?._id) !== tenantId || !Object.hasOwn(row, 'slug')) throw invalidTenant();
      return row.slug;
    },
    allowsBrowserOrigin: services.tenantService.allowsBrowserOrigin,
    updateFrontendOrigin: services.tenantService.updateFrontendOrigin,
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
    ...composeBilling(services.permissionService),
    ...(services.authService && { authService: services.authService }),
    ...(services.permissionService && {
      permissionService: services.permissionService,
      roleService: services.roleService,
    }),
  });
}

// Supply these hooks to Member 1's createServerLifecycle. The listener,
// readiness transitions and HTTP drain stay under that lifecycle's control.
function createDatabaseHooks(database, config, modelDefinitions = [], createAuthStorage, registrationPolicy,
  rbacRepositoryProvider, billingDependencies = {}) {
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
  let connecting;
  let tenantClose;
  let masterClose;
  let manager;
  let draining = false;
  let billing;
  let billingClose;

  function connectDatabase() {
    if (draining) return Promise.reject(new Error('Database shutting down'));
    return connecting ??= Promise.resolve().then(async () => {
      if (draining) throw new Error('Database shutting down');
      try {
        await database.connectMasterDatabase({ uri: config.mongoUri, dbName: config.mongoDbName });
      } catch {
        throw new Error('Master database connection failed');
      }
    });
  }

  function createContainer({ masterConnection }) {
    if (draining || manager || provider) throw new Error('Tenant container initialization is unavailable');
    try {
      const master = database.createMasterDatabaseProvider({ masterConnection });
      if (config.isProduction && !config.auth) {
        throw new ServiceError({ code: 'AUTH_CONFIGURATION_ERROR', message: 'Missing auth settings',
          publicMessage: 'Authentication unavailable' });
      }
      const modelRegistry = database.createTenantModelRegistry({ modelDefinitions: definitions });
      manager = database.createTenantConnectionManager({ uri: config.mongoUri });
      const raw = database.createTenantDatabaseProvider({ connectionManager: manager, modelRegistry });
      provider = {
        ...raw,
        async getTenantModels(record) {
          if (draining) throw new Error('Tenant connections draining');
          return raw.getTenantModels(record);
        },
      };
      const auth = config.auth || createAuthStorage ? {
        config: config.auth,
        storage: (createAuthStorage ?? bindAuth)({
          database, masterConnection, master, provider, masterName: config.mongoDbName, registrationPolicy,
        }),
      } : undefined;
      const repositories = runtimeRbacProvider({
        database, master, provider: typeof raw?.getTenantModels === 'function' ? provider : undefined,
        masterName: config.mongoDbName, isDraining: () => draining,
      }, definitions, config.isProduction, rbacRepositoryProvider);
      const container = buildContainer({
        composeBilling(permissionService) {
          if (!config.billing) return {};
          const store = billingDependencies.store ?? database.createBillingStore?.({ masterConnection, master, provider });
          billing = createBilling({
            config: config.billing, store, permissionService, stripe: billingDependencies.stripe,
            resolveTenant: tenantId => resolveTenantAssignment({ master, masterName: config.mongoDbName }, tenantId),
          });
          return billing.services;
        },
        rbacRepositoryProvider: repositories && (scope => {
          if (draining) throw new Error('Tenant connections draining');
          return repositories(scope);
        }),
        auth, normalizeFrontendOrigin: database.normalizeFrontendOrigin, isDevelopment: config.isDevelopment,
        master, provider, masterName: config.mongoDbName,
      });
      billing?.start();
      return container;
    } catch (error) {
      if (error instanceof ServiceError &&
          ['AUTH_CONFIGURATION_ERROR', 'RBAC_CONFIGURATION_ERROR', 'BILLING_CONFIGURATION_ERROR'].includes(error.code)) throw error;
      throw new Error('Tenant container initialization failed');
    }
  }

  // Option C: keep both successful and failed outcomes for this process.
  const failures = new Set();
  function stopAcceptingTenantConnections() {
    if (draining) return;
    draining = true;
    billingClose = billing?.stop();
    try {
      (provider ?? manager)?.stopAcceptingNewConnections?.();
    } catch {
      failures.add('drain');
      throw new Error('Tenant drain failed');
    }
  }

  function closeTenantConnections() {
    if (!draining) {
      try { stopAcceptingTenantConnections(); } catch { /* Recorded above. Still close both pools. */ }
    }
    return tenantClose ??= Promise.resolve().then(async () => {
      await billingClose;
      if (provider) await provider.closeAll();
      else await manager?.closeAllTenantConnections?.();
    }).catch(() => {
      failures.add('tenant');
      throw new Error('Tenant database cleanup failed');
    });
  }

  function closeDatabase() {
    draining = true;
    billingClose ??= billing?.stop();
    return masterClose ??= Promise.resolve().then(async () => {
      await Promise.allSettled([billingClose, tenantClose, connecting]);
      await database.closeMasterDatabase();
    }).catch(() => {
      failures.add('master');
      throw new Error('Master database cleanup failed');
    });
  }

  return {
    getCleanupFailures: () => [...failures],
    connectDatabase,
    getDatabaseConnection: database.getMasterConnection,
    buildContainer: createContainer,
    stopAcceptingTenantConnections,
    closeTenantConnections,
    closeDatabase,
  };
}

// Godson supplies the registry ID. Resolve the slug privately, then the service
// rechecks the active slug-to-ID binding immediately before the write.
function createTenantIntegration({ tenantService } = {}) {
  if (typeof tenantService?.updateFrontendOrigin !== 'function') {
    throw new ServiceError({ code: 'SERVICE_CONFIGURATION_ERROR', message: 'Missing origin service' });
  }
  return Object.freeze({
    async updateFrontendOrigin(input) {
      let { tenantId, slug, frontendOrigin } = validateOriginUpdate(input);
      if (slug === undefined && typeof tenantService.resolveOriginSlug === 'function') {
        slug = await tenantService.resolveOriginSlug(tenantId);
      }
      if (slug === undefined) {
        throw new ServiceError({ code: 'FORBIDDEN', statusCode: 403,
          message: 'Verified tenant required', publicMessage: 'Forbidden' });
      }
      validateSlug(slug);
      const record = await tenantService.updateFrontendOrigin({ tenantId, slug, frontendOrigin });
      if (!hasFields(record, ['slug', 'name', 'status', 'frontendOrigin'], ['id']) ||
          record.slug !== slug || record.status !== 'active' ||
          (Object.hasOwn(record, 'id') && record.id !== tenantId) ||
          typeof record.name !== 'string' || !record.name.trim() ||
          (frontendOrigin === null ? record.frontendOrigin !== null :
            !isSerializedOrigin(record.frontendOrigin) || record.frontendOrigin !== URL.parse(frontendOrigin)?.origin)) {
        throw invalidTenant();
      }
      return { ...buildPublicTenantContext(record), frontendOrigin: record.frontendOrigin };
    },
  });
}

module.exports = { createDatabaseHooks, createTenantIntegration };
