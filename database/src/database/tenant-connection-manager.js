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
  const closePromises = new WeakMap();

  let acceptingNewConnections = true;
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

  function closeConnection(connection) {
    const existingClose = closePromises.get(connection);

    if (existingClose) {
      return existingClose;
    }

    const closePromise = Promise.resolve()
      .then(() => connection.close())
      .finally(() => {
        closePromises.delete(connection);
      });

    closePromises.set(connection, closePromise);

    return closePromise;
  }

  async function closeEntry(tenantId, cached) {
    await closeConnection(cached.connection);

    if (connections.get(tenantId) === cached) {
      connections.delete(tenantId);
    }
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

    if (!acceptingNewConnections) {
      throw new Error(
        'Tenant connection manager is shutting down'
      );
    }

    const activeCount =
      connections.size + pendingConnections.size;

    if (activeCount >= maxCachedConnections) {
      throw new Error('Tenant connection capacity reached');
    }

    const connectionPromise = Promise.resolve()
      .then(async () => {
        if (!acceptingNewConnections || isClosing) {
          throw new Error(
            'Tenant connection manager is shutting down'
          );
        }

        const connection = await createConnection(uri, {
          ...connectionOptions,
          maxPoolSize,
          dbName,
        }).asPromise();

        if (!acceptingNewConnections || isClosing) {
          await closeConnection(connection);

          throw new Error(
            'Tenant connection manager is shutting down'
          );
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

    await closeEntry(tenantId, cached);
  }

  function stopAcceptingNewConnections() {
    acceptingNewConnections = false;
  }

  function closeAllTenantConnections() {
    if (closeAllPromise) {
      return closeAllPromise;
    }

    acceptingNewConnections = false;
    isClosing = true;

    const shutdownAttempt = (async () => {
      const pending = [...pendingConnections.values()];

      await Promise.all(
        pending.map(({ promise }) => promise.catch(() => {}))
      );

      const cached = [...connections.entries()];

      const results = await Promise.allSettled(
        cached.map(([tenantId, entry]) =>
          closeEntry(tenantId, entry)
        )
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

    closeAllPromise = shutdownAttempt.catch((error) => {
      closeAllPromise = null;
      throw error;
    });

    return closeAllPromise;
  }

  return {
    getTenantConnection,
    closeTenantConnection,
    stopAcceptingNewConnections,
    closeAllTenantConnections,
  };
}

module.exports = {
  createTenantConnectionManager,
};
