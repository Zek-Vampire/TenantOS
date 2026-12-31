'use strict';

// Express integration adapter for the Week 1 tenant registry.
//
// It composes:
//   official database package (Rojin): database/src/index.js
//     -> createMasterDatabaseProvider({ masterConnection })
//     -> tenantRepository, tenantBrandingRepository
//     -> createTenantConnectionManager, createTenantAuthModelRegistry, createTenantDatabaseProvider
//     -> RBAC repository factories (createRoleRepository, createPermissionRepository,
//        createRolePermissionRepository, createMembershipRepository)
//   tenant business services (Siddharth): backend/src/services.js
//     -> createServices({ tenantRepository, brandingRepository, rbacRepositoryProvider })
//     -> tenantService.getActiveTenant(slug), permissionService.evaluate(...), roleService
//
// The official modules are required lazily inside the loader functions. Importing
// this module in an incomplete checkout does not import missing files. Tests and
// the server lifecycle can inject both modules explicitly.
//
// Express code receives only a frozen container with wrapped services. The
// provider, repository and any `_internal.database` fields stay inside this
// adapter.

const path = require('node:path');
const { validateAuthConfig } = require('../config/runtime');
const { ServiceError } = require('../utils/service-error');
const { createRbacRepositoryProvider } = require('../modules/rbac/repositories');

const BILLING_ENV_KEYS = Object.freeze([
  'BILLING_ENABLED',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_PRICE_ID',
  'STRIPE_PORTAL_RETURN_URL',
  'BILLING_SYNC_INTERVAL_MS',
  'BILLING_MODE',
]);

function hasBillingEnv(env) {
  return BILLING_ENV_KEYS.some(key => typeof env[key] === 'string' && env[key].trim().length > 0);
}

const OFFICIAL_DATABASE_RELATIVE_PATH = 'database/src/index.js';
const OFFICIAL_DATABASE_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  'database',
  'src',
  'index.js'
);

const TENANT_SERVICES_RELATIVE_PATH = 'backend/src/services.js';
const TENANT_SERVICES_PATH = path.resolve(__dirname, '..', 'services.js');

const AUTH_STORAGE_RELATIVE_PATH = 'backend/src/modules/auth/storage-adapter.js';
const AUTH_STORAGE_PATH = path.resolve(__dirname, '..', 'modules', 'auth', 'storage-adapter.js');

const IDENTITY_FIELDS = Object.freeze(['id', 'slug', 'name', 'status']);
const ACTIVE_STATUS = 'active';

// Billing persistence policy defaults. Values match M2's verified test fixture
// and M4's accepted ranges: leaseDurationMs 1000-3600000, maxAttempts 1-100,
// baseRetryDelayMs/maxRetryDelayMs 1-86400000, maxClockSkewMs 1-30000.
const BILLING_WEBHOOK_POLICY = Object.freeze({
  leaseDurationMs: 60000,
  maxAttempts: 5,
  baseRetryDelayMs: 1000,
  maxRetryDelayMs: 10000,
});
const BILLING_MAX_CLOCK_SKEW_MS = 30000;

const INTEGRATION_CONTRACT = Object.freeze({
  officialDatabasePackage: Object.freeze({
    path: OFFICIAL_DATABASE_RELATIVE_PATH,
    exports: Object.freeze([
      'connectMasterDatabase',
      'getMasterConnection',
      'closeMasterDatabase',
      'createMasterDatabaseProvider',
    ]),
    providerCall: 'createMasterDatabaseProvider({ masterConnection })',
    providerFields: Object.freeze(['tenantRepository', 'tenantBrandingRepository']),
  }),
  tenantServicesModule: Object.freeze({
    path: TENANT_SERVICES_RELATIVE_PATH,
    exports: Object.freeze(['createServices']),
    compositionCall: 'createServices({ tenantRepository, brandingRepository })',
    serviceMethod: 'tenantService.getActiveTenant(slug)',
  }),
  authentication: Object.freeze({
    storageAdapterModule: Object.freeze({
      path: AUTH_STORAGE_RELATIVE_PATH,
      exports: Object.freeze(['createAuthStorage']),
      compositionCall: 'createAuthStorage({ database, master, provider, masterName, registrationPolicy })',
    }),
    serviceComposition: Object.freeze({
      path: TENANT_SERVICES_RELATIVE_PATH,
      compositionCall: 'createServices(repositories, { storage, config: authConfig })',
      serviceMethod: 'authService.authenticateAccessToken(credentials)',
    }),
  }),
});

const configurationError = (message, cause) =>
  new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message,
    statusCode: 500,
    publicMessage: 'Tenant registry integration is unavailable',
    cause,
  });

const invalidRecordError = (message) =>
  new ServiceError({
    code: 'INVALID_TENANT_RECORD',
    message,
    statusCode: 500,
    publicMessage: 'Tenant record is malformed',
  });

const inactiveError = () =>
  new ServiceError({
    code: 'TENANT_INACTIVE',
    message: 'Tenant is not active',
    statusCode: 403,
    publicMessage: 'Tenant is not active',
  });

const applicationConfigurationError = (message, cause) =>
  new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message,
    statusCode: 500,
    publicMessage: 'Application services are unavailable',
    cause,
  });

const authConfigurationError = (message, cause) =>
  new ServiceError({
    code: 'AUTH_CONFIGURATION_ERROR',
    message,
    statusCode: 500,
    publicMessage: 'Authentication unavailable',
    cause,
  });

const requireModule = (absolutePath, relativePath) => {
  try {
    return require(absolutePath);
  } catch (error) {
    throw configurationError(
      `Required integration module ${relativePath} could not be loaded`,
      error
    );
  }
};

function validateDatabasePackage(databasePackage) {
  if (!databasePackage || typeof databasePackage !== 'object') {
    throw configurationError('Official database package did not export an object');
  }

  if (typeof databasePackage.createMasterDatabaseProvider !== 'function') {
    throw configurationError(
      `Official database package (${OFFICIAL_DATABASE_RELATIVE_PATH}) must export createMasterDatabaseProvider`
    );
  }

  return databasePackage;
}

function validateTenantServicesModule(servicesModule) {
  if (!servicesModule || typeof servicesModule !== 'object') {
    throw configurationError('Tenant services module did not export an object');
  }

  if (typeof servicesModule.createServices !== 'function') {
    throw configurationError(
      `Tenant services module (${TENANT_SERVICES_RELATIVE_PATH}) must export createServices`
    );
  }

  return servicesModule;
}

function validateApplicationDatabasePackage(databasePackage) {
  if (!databasePackage || typeof databasePackage !== 'object') {
    throw applicationConfigurationError('Official database package did not export an object');
  }

  for (const name of [
    'createMasterDatabaseProvider',
    'createTenantAuthModelRegistry',
    'createTenantConnectionManager',
    'createTenantDatabaseProvider',
  ]) {
    if (typeof databasePackage[name] !== 'function') {
      throw applicationConfigurationError(
        `Official database package (${OFFICIAL_DATABASE_RELATIVE_PATH}) must export ${name}`
      );
    }
  }

  return databasePackage;
}

/**
 * Loads the official database package lazily. Missing files produce a
 * controlled ServiceError instead of a silent or partial import.
 *
 * @returns {object} the official database package exports
 */
function loadOfficialDatabasePackage() {
  const databasePackage = requireModule(OFFICIAL_DATABASE_PATH, OFFICIAL_DATABASE_RELATIVE_PATH);
  return validateDatabasePackage(databasePackage);
}

/**
 * Loads Siddharth's service composition module lazily.
 *
 * @returns {object} the backend services module exports
 */
function loadTenantServicesModule() {
  const servicesModule = requireModule(TENANT_SERVICES_PATH, TENANT_SERVICES_RELATIVE_PATH);
  return validateTenantServicesModule(servicesModule);
}

/**
 * Binds the official database package's lifecycle functions. No connection is
 * created here; the functions keep the package's single master connection.
 *
 * @param {{ databasePackage?: object }} [options]
 * @returns {{ connectDatabase: Function, getDatabaseConnection: Function, closeDatabase: Function }}
 */
function createOfficialDatabaseLifecycle({ databasePackage } = {}) {
  const pkg = databasePackage === undefined ? loadOfficialDatabasePackage() : databasePackage;

  if (!pkg || typeof pkg !== 'object') {
    throw configurationError('Official database package did not export an object');
  }

  for (const name of [
    'connectMasterDatabase',
    'getMasterConnection',
    'closeMasterDatabase',
  ]) {
    if (typeof pkg[name] !== 'function') {
      throw configurationError(
        `Official database package (${OFFICIAL_DATABASE_RELATIVE_PATH}) must export ${name}`
      );
    }
  }

  return Object.freeze({
    connectDatabase: (options) => pkg.connectMasterDatabase(options),
    getDatabaseConnection: () => pkg.getMasterConnection(),
    closeDatabase: () => pkg.closeMasterDatabase(),
  });
}

const connectOfficialMasterDatabase = (options) =>
  createOfficialDatabaseLifecycle().connectDatabase(options);
const getOfficialMasterConnection = () =>
  createOfficialDatabaseLifecycle().getDatabaseConnection();
const closeOfficialMasterDatabase = () =>
  createOfficialDatabaseLifecycle().closeDatabase();

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * Validates a tenant record and returns the verified identity fields as a
 * frozen object. Private fields such as `_internal` are dropped.
 *
 * @param {unknown} record
 * @param {string} requestedSlug
 * @returns {Readonly<{ id: string, slug: string, name: string, status: string, frontendOrigin?: string }>}
 */
function validateAndFreezeTenantIdentity(record, requestedSlug) {
  if (record === null || record === undefined || typeof record !== 'object' || Array.isArray(record)) {
    throw invalidRecordError('Tenant record is malformed');
  }

  for (const field of IDENTITY_FIELDS) {
    if (!hasOwn(record, field)) {
      throw invalidRecordError(`Tenant record missing required field: ${field}`);
    }
  }

  const { id, slug, name, status } = record;

  if (typeof id !== 'string' || id.trim().length === 0) {
    throw invalidRecordError('Tenant record id must be a nonempty string');
  }

  if (typeof slug !== 'string' || slug.trim().length === 0) {
    throw invalidRecordError('Tenant record slug must be a nonempty string');
  }

  if (slug !== requestedSlug) {
    throw invalidRecordError('Tenant record slug does not match requested slug');
  }

  if (typeof name !== 'string' || name.trim().length === 0) {
    throw invalidRecordError('Tenant record name must be a nonempty string');
  }

  if (typeof status !== 'string' || status.trim().length === 0) {
    throw invalidRecordError('Tenant record status must be a nonempty string');
  }

  if (status !== ACTIVE_STATUS) {
    throw inactiveError();
  }

  // frontendOrigin is optional: a tenant may not have registered one yet.
  // When present, it must be a nonempty string. It is never accepted from the
  // request body — it comes only from the verified registry record.
  const frontendOrigin =
    typeof record.frontendOrigin === 'string' &&
    record.frontendOrigin.trim().length > 0
      ? record.frontendOrigin.trim()
      : undefined;

  return Object.freeze({
    id,
    slug,
    name,
    status,
    frontendOrigin,
  });
}

/**
 * Builds the Express tenant container from the official master provider and
 * Siddharth's tenant service.
 *
 * @param {object} [params]
 * @param {object} [params.masterConnection] - open master connection
 * @param {object} [params.databasePackage] - injectable official database module
 * @param {object} [params.servicesModule] - injectable services module
 * @returns {Readonly<{ tenantService: Readonly<{ getActiveTenant: Function }> }>}
 */
function createTenantRegistryContainer(params = {}) {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw configurationError('Container configuration is required');
  }

  const { masterConnection, databasePackage, servicesModule } = params;

  if (masterConnection === null || masterConnection === undefined) {
    throw configurationError('A master database connection is required');
  }

  const database = validateDatabasePackage(
    databasePackage === undefined ? loadOfficialDatabasePackage() : databasePackage
  );
  const services = validateTenantServicesModule(
    servicesModule === undefined ? loadTenantServicesModule() : servicesModule
  );

  let provider;
  try {
    provider = database.createMasterDatabaseProvider({ masterConnection });
  } catch (error) {
    throw configurationError('Official master database provider failed', error);
  }

  if (
    !provider ||
    typeof provider !== 'object' ||
    !provider.tenantRepository ||
    typeof provider.tenantRepository.findBySlug !== 'function'
  ) {
    throw configurationError(
      'Official master database provider must return tenantRepository.findBySlug(slug)'
    );
  }

  if (
    !provider.tenantBrandingRepository ||
    typeof provider.tenantBrandingRepository.findByTenantId !== 'function'
  ) {
    throw configurationError(
      'Official master database provider must return tenantBrandingRepository.findByTenantId(tenantId)'
    );
  }

  // createServices(repositories) always builds Siddharth's branding service,
  // which requires brandingRepository.findByTenantId(tenantId). The official
  // provider supplies it as tenantBrandingRepository.
  const repositories = {
    tenantRepository: provider.tenantRepository,
    brandingRepository: provider.tenantBrandingRepository,
  };

  let composed;
  try {
    composed = services.createServices(repositories);
  } catch (error) {
    throw configurationError('Tenant service composition failed', error);
  }

  const underlyingService = composed && composed.tenantService;
  if (!underlyingService || typeof underlyingService.getActiveTenant !== 'function') {
    throw configurationError('Tenant service must expose getActiveTenant(slug)');
  }

  const tenantService = Object.freeze({
    async getActiveTenant(slug) {
      const record = await underlyingService.getActiveTenant(slug);
      return validateAndFreezeTenantIdentity(record, slug);
    },
    async updateFrontendOrigin({ tenantId, frontendOrigin }) {
      return underlyingService.updateFrontendOrigin({ tenantId, frontendOrigin });
    },
  });

  return Object.freeze({ tenantService });
}

function loadAuthStorageModule() {
  const module = requireModule(AUTH_STORAGE_PATH, AUTH_STORAGE_RELATIVE_PATH);
  if (!module || typeof module.createAuthStorage !== 'function') {
    throw authConfigurationError(
      `Authentication storage adapter (${AUTH_STORAGE_RELATIVE_PATH}) must export createAuthStorage`
    );
  }
  return module;
}

async function buildApplicationContainer(params, onProviderCreated) {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw applicationConfigurationError('Container configuration is required');
  }

  const {
    masterConnection,
    uri,
    databasePackage,
    servicesModule,
    authConfig,
    createAuthStorage: injectedCreateAuthStorage,
    masterName,
    registrationPolicy,
    requireAuth = false,
  } = params;

  if (masterConnection === null || masterConnection === undefined) {
    throw applicationConfigurationError('A master database connection is required');
  }

  if (typeof uri !== 'string' || !uri.trim()) {
    throw applicationConfigurationError('A MongoDB URI is required for tenant connections');
  }

  const database = validateApplicationDatabasePackage(
    databasePackage === undefined ? loadOfficialDatabasePackage() : databasePackage
  );
  const services = validateTenantServicesModule(
    servicesModule === undefined ? loadTenantServicesModule() : servicesModule
  );

  if (requireAuth && authConfig === undefined) {
    throw authConfigurationError('Authentication configuration is required');
  }

  if (authConfig !== undefined) {
    try {
      validateAuthConfig(authConfig);
    } catch (error) {
      throw authConfigurationError('Authentication configuration is invalid', error);
    }
  }

  let master;
  try {
    master = database.createMasterDatabaseProvider({ masterConnection });
  } catch (error) {
    throw applicationConfigurationError('Official master database provider failed', error);
  }

  if (
    !master ||
    typeof master !== 'object' ||
    !master.tenantRepository ||
    typeof master.tenantRepository.findBySlug !== 'function'
  ) {
    throw applicationConfigurationError(
      'Official master database provider must return tenantRepository.findBySlug(slug)'
    );
  }

  if (
    !master.tenantBrandingRepository ||
    typeof master.tenantBrandingRepository.findByTenantId !== 'function'
  ) {
    throw applicationConfigurationError(
      'Official master database provider must return tenantBrandingRepository.findByTenantId(tenantId)'
    );
  }

  let provider;
  try {
    const authRegistry = database.createTenantAuthModelRegistry();
    if (!authRegistry || typeof authRegistry.getModels !== 'function') {
      throw new Error('Tenant auth model registry must expose getModels(connection)');
    }

    // Compose billing tenant models additively onto the auth/RBAC registry so
    // that provider.getTenantModels(tenant) exposes both existing and billing
    // models. No existing model registration is replaced or lost.
    const modelRegistry = database.createBillingTenantModelRegistry({ existingRegistry: authRegistry });
    if (!modelRegistry || typeof modelRegistry.getModels !== 'function') {
      throw new Error('Composite tenant model registry must expose getModels(connection)');
    }

    const connectionManager = database.createTenantConnectionManager({ uri });
    provider = database.createTenantDatabaseProvider({ connectionManager, modelRegistry });
  } catch (error) {
    throw applicationConfigurationError('Tenant database provider initialization failed', error);
  }

  if (
    !provider ||
    typeof provider !== 'object' ||
    typeof provider.getTenantModels !== 'function' ||
    typeof provider.stopAcceptingNewConnections !== 'function' ||
    typeof provider.closeAll !== 'function'
  ) {
    throw applicationConfigurationError(
      'Official tenant database provider must expose getTenantModels(tenant), stopAcceptingNewConnections() and closeAll()'
    );
  }

  if (typeof onProviderCreated === 'function') {
    onProviderCreated(provider);
  }

  // The RBAC repository provider scopes every repository call to the verified
  // tenant ID. It is built from M4's exported repository factories and the
  // shared tenant connection manager / model provider already in use.
  // When the database package omits the RBAC factories the container is built
  // without permissionService/roleService (standalone, fail-closed mode).
  let rbacRepositoryProvider;
  const hasRbacFactories = [
    'createRoleRepository',
    'createPermissionRepository',
    'createRolePermissionRepository',
    'createMembershipRepository',
  ].every(name => typeof database[name] === 'function');

  if (hasRbacFactories) {
    try {
      rbacRepositoryProvider = createRbacRepositoryProvider({
        database,
        master,
        provider,
        masterName,
      });
    } catch (error) {
      throw applicationConfigurationError('RBAC repository provider initialization failed', error);
    }
  }

  let auth;
  if (authConfig !== undefined) {
    let storage;
    try {
      const storageModule = injectedCreateAuthStorage
        ? null
        : loadAuthStorageModule();
      const createAuthStorage = injectedCreateAuthStorage || storageModule.createAuthStorage;
      storage = createAuthStorage({
        database,
        masterConnection,
        master,
        provider,
        masterName,
        registrationPolicy,
      });
    } catch (error) {
      throw authConfigurationError('Authentication storage initialization failed', error);
    }

    if (!storage || typeof storage !== 'object' || Array.isArray(storage)) {
      throw authConfigurationError('Authentication storage adapter must return an object');
    }

    auth = { storage, config: authConfig };
  }

  const repositories = {
    tenantRepository: master.tenantRepository,
    brandingRepository: master.tenantBrandingRepository,
    rbacRepositoryProvider,
  };

  let composed;
  try {
    composed = auth
      ? services.createServices(repositories, auth)
      : services.createServices(repositories);
  } catch (error) {
    if (auth && error instanceof ServiceError && error.code === 'AUTH_CONFIGURATION_ERROR') {
      throw authConfigurationError('Authentication service composition failed', error);
    }
    throw applicationConfigurationError('Application service composition failed', error);
  }

  const underlyingService = composed && composed.tenantService;
  if (!underlyingService || typeof underlyingService.getActiveTenant !== 'function') {
    throw applicationConfigurationError('Tenant service must expose getActiveTenant(slug)');
  }

  const tenantService = Object.freeze({
    async getActiveTenant(slug) {
      const record = await underlyingService.getActiveTenant(slug);
      return validateAndFreezeTenantIdentity(record, slug);
    },
    async updateFrontendOrigin({ tenantId, frontendOrigin }) {
      return underlyingService.updateFrontendOrigin({ tenantId, frontendOrigin });
    },
  });

  async function getTenantModels(tenantId) {
    if (typeof tenantId !== 'string' || !tenantId.trim()) {
      throw new ServiceError({
        code: 'INVALID_TENANT_ID',
        message: 'A valid tenant ID is required',
        statusCode: 400,
        publicMessage: 'Invalid tenant ID',
      });
    }

    const record = await master.tenantRepository.findById({ tenantId });
    if (!record) {
      throw new ServiceError({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant not found',
        statusCode: 404,
        publicMessage: 'Tenant not found',
      });
    }

    if (record.status !== 'active') {
      throw new ServiceError({
        code: 'TENANT_INACTIVE',
        message: 'Tenant is not active',
        statusCode: 403,
        publicMessage: 'Tenant is not active',
      });
    }

    if (
      !record._internal ||
      typeof record._internal.database !== 'string' ||
      !record._internal.database.trim()
    ) {
      throw new ServiceError({
        code: 'TENANT_DATABASE_NOT_ASSIGNED',
        message: 'Tenant has no database assigned',
        statusCode: 403,
        publicMessage: 'Tenant database is not assigned',
      });
    }

    return provider.getTenantModels(record);
  }

  // ---- Billing persistence initialization (Member 2 + Member 4) ----
  // Billing is opt-in: if no billing configuration is present, the container is
  // built without billing services and existing routes fail safely (503).
  // Initialization happens after services composition so that
  // composed.permissionService is available.
  let billingLifecycle = null;
  let billingConfig;
  let createBillingFn;

  if (hasBillingEnv(process.env)) {
    // Lazy-load the M2 billing module only when billing env vars are present.
    // This keeps billing-disabled startup working even if the `stripe` package
    // is not installed (Member 2-owned source requires it at module load time).
    const billingModule = require('../modules/billing');
    const { createBilling, loadBillingConfig } = billingModule;
    createBillingFn = createBilling;

    // loadBillingConfig throws BILLING_CONFIGURATION_ERROR for partial or
    // invalid configuration. Do not catch it: the error must propagate so the
    // application cannot report successful readiness with a broken billing
    // setup. Billing is never silently disabled when configuration is present.
    billingConfig = loadBillingConfig(process.env);
  }

  let billingRuntime;
  if (billingConfig !== undefined) {
    try {
      const persistence = database.createBillingPersistence({
        masterConnection,
        livemode: billingConfig.live,
        webhookPolicy: BILLING_WEBHOOK_POLICY,
        maxClockSkewMs: BILLING_MAX_CLOCK_SKEW_MS,
      });

      // Initialize master billing indexes before the billing runtime becomes
      // available. Index initialization failure must prevent billing exposure.
      await persistence.initializeIndexes();

      // Attach persistence to master before creating the billing store.
      // M2's createBillingStore requires master.billingPersistence to be set.
      master.billingPersistence = persistence;

      const store = database.createBillingStore({
        masterConnection,
        master,
        provider,
      });

      // Trusted tenant resolver: returns only { id, status }. Never exposes
      // _internal database metadata. Rejects missing tenants via null return
      // (M2's verifyTenant converts null to BILLING_FORBIDDEN). Database errors
      // propagate from findById rather than being silently swallowed.
      const resolveTenant = async (tenantId) => {
        const record = await master.tenantRepository.findById({ tenantId });
        if (!record) return null;
        return { id: record.id, status: record.status };
      };

      billingRuntime = createBillingFn({
        config: billingConfig,
        store,
        resolveTenant,
        permissionService: composed.permissionService,
        webhookIdempotencyRepository: persistence.webhookIdempotencyRepository,
      });

      billingLifecycle = {
        start: billingRuntime.start,
        stop: billingRuntime.stop,
        runOnce: billingRuntime.runOnce,
      };
    } catch (error) {
      // Billing persistence or service construction failed after configuration
      // was valid. Do not silently disable billing: propagate the error so the
      // application cannot report successful readiness with a partially
      // initialized billing container.
      throw error;
    }
  }

  if (!auth) {
    const containerWithoutBilling = {
      tenantService,
      getTenantModels,
      permissionService: composed.permissionService,
      roleService: composed.roleService,
      initializeTenantRbac: composed.initializeTenantRbac,
    };

    if (billingConfig !== undefined && billingRuntime) {
      containerWithoutBilling.billingService = billingRuntime.services.billingService;
      containerWithoutBilling.stripeService = billingRuntime.services.stripeService;
      containerWithoutBilling.recordApiUsage = billingRuntime.services.recordApiUsage;
    }

    return {
      container: Object.freeze(containerWithoutBilling),
      billingLifecycle,
    };
  }

  const authService = composed && composed.authService;
  if (!authService || typeof authService.authenticateAccessToken !== 'function') {
    throw authConfigurationError(
      'Authentication service must expose authenticateAccessToken(credentials)'
    );
  }

  const containerWithBilling = {
    tenantService,
    authService,
    getTenantModels,
    permissionService: composed.permissionService,
    roleService: composed.roleService,
    initializeTenantRbac: composed.initializeTenantRbac,
  };

  if (billingConfig !== undefined && billingRuntime) {
    containerWithBilling.billingService = billingRuntime.services.billingService;
    containerWithBilling.stripeService = billingRuntime.services.stripeService;
    containerWithBilling.recordApiUsage = billingRuntime.services.recordApiUsage;
  }

  return {
    container: Object.freeze(containerWithBilling),
    billingLifecycle,
  };
}

/**
 * Builds the frozen application runtime container from the official database
 * package, Siddharth's service composition, and the authentication storage
 * adapter. The container exposes only tenantService and, when authentication
 * is configured, authService. Providers, repositories, connections and
 * credentials stay inside this module.
 */
async function createApplicationContainer(params = {}) {
  const result = await buildApplicationContainer(params);
  return result.container;
}

/**
 * Builds lifecycle hooks for the existing Godson server. The master connection
 * is created by connectDatabase; buildContainer then creates the providers and
 * container. Tenant connections close before the master connection.
 */
function createRuntimeIntegrationLifecycle(params = {}) {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw applicationConfigurationError('Runtime integration configuration is required');
  }

  const {
    appConfig,
    databasePackage,
    servicesModule,
    createAuthStorage,
    registrationPolicy,
  } = params;

  if (!appConfig || typeof appConfig !== 'object' || Array.isArray(appConfig)) {
    throw applicationConfigurationError('Runtime application configuration is required');
  }

  let loadedDatabase = null;
  let provider = null;
  let containerBuilt = false;
  let closing = false;
  let tenantConnectionsStopped = false;
  let billingLifecycle = null;

  const getDatabase = () => {
    if (!loadedDatabase) {
      loadedDatabase = validateApplicationDatabasePackage(
        databasePackage === undefined ? loadOfficialDatabasePackage() : databasePackage
      );
    }
    return loadedDatabase;
  };

  return Object.freeze({
    connectDatabase(options) {
      return getDatabase().connectMasterDatabase(options);
    },

    getDatabaseConnection() {
      return getDatabase().getMasterConnection();
    },

    async buildContainer({ masterConnection } = {}) {
      if (closing || containerBuilt || provider) {
        throw applicationConfigurationError('Runtime container initialization is unavailable');
      }

      const result = await buildApplicationContainer(
        {
          masterConnection,
          uri: appConfig.mongoUri,
          databasePackage: getDatabase(),
          servicesModule,
          authConfig: appConfig.auth,
          createAuthStorage,
          masterName: appConfig.mongoDbName,
          registrationPolicy,
          requireAuth: appConfig.isProduction === true,
        },
        (createdProvider) => {
          provider = createdProvider;
        }
      );

      const { container, billingLifecycle: lifecycle } = result;
      billingLifecycle = lifecycle;

      containerBuilt = true;
      return container;
    },

    getBillingLifecycle() {
      return billingLifecycle;
    },

    stopAcceptingTenantConnections() {
      // Called at the start of shutdown. Block future container creation and
      // tell the tenant provider to refuse new tenant connections.
      closing = true;
      if (!provider || tenantConnectionsStopped) {
        return;
      }
      provider.stopAcceptingNewConnections();
      tenantConnectionsStopped = true;
    },

    async closeTenantConnections() {
      closing = true;
      const current = provider;
      provider = null;
      if (!current) {
        return;
      }
      try {
        if (!tenantConnectionsStopped) {
          current.stopAcceptingNewConnections();
          tenantConnectionsStopped = true;
        }
      } finally {
        await current.closeAll();
      }
    },

    closeDatabase() {
      return getDatabase().closeMasterDatabase();
    },
  });
}

module.exports = {
  INTEGRATION_CONTRACT,
  createOfficialDatabaseLifecycle,
  createTenantRegistryContainer,
  createApplicationContainer,
  createRuntimeIntegrationLifecycle,
  connectOfficialMasterDatabase,
  getOfficialMasterConnection,
  closeOfficialMasterDatabase,
  loadOfficialDatabasePackage,
  loadTenantServicesModule,
};
