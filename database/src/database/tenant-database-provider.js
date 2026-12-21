'use strict';

const {
  SESSION_RETENTION_MS,
} = require('../models/session.model');

function createTenantDatabaseProvider({
  connectionManager,
  modelRegistry,
} = {}) {
  if (
    !connectionManager ||
    typeof connectionManager.getTenantConnection !== 'function' ||
    typeof connectionManager.closeTenantConnection !== 'function' ||
    typeof connectionManager.closeAllTenantConnections !== 'function' ||
    typeof connectionManager.stopAcceptingNewConnections !== 'function'
  ) {
    throw new TypeError('A valid tenant connection manager is required');
  }

  if (
    !modelRegistry ||
    typeof modelRegistry.getModels !== 'function'
  ) {
    throw new TypeError('A valid tenant model registry is required');
  }

  const indexInitializationPromises = new WeakMap();

  async function migrateSessionRetention(models) {
    const Session = models.Session;

    if (
      !Session ||
      typeof Session.updateMany !== 'function'
    ) {
      return;
    }

    await Session.updateMany(
      {
        retentionUntil: {
          $in: [null],
        },
        expiresAt: {
          $type: 'date',
        },
      },
      [
        {
          $set: {
            retentionUntil: {
              $dateAdd: {
                startDate: {
                  $cond: [
                    {
                      $eq: [
                        { $type: '$revokedAt' },
                        'date',
                      ],
                    },
                    '$revokedAt',
                    '$expiresAt',
                  ],
                },
                unit: 'millisecond',
                amount: SESSION_RETENTION_MS,
              },
            },
          },
        },
      ],
      {
        updatePipeline: true,
      }
    );
  }

  function initializeModelIndexes(connection, models) {
    const existingPromise =
      indexInitializationPromises.get(connection);

    if (existingPromise) {
      return existingPromise;
    }

    const initializationPromise = Promise.resolve()
      .then(async () => {
        await migrateSessionRetention(models);

        const modelList = Object.values(models);

        await Promise.all(
          modelList
            .filter(
              (model) =>
                model &&
                typeof model.createIndexes === 'function'
            )
            .map((model) => model.createIndexes())
        );
      })
      .catch((error) => {
        indexInitializationPromises.delete(connection);
        throw error;
      });

    indexInitializationPromises.set(
      connection,
      initializationPromise
    );

    return initializationPromise;
  }

  async function getModelsFromConnection(connection) {
    const models = modelRegistry.getModels(connection);

    await initializeModelIndexes(connection, models);

    return models;
  }

  async function getTenantModels(tenant) {
    const connection =
      await connectionManager.getTenantConnection(tenant);

    return getModelsFromConnection(connection);
  }

  async function getProvisioningTenantModels(tenant) {
    if (
      typeof connectionManager.getTenantConnectionForProvisioning !==
      'function'
    ) {
      throw new Error(
        'Tenant connection manager does not support provisioning connections'
      );
    }

    const connection =
      await connectionManager.getTenantConnectionForProvisioning(
        tenant
      );

    return getModelsFromConnection(connection);
  }

  async function closeTenant(tenantId) {
    return connectionManager.closeTenantConnection(tenantId);
  }

  function stopAcceptingNewConnections() {
    return connectionManager.stopAcceptingNewConnections();
  }

  async function closeAll() {
    return connectionManager.closeAllTenantConnections();
  }

  return {
    getTenantModels,
    getProvisioningTenantModels,
    closeTenant,
    stopAcceptingNewConnections,
    closeAll,
  };
}

module.exports = {
  createTenantDatabaseProvider,
};