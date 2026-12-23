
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
  const closingTenantConnections = new Set();
  const tenantClosePromises = new Map();

  // Retain settled promises so a failed close is never attempted again.
  const closePromises = new WeakMap();

  const failedClosures = new Map();
  const failedClosureErrors = new Map();

  let acceptingNewConnections = true;
  let isClosing = false;
  let closeAllPromise = null;

  function validateTenant(tenant, expectedStatus) {
    if (!tenant || typeof tenant !== 'object') {
      throw new TypeError('A verified tenant record is required');
    }

    if (typeof tenant.id !== 'string' || !tenant.id.trim()) {
      throw new Error('A valid tenant ID is required');
    }

    if (tenant.status !== expectedStatus) {
      if (expectedStatus === 'active') {
        throw new Error(
          'Only active tenants can access their database'
        );
      }

      throw new Error(
        'Only provisioning tenants can use the provisioning database connection'
      );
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

  function createSafeCleanupError(error) {
    const safeError = new Error(
      'Tenant database connection cleanup failed'
    );

    safeError.name =
      typeof error?.name === 'string'
        ? error.name
        : 'Error';

    if (
      error &&
      (typeof error.code === 'string' ||
        typeof error.code === 'number')
    ) {
      safeError.code = error.code;
    }

    return safeError;
  }

  function createClosureErrorDetails(error) {
    const details = {
      name:
        typeof error?.name === 'string'
          ? error.name
          : 'Error',
      message: 'Tenant database connection cleanup failed',
    };

    if (
      error &&
      (typeof error.code === 'string' ||
        typeof error.code === 'number')
    ) {
      details.code = error.code;
    }

    return details;
  }

  function recordClosureFailure(tenantId, dbName, error) {
    const safeError = createSafeCleanupError(error);

    failedClosures.set(tenantId, {
      tenantId,
      dbName,
      error: createClosureErrorDetails(safeError),
    });

    failedClosureErrors.set(tenantId, safeError);

    return safeError;
  }

  function closeConnection(connection) {
    const existingClose = closePromises.get(connection);

    if (existingClose) {
      return existingClose;
    }

    const closePromise = Promise.resolve()
      .then(() => connection.close())
      .catch((error) => {
        throw createSafeCleanupError(error);
      });

    // Do not delete this promise after success or failure.
    // The connection must never receive another close attempt.
    closePromises.set(connection, closePromise);

    return closePromise;
  }

  async function closeEntry(tenantId, cached) {
    try {
      await closeConnection(cached.connection);

      failedClosures.delete(tenantId);
      failedClosureErrors.delete(tenantId);

      if (connections.get(tenantId) === cached) {
        connections.delete(tenantId);
      }
    } catch (error) {
      const safeError = recordClosureFailure(
        tenantId,
        cached.dbName,
        error
      );

      throw safeError;
    }
  }

  async function getConnectionForStatus(tenant, expectedStatus) {
    if (isClosing) {
      throw new Error(
        'Tenant connection manager is shutting down'
      );
    }

    const { tenantId, dbName } = validateTenant(
      tenant,
      expectedStatus
    );

    if (failedClosures.has(tenantId)) {
      throw new Error(
        'Tenant database connection cleanup previously failed'
      );
    }

    if (closingTenantConnections.has(tenantId)) {
      throw new Error('Tenant connection is closing');
    }

    const cached = connections.get(tenantId);

    if (cached) {
      if (cached.dbName !== dbName) {
        throw new Error(
          'Tenant database configuration mismatch'
        );
      }

      if (cached.connection.readyState === 1) {
        return cached.connection;
      }

      connections.delete(tenantId);
    }

    const pending = pendingConnections.get(tenantId);

    if (pending) {
      if (pending.dbName !== dbName) {
        throw new Error(
          'Tenant database configuration mismatch'
        );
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
          autoIndex: false,
        }).asPromise();

        if (!acceptingNewConnections || isClosing) {
          const pendingEntry = {
            dbName,
            connection,
          };

          await closeEntry(tenantId, pendingEntry);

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
          pendingConnections.get(tenantId)?.promise ===
          connectionPromise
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

  function getTenantConnection(tenant) {
    return getConnectionForStatus(tenant, 'active');
  }

  function getTenantConnectionForProvisioning(tenant) {
    return getConnectionForStatus(tenant, 'provisioning');
  }

  function closeTenantConnection(tenantId) {
    const existingClose = tenantClosePromises.get(tenantId);

    if (existingClose) {
      return existingClose;
    }

    closingTenantConnections.add(tenantId);

    const closePromise = (async () => {
      const pending = pendingConnections.get(tenantId);

      if (pending) {
        await pending.promise;
      }

      const cached = connections.get(tenantId);

      if (!cached) {
        return;
      }

      await closeEntry(tenantId, cached);
    })();

    tenantClosePromises.set(tenantId, closePromise);

    closePromise.finally(() => {
      closingTenantConnections.delete(tenantId);

      if (
        tenantClosePromises.get(tenantId) === closePromise
      ) {
        tenantClosePromises.delete(tenantId);
      }
    }).catch(() => {});

    return closePromise;
  }

  function stopAcceptingNewConnections() {
    acceptingNewConnections = false;
  }

  function getFailedTenantConnectionClosures() {
    return [...failedClosures.values()].map((failure) => ({
      tenantId: failure.tenantId,
      dbName: failure.dbName,
      error: { ...failure.error },
    }));
  }

  function closeAllTenantConnections() {
    if (closeAllPromise) {
      return closeAllPromise;
    }

    acceptingNewConnections = false;
    isClosing = true;

    closeAllPromise = (async () => {
      // Wait for every connection attempt already in progress.
      // A failed connection establishment is not itself a cleanup
      // failure; failed cleanup attempts are recorded separately.
      const pending = [...pendingConnections.values()];

      await Promise.allSettled(
        pending.map(({ promise }) => promise)
      );

      // Include connections that were established while shutdown
      // was waiting for pending connection attempts.
      const cached = [...connections.entries()];

      await Promise.allSettled(
        cached.map(([tenantId, entry]) =>
          closeEntry(tenantId, entry)
        )
      );

      // Include failures from pending connections and individual
      // tenant cleanup operations that happened before shutdown.
      const failures = [...failedClosureErrors.values()];

      if (failures.length > 0) {
        throw new AggregateError(
          failures,
          'One or more tenant connections failed to close'
        );
      }
    })();

    // Keep the promise permanently, including when it rejects.
    // Later callers receive the same shutdown result.
    return closeAllPromise;
  }

  return {
    getTenantConnection,
    getTenantConnectionForProvisioning,
    closeTenantConnection,
    stopAcceptingNewConnections,
    closeAllTenantConnections,
    getFailedTenantConnectionClosures,
  };
}

module.exports = {
  createTenantConnectionManager,
};
