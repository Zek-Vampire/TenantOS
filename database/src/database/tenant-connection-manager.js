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
  const closingConnections = new Set();
  const closePromises = new WeakMap();

  // Lifecycle contract:
  // - acceptingNewConnections is true until stopAcceptingNewConnections() or
  //   closeAllTenantConnections(). While false, cache misses cannot create a
  //   connection. Healthy cached connections stay usable.
  // - isClosing is set by closeAllTenantConnections(). It blocks every lookup
  //   and makes any pending connection attempt close its new connection.
  // - stopAcceptingNewConnections() is idempotent and does not close
  //   established connections.
  // - LRU eviction is disabled. getTenantConnection() returns a raw connection
  //   with no release signal, so the manager cannot know whether a connection
  //   is still used by an in-flight request. Capacity exhaustion rejects new
  //   tenant connections instead of closing an established connection.
  // - Every established connection stays in connections until its close
  //   completes. Every close operation, including closes of stale or aborted
  //   pending connections, stays in closingConnections until it succeeds.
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
    const existing = closePromises.get(connection);

    if (existing) {
      return existing;
    }

    const tracked = { connection, promise: null };

    const promise = Promise.resolve()
      .then(() => connection.close())
      .then(() => {
        closingConnections.delete(tracked);
      });

    tracked.promise = promise;
    closingConnections.add(tracked);
    closePromises.set(connection, promise);

    // Failures stay tracked in closingConnections and are reported by
    // closeAllTenantConnections() or the caller that awaits this promise.
    promise.catch(() => {});

    return promise;
  }

  function closeEntry(tenantId, entry) {
    if (!entry.closePromise) {
      entry.closePromise = closeConnection(entry.connection);
      entry.closePromise.then(
        () => {
          if (connections.get(tenantId) === entry) {
            connections.delete(tenantId);
          }
        },
        () => {
          // Keep failed entries tracked for closeAll reporting.
        }
      );
    }

    return entry.closePromise;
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

      if (cached.connection.readyState === 1 && !cached.closePromise) {
        return cached.connection;
      }

      // Keep the old connection tracked by its close operation while a fresh
      // connection is created for this tenant.
      connections.delete(tenantId);
      closeEntry(tenantId, cached);
    }

    if (!acceptingNewConnections) {
      throw new Error('Tenant connection manager is shutting down');
    }

    const pending = pendingConnections.get(tenantId);

    if (pending) {
      if (pending.dbName !== dbName) {
        throw new Error('Tenant database configuration mismatch');
      }

      return pending.promise;
    }

    const activeCount =
      connections.size + pendingConnections.size;

    if (activeCount >= maxCachedConnections) {
      throw new Error('Tenant connection capacity reached');
    }

    const connectionPromise = Promise.resolve()
      .then(async () => {
        if (isClosing || !acceptingNewConnections) {
          throw new Error('Tenant connection manager is shutting down');
        }

        const connection = await createConnection(uri, {
          ...connectionOptions,
          maxPoolSize,
          dbName,
        }).asPromise();

        if (isClosing || !acceptingNewConnections) {
          await closeConnection(connection);
          throw new Error('Tenant connection manager is shutting down');
        }

        connections.set(tenantId, {
          dbName,
          connection,
          closePromise: null,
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

    const entry = connections.get(tenantId);

    if (!entry) {
      return;
    }

    await closeEntry(tenantId, entry);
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

    closeAllPromise = (async () => {
      const pending = [...pendingConnections.values()];

      await Promise.allSettled(
        pending.map(({ promise }) => promise)
      );

      for (const [tenantId, entry] of [...connections.entries()]) {
        closeEntry(tenantId, entry);
      }

      const closing = [...closingConnections];

      const results = await Promise.allSettled(
        closing.map(({ promise }) => promise)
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
    stopAcceptingNewConnections,
    closeAllTenantConnections,
  };
}

module.exports = {
  createTenantConnectionManager,
};
