'use strict';

// Tenant dependency-injection container.
//
// It connects four existing pieces and nothing else:
//   master Mongoose connection -> Tenant model -> repository -> service
//
// Rules this module keeps:
// - It never connects to MongoDB. The caller supplies a ready connection.
// - It reads no environment variables and no .env file.
// - It does not start, import or touch the Express app or the HTTP server.
// - It never closes the master connection. The caller owns its lifecycle.
// - Importing this module opens no connection, so it is safe to import when
//   MongoDB is unavailable.

const { createTenantModel } = require('../../models/tenant.model');
const { createTenantRepository } = require('../../repositories/tenant.repository');
const { createTenantService } = require('./tenant.service');
const { ServiceError } = require('../../utils/service-error');

const configurationError = (message) =>
  new ServiceError({
    code: 'SERVICE_CONFIGURATION_ERROR',
    message,
    statusCode: 500,
    publicMessage: message,
  });

// A Mongoose connection can create a model without a live socket, so an open
// socket is not required here. Only the interface that the model factory uses
// is checked. A missing database shows up later as a rejected query, which the
// service reports as TENANT_REPOSITORY_FAILURE (503).
const isUsableConnection = (connection) =>
  Boolean(connection) &&
  typeof connection === 'object' &&
  typeof connection.model === 'function' &&
  connection.models !== null &&
  typeof connection.models === 'object';

/**
 * Builds the tenant service for one master database connection.
 *
 * @param {object} params
 * @param {object} params.masterConnection - an existing Mongoose connection
 * @returns {{ tenantService: object, tenantRepository: object }} a frozen container
 */
function createTenantContainer(params) {
  if (params === null || params === undefined || typeof params !== 'object' || Array.isArray(params)) {
    throw configurationError('Container configuration is required');
  }

  const { masterConnection } = params;

  if (masterConnection === null || masterConnection === undefined) {
    throw configurationError('A master database connection is required');
  }

  if (!isUsableConnection(masterConnection)) {
    throw configurationError('A valid master database connection is required');
  }

  // Construction errors are not swallowed: a broken schema, model, repository
  // or service must fail loudly at startup, not on the first request.
  const Tenant = createTenantModel(masterConnection);
  const tenantRepository = createTenantRepository({ Tenant });
  const tenantService = createTenantService({ tenantRepository });

  return Object.freeze({
    tenantService,
    tenantRepository,
  });
}

module.exports = {
  createTenantContainer,
};
