'use strict';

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

  async function getTenantModels(tenant) {
    const connection =
      await connectionManager.getTenantConnection(tenant);

    return modelRegistry.getModels(connection);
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
    closeTenant,
    stopAcceptingNewConnections,
    closeAll,
  };
}

module.exports = {
  createTenantDatabaseProvider,
};
