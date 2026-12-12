
'use strict';

const mongoose = require('mongoose');

function createTenantConnectionManager({
  uri,
  connectionOptions = {},
  createConnection = (...args) => mongoose.createConnection(...args),
} = {}) {
  if (typeof uri !== 'string' || !uri.trim()) {
    throw new Error('MongoDB connection URI is required');
  }

  if (typeof createConnection !== 'function') {
    throw new TypeError('A valid connection creator is required');
  }

  const connections = new Map();
  const pendingConnections = new Map();

  function validateTenant(tenant) {
    if (!tenant || typeof tenant !== 'object') {
      throw new TypeError('A verified tenant record is required');
    }

    if (typeof tenant.id !== 'string' || !tenant.id.trim()) {
      throw new Error('A valid tenant ID is required');
    }

    if (tenant.status !== 'active') {
      throw new Error('Only active tenants can access their database');
    }

    const dbName = tenant._internal?.database;

    if (typeof dbName !== 'string' || !dbName.trim()) {
      throw new Error('Tenant database name is missing');
    }

    return {
      tenantId: tenant.id,
      dbName: dbName.trim(),
    };
  }

  async function getTenantConnection(tenant) {
    const { tenantId, dbName } = validateTenant(tenant);

    const cached = connections.get(tenantId);

    if (cached) {
      if (cached.dbName !== dbName) {
        throw new Error('Tenant database configuration mismatch');
      }

      if (cached.connection.readyState === 1) {
        return cached.connection;
      }

      connections.delete(tenantId);
    }

    const pending = pendingConnections.get(tenantId);

    if (pending) {
      if (pending.dbName !== dbName) {
        throw new Error('Tenant database configuration mismatch');
      }

      return pending.promise;
    }

    const connectionPromise = Promise.resolve()
      .then(() =>
        createConnection(uri, {
          ...connectionOptions,
          dbName,
        }).asPromise()
      )
      .then((connection) => {
        connections.set(tenantId, { dbName, connection });
        return connection;
      })
      .finally(() => {
        if (
          pendingConnections.get(tenantId)?.promise === connectionPromise
        ) {
          pendingConnections.delete(tenantId);
        }
      });

    pendingConnections.set(tenantId, {
      dbName,
      promise: connectionPromise,
    });

    return connectionPromise;
  }

  async function closeTenantConnection(tenantId) {
    const pending = pendingConnections.get(tenantId);

    if (pending) {
      await pending.promise.catch(() => {});
    }

    const cached = connections.get(tenantId);

    if (!cached) {
      return;
    }

    connections.delete(tenantId);
    await cached.connection.close();
  }

  async function closeAllTenantConnections() {
    const pending = [...pendingConnections.values()];

    await Promise.all(
      pending.map(({ promise }) => promise.catch(() => {}))
    );

    const cached = [...connections.values()];
    connections.clear();

    await Promise.all(
      cached.map(({ connection }) => connection.close())
    );
  }

  return {
    getTenantConnection,
    closeTenantConnection,
    closeAllTenantConnections,
  };
}

module.exports = {
  createTenantConnectionManager,
};
