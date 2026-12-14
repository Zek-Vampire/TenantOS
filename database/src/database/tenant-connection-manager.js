
'use strict';

const mongoose = require('mongoose');

function createTenantConnectionManager({
  uri,
  connectionOptions = {},
  maxCachedConnections = 100,
  maxPoolSize = 10,
  createConnection = (...args) => mongoose.createConnection(...args),
} = {}) {
  if (typeof uri !== 'string' || !uri.trim()) {
    throw new Error('MongoDB connection URI is required');
  }

  if (typeof createConnection !== 'function') {
    throw new TypeError('A valid connection creator is required');
  }

  if (
    !Number.isInteger(maxCachedConnections) ||
    maxCachedConnections < 1
  ) {
    throw new TypeError(
      'maxCachedConnections must be a positive integer'
    );
  }

  if (!Number.isInteger(maxPoolSize) || maxPoolSize < 1) {
    throw new TypeError('maxPoolSize must be a positive integer');
  }

  if (
    !connectionOptions ||
    typeof connectionOptions !== 'object' ||
    Array.isArray(connectionOptions)
  ) {
    throw new TypeError('Connection options must be an object');
  }

  const connections = new Map();
  const pendingConnections = new Map();

  let isClosing = false;
  let closeAllPromise = null;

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

  function touchConnection(tenantId, cached) {
    connections.delete(tenantId);
    connections.set(tenantId, cached);
  }

  function getLeastRecentlyUsedConnection() {
    const oldestEntry = connections.entries().next();

    if (oldestEntry.done) {
      return null;
    }

    const [tenantId, cached] = oldestEntry.value;

    connections.delete(tenantId);

    return cached;
  }

  async function getTenantConnection(tenant) {
    if (isClosing) {
      throw new Error('Tenant connection manager is shutting down');
    }

    const { tenantId, dbName } = validateTenant(tenant);

    const cached = connections.get(tenantId);

    if (cached) {
      if (cached.dbName !== dbName) {
        throw new Error('Tenant database configuration mismatch');
      }

      if (cached.connection.readyState === 1) {
        touchConnection(tenantId, cached);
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

    let connectionToEvict = null;

    const activeCount =
      connections.size + pendingConnections.size;

    if (activeCount >= maxCachedConnections) {
      connectionToEvict = getLeastRecentlyUsedConnection();

      if (!connectionToEvict) {
        throw new Error(
          'Tenant connection capacity reached; all connection slots are pending'
        );
      }
    }

    const connectionPromise = Promise.resolve()
      .then(async () => {
        if (connectionToEvict) {
          await connectionToEvict.connection.close();
        }

        if (isClosing) {
          throw new Error('Tenant connection manager is shutting down');
        }

        const connection = await createConnection(uri, {
          ...connectionOptions,
          maxPoolSize,
          dbName,
        }).asPromise();

        if (isClosing) {
          await connection.close();
          throw new Error('Tenant connection manager is shutting down');
        }

        connections.set(tenantId, {
          dbName,
          connection,
        });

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

  function closeAllTenantConnections() {
    if (closeAllPromise) {
      return closeAllPromise;
    }

    isClosing = true;

    closeAllPromise = (async () => {
      const pending = [...pendingConnections.values()];

      await Promise.all(
        pending.map(({ promise }) => promise.catch(() => {}))
      );

      const cached = [...connections.values()];

      connections.clear();

      const results = await Promise.allSettled(
        cached.map(({ connection }) => connection.close())
      );

      const failures = results
        .filter((result) => result.status === 'rejected')
        .map((result) => result.reason);

      if (failures.length > 0) {
        throw new AggregateError(
          failures,
          'One or more tenant connections failed to close'
        );
      }
    })();

    return closeAllPromise;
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
