'use strict';

// Express integration adapter for the Week 1 tenant registry.
//
// It composes:
//   official database package (Rojin): database/src/index.js
//     -> createMasterDatabaseProvider({ masterConnection })
//     -> tenantRepository, tenantBrandingRepository
//   tenant business services (Siddharth): backend/src/services.js
//     -> createServices({ tenantRepository, brandingRepository })
//     -> tenantService.getActiveTenant(slug)
//
// The official modules are required lazily inside the loader functions. Importing
// this module in an incomplete checkout does not import missing files. Tests and
// the server lifecycle can inject both modules explicitly.
//
// Express code receives only a frozen container with a wrapped tenantService.
// The provider, repository and any `_internal.database` fields stay inside this
// adapter.

const path = require('node:path');
const { ServiceError } = require('../utils/service-error');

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

const IDENTITY_FIELDS = Object.freeze(['id', 'slug', 'name', 'status']);
const ACTIVE_STATUS = 'active';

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
  const pkg = databasePackage || loadOfficialDatabasePackage();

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
 * Validates a tenant record and returns exactly the four approved identity
 * fields as a frozen object. Private fields such as `_internal` are dropped.
 *
 * @param {unknown} record
 * @param {string} requestedSlug
 * @returns {Readonly<{ id: string, slug: string, name: string, status: string }>}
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

  return Object.freeze({
    id,
    slug,
    name,
    status,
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

  const database = validateDatabasePackage(databasePackage || loadOfficialDatabasePackage());
  const services = validateTenantServicesModule(servicesModule || loadTenantServicesModule());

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
  });

  return Object.freeze({ tenantService });
}

module.exports = {
  INTEGRATION_CONTRACT,
  createOfficialDatabaseLifecycle,
  createTenantRegistryContainer,
  connectOfficialMasterDatabase,
  getOfficialMasterConnection,
  closeOfficialMasterDatabase,
  loadOfficialDatabasePackage,
  loadTenantServicesModule,
};
