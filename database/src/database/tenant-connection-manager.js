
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

  if (!Number.isInteger(maxCachedConnections) || maxCachedConnections < 1) {
    throw new TypeError('maxCachedConnections must be a positive integer');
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

  // A connection remains tracked here until its close succeeds.
  const closingConnections = new Set();

  // Retain settled promises to prevent retrying a failed close.
  const closePromises = new WeakMap();

  // Individual tenant cleanup coordination.
  const closingTenantConnections = new Set();
  const tenantClosePromises = new Map();

  // Safe, inspectable cleanup failure records.
  const failedClosures = new Map();
  const failedClosureErrors = new Map();

  // Phase 3A lifecycle contract:
  // stopAcceptingNewConnections() prevents cache misses, but healthy cached
  // connections remain available while in-flight HTTP requests drain.
  // closeAllTenantConnections() blocks every lookup and closes connections.
  // Capacity exhaustion rejects new connections instead of evicting a
  // potentially active connection.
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
        throw new Error('Only active tenants can access their database');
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
      typeof error?.name === 'string' ? error.name : 'Error';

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
      name: typeof error?.name === 'string' ? error.name : 'Error',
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

    const tracked = {
      connection,
      promise: null,
    };

    const closePromise = Promise.resolve()
      .then(() => connection.close())
      .then(() => {
        closingConnections.delete(tracked);
      })
      .catch((error) => {
        throw error;
      });

    tracked.promise = closePromise;
    closingConnections.add(tracked);
    closePromises.set(connection, closePromise);

    // Keep failed operations tracked for global shutdown reporting.
    // This handler prevents an unhandled rejection when another caller
    // owns the awaited promise.
    closePromise.catch(() => {});

    return closePromise;
  }

  async function closeEntry(tenantId, entry) {
    if (entry.closePromise) {
      return entry.closePromise;
    }

    const closePromise = (async () => {
      try {
        await closeConnection(entry.connection);

        failedClosures.delete(tenantId);
        failedClosureErrors.delete(tenantId);

        if (connections.get(tenantId) === entry) {
          connections.delete(tenantId);
        }
      } catch (error) {
        throw recordClosureFailure(tenantId, entry.dbName, error);
      }
    })();

    entry.closePromise = closePromise;

    // The entry retains its rejected promise after failure. It cannot be
    // closed a second time, and its failure remains available to shutdown.
    closePromise.catch(() => {});

    return closePromise;
  }

  async function getConnectionForStatus(tenant, expectedStatus) {
    if (isClosing) {
      throw new Error('Tenant connection manager is shutting down');
    }

    const { tenantId, dbName } = validateTenant(tenant, expectedStatus);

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
        throw new Error('Tenant database configuration mismatch');
      }

      if (
        cached.connection.readyState === 1 &&
        !cached.closePromise
      ) {
        return cached.connection;
      }

      // A stale connection must finish cleanup before a replacement is
      // opened. A failed cleanup is recorded and blocks further access.
      await closeEntry(tenantId, cached);
    }

    const pending = pendingConnections.get(tenantId);

    if (pending) {
      if (pending.dbName !== dbName) {
        throw new Error('Tenant database configuration mismatch');
      }

      return pending.promise;
    }

    if (!acceptingNewConnections) {
      throw new Error('Tenant connection manager is shutting down');
    }

    const activeCount =
      connections.size + pendingConnections.size;

    if (activeCount >= maxCachedConnections) {
      throw new Error('Tenant connection capacity reached');
    }

    const connectionPromise = Promise.resolve()
      .then(async () => {
        if (!acceptingNewConnections || isClosing) {
          throw new Error('Tenant connection manager is shutting down');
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
            closePromise: null,
          };

          await closeEntry(tenantId, pendingEntry);

          throw new Error('Tenant connection manager is shutting down');
        }

        // An individual tenant close may have started while this
        // connection was being created. Allow this already-started request
        // to finish. closeTenantConnection() is waiting for this promise
        // and will close the connection as soon as it is cached.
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
        // A connection-establishment failure is not a cleanup failure.
        // Any cleanup failure is recorded separately by closeEntry().
        await pending.promise.catch(() => {});
      }

      const failedError = failedClosureErrors.get(tenantId);

      if (failedError) {
        throw failedError;
      }

      const entry = connections.get(tenantId);

      if (!entry) {
        return;
      }

      await closeEntry(tenantId, entry);
    })();

    tenantClosePromises.set(tenantId, closePromise);

    closePromise.finally(() => {
      closingTenantConnections.delete(tenantId);

      if (tenantClosePromises.get(tenantId) === closePromise) {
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
      // Wait for connection attempts that started before shutdown.
      const pending = [...pendingConnections.values()];

      await Promise.allSettled(
        pending.map(({ promise }) => promise)
      );

      // Close all established entries. closeEntry() and closeConnection()
      // deduplicate operations already started by individual tenant closure.
      const cached = [...connections.entries()];

      await Promise.allSettled(
        cached.map(([tenantId, entry]) => closeEntry(tenantId, entry))
      );

      // Individual closes may have started before global shutdown and may
      // still be settling. Wait for them and all tracked close operations.
      const individualCloses = [...tenantClosePromises.values()];
      const trackedCloses = [...closingConnections].map(
        ({ promise }) => promise
      );

      await Promise.allSettled([
        ...individualCloses,
        ...trackedCloses,
      ]);

      const failures = [...new Set(failedClosureErrors.values())];

      if (failures.length > 0) {
        throw new AggregateError(
          failures,
          'One or more tenant connections failed to close'
        );
      }
    })();

    // Keep the same promise after success or failure. Global shutdown is
    // never retried implicitly.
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
