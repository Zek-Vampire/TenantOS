'use strict';

const app = require('./app');
const config = require('./config/env');
const { appRuntime } = require('./runtime/app-runtime');
const {
  connectOfficialMasterDatabase,
  getOfficialMasterConnection,
  closeOfficialMasterDatabase,
  createTenantRegistryContainer,
  createRuntimeIntegrationLifecycle,
} = require('./integration/tenant-registry.adapter');
const { redact } = require('./utils/log-redaction');

const SHUTDOWN_TIMEOUT_MS = 10_000;

const safeErrorText = (error) => {
  if (!error) {
    return 'unknown error';
  }

  const name = error.name || 'Error';
  const code = error.code ? ` (${error.code})` : '';
  const detail =
    typeof error.internalMessage === 'string' && error.internalMessage.trim()
      ? error.internalMessage
      : error.message || 'no message';
  return redact(`${name}${code}: ${detail}`);
};

/**
 * Builds the server lifecycle.
 *
 * Dependencies are injected so tests can run the full lifecycle with fakes and
 * no MongoDB instance.
 *
 * @param {object} [options]
 * @returns {object} lifecycle with start, initializeDatabase, shutdown and getters
 */
function createServerLifecycle({
  expressApp = app,
  appConfig = config,
  runtime = appRuntime,
  integration = null,
  connectDatabase: injectedConnectDatabase,
  getDatabaseConnection: injectedGetDatabaseConnection,
  closeDatabase: injectedCloseDatabase,
  closeTenantConnections: injectedCloseTenantConnections,
  stopAcceptingTenantConnections: injectedStopAcceptingTenantConnections,
  buildContainer: injectedBuildContainer,
  logger = console,
  shutdownTimeoutMs = SHUTDOWN_TIMEOUT_MS,
} = {}) {
  const hasInjectedHooks = [
    injectedConnectDatabase,
    injectedGetDatabaseConnection,
    injectedCloseDatabase,
    injectedCloseTenantConnections,
    injectedStopAcceptingTenantConnections,
    injectedBuildContainer,
  ].some((hook) => hook !== undefined);
  const runtimeIntegration =
    integration || (hasInjectedHooks ? null : createRuntimeIntegrationLifecycle({ appConfig }));
  const connectDatabase =
    injectedConnectDatabase ||
    (runtimeIntegration ? runtimeIntegration.connectDatabase : connectOfficialMasterDatabase);
  const getDatabaseConnection =
    injectedGetDatabaseConnection ||
    (runtimeIntegration ? runtimeIntegration.getDatabaseConnection : getOfficialMasterConnection);
  const closeDatabase =
    injectedCloseDatabase ||
    (runtimeIntegration ? runtimeIntegration.closeDatabase : closeOfficialMasterDatabase);
  const closeTenantConnections =
    injectedCloseTenantConnections ||
    (runtimeIntegration ? runtimeIntegration.closeTenantConnections : null);
  const stopAcceptingTenantConnections =
    injectedStopAcceptingTenantConnections ||
    (runtimeIntegration ? runtimeIntegration.stopAcceptingTenantConnections : null);
  const buildContainer =
    injectedBuildContainer ||
    (runtimeIntegration ? runtimeIntegration.buildContainer : createTenantRegistryContainer);

  let server = null;
  let started = false;
  let starting = false;
  let initialization = null;
  let shutdownPromise = null;
  let databaseClosePromise = null;
  let databaseCloseSettled = false;
  let startResult = null;
  let serverClosePromise = null;
  let billingLifecycle = null;

  // Closes the master connection at most once across initialization cleanup
  // and shutdown. Returns an object describing which cleanup steps failed.
  // Every caller handles rejection, so no caller can create an
  // unhandled rejection. There is no automatic retry: once settled, the
  // result is cached. A connection opened after cleanup has settled may
  // reset the cache so that one fresh close can cover it (race protection,
  // not retry of failed cleanup).
  function closeDatabaseOnce() {
    if (!databaseClosePromise) {
      databaseCloseSettled = false;
      databaseClosePromise = (async () => {
        let tenantCleanupFailed = false;
        let masterCleanupFailed = false;

        try {
          if (closeTenantConnections) {
            try {
              await closeTenantConnections();
            } catch (cleanupError) {
              tenantCleanupFailed = true;
              logger.error(
                `[TenantOS] Tenant connection cleanup failed: ${safeErrorText(cleanupError)}`
              );
            }
          }

          try {
            await closeDatabase();
          } catch (closeError) {
            masterCleanupFailed = true;
            logger.error(
              `[TenantOS] Master database cleanup failed: ${safeErrorText(closeError)}`
            );
          }
        } finally {
          databaseCloseSettled = true;
        }

        return { tenantCleanupFailed, masterCleanupFailed };
      })();
    }

    return databaseClosePromise;
  }

  async function cleanupOpenedConnection() {
    const result = await closeDatabaseOnce();
    if (result.tenantCleanupFailed) {
      logger.error(
        '[TenantOS] Tenant connection cleanup failed during initialization failure handling'
      );
    }
    if (result.masterCleanupFailed) {
      logger.error(
        '[TenantOS] Master database cleanup failed during initialization failure handling'
      );
    }
  }

  /**
   * Connects to the master database and builds the tenant container.
   *
   * It runs once. It never rejects: every failure is logged and turned into a
   * result object, so a database outage cannot create an unhandled rejection.
   * There is no automatic retry: the process stays alive with readiness false,
   * and restarting the process is the retry.
   */
  function initializeDatabase() {
    if (initialization) {
      return initialization;
    }

    initialization = (async () => {
      if (runtime.isShuttingDown()) {
        return { ready: false, reason: 'shutting-down' };
      }

      if (!appConfig.mongoUri || !appConfig.mongoDbName) {
        runtime.markDatabaseDisconnected();
        logger.warn(
          '[TenantOS] MongoDB is not configured. Set MONGO_URI and MONGO_DB_NAME. The API stays live but not ready.'
        );
        return { ready: false, reason: 'not-configured' };
      }

      runtime.markDatabaseConnecting();

      let connectionOpened = false;

      try {
        await connectDatabase({ uri: appConfig.mongoUri, dbName: appConfig.mongoDbName });
        connectionOpened = true;

        // Shutdown may have started while the connection was opening. Stop
        // before building or installing a container.
        if (runtime.isShuttingDown()) {
          runtime.markDatabaseDisconnected();

          // The close might have completed before this connection existed.
          // That cached close could not close the new connection, so allow one
          // fresh close for it. A close still in progress stays shared.
          if (databaseClosePromise && databaseCloseSettled) {
            databaseClosePromise = null;
            databaseCloseSettled = false;
          }

          await cleanupOpenedConnection();
          return { ready: false, reason: 'shutting-down' };
        }

        // Read the validated handle from the connection module. This keeps one
        // master connection and never opens a second one.
        const masterConnection = await getDatabaseConnection();

        if (runtime.isShuttingDown()) {
          runtime.markDatabaseDisconnected();
          await cleanupOpenedConnection();
          return { ready: false, reason: 'shutting-down' };
        }

        const container = await buildContainer({ masterConnection });

        // Capture billing lifecycle from the integration layer if available.
        // Injected buildContainer (tests) does not provide billing lifecycle.
        if (
          runtimeIntegration &&
          typeof runtimeIntegration.getBillingLifecycle === 'function'
        ) {
          billingLifecycle = runtimeIntegration.getBillingLifecycle();
        }

        if (runtime.isShuttingDown()) {
          runtime.markDatabaseDisconnected();
          await cleanupOpenedConnection();
          return { ready: false, reason: 'shutting-down' };
        }

        // Container first, then the connected state: readiness flips only when
        // both halves exist and shutdown has not begun.
        runtime.setTenantContainer(container);
        runtime.markDatabaseConnected();
        logger.log('[TenantOS] Master database connected. Tenant container initialized.');

        // Start the billing scheduler only after container registration and
        // database readiness. Billing is opt-in: if disabled, billingLifecycle
        // is null and no scheduler is started.
        if (billingLifecycle) {
          try {
            billingLifecycle.start();
            logger.log('[TenantOS] Billing scheduler started.');
          } catch (error) {
            logger.error(
              `[TenantOS] Billing scheduler start failed: ${safeErrorText(error)}`
            );
          }
        }

        return { ready: true };
      } catch (error) {
        runtime.markDatabaseDisconnected();
        logger.error(`[TenantOS] Master database initialization failed: ${safeErrorText(error)}`);

        if (connectionOpened) {
          await cleanupOpenedConnection();
        }

        return {
          ready: false,
          reason: runtime.isShuttingDown() ? 'shutting-down' : 'connection-failed',
        };
      }
    })();

    return initialization;
  }

  /**
   * Starts the HTTP listener. The listener does not wait for MongoDB.
   *
   * Synchronous errors from expressApp.listen() are caught and re-thrown so
   * the caller knows immediately that the listener could not be created.
   * Asynchronous server 'error' events (for example EADDRINUSE on the next
   * tick) are tracked in startResult and logged. Once startResult records a
   * failure, the listener is considered down: started is false and server is
   * null so a later start() call can retry.
   *
   * startResult.ok is set to true only after the HTTP 'listening' event fires,
   * not merely when expressApp.listen() returns. Until then startResult.ok is
   * false and startResult.error is null (pending).
   *
   * @param {{ port?: number, initializeDb?: boolean }} [options]
   * @returns {object} the Node HTTP server
   * @throws {Error} if expressApp.listen() throws synchronously
   */
  function start({ port = appConfig.port, initializeDb = true } = {}) {
    if (started && server) {
      return server;
    }

    if (starting) {
      throw new Error('HTTP listener start already in progress');
    }

    if (serverClosePromise) {
      throw new Error('Previous server is still closing');
    }

    startResult = { ok: false, error: null };
    starting = true;

    let createdServer;
    try {
      createdServer = expressApp.listen(port);
    } catch (error) {
      starting = false;
      startResult = { ok: false, error };
      logger.error(`[TenantOS] HTTP listener creation failed: ${safeErrorText(error)}`);
      throw error;
    }

    server = createdServer;

    // Register error handler immediately after obtaining the server, before
    // any asynchronous error can be emitted.
    server.once('error', (error) => {
      if (error && error.code === 'EADDRINUSE') {
        logger.error(`[TenantOS] Port ${port} is already in use. Set PORT to another value.`);
      } else {
        logger.error(`[TenantOS] HTTP server error: ${safeErrorText(error)}`);
      }
      startResult = { ok: false, error };
      started = false;
      starting = false;

      const failedServer = server;
      server = null;

      if (failedServer && typeof failedServer.close === 'function') {
        serverClosePromise = new Promise((resolve, reject) => {
          try {
            failedServer.close((closeError) => {
              if (closeError) {
                reject(closeError);
              } else {
                resolve();
              }
            });
          } catch (closeError) {
            reject(closeError);
          }
        });

        serverClosePromise.then(
          () => {
            serverClosePromise = null;
          },
          (closeError) => {
            logger.error(
              `[TenantOS] Failed server cleanup: ${safeErrorText(closeError)}`
            );
            // ERR_SERVER_NOT_RUNNING means the server never successfully
            // bound, so nothing holds the port and cleanup is complete.
            // Any other close error means the server may still be running;
            // keep serverClosePromise truthy so start() blocks retries.
            if (closeError && closeError.code === 'ERR_SERVER_NOT_RUNNING') {
              serverClosePromise = null;
            }
          }
        );
      }
    });

    // server.listening is true once the port is bound (Express 5 sets it
    // synchronously after listen() returns). Mark started immediately so
    // isStarted() returns true; startResult.ok becomes true only after the
    // listening event confirms the bind.
    started = true;
    starting = false;

    // listening event confirms the port is actually bound; only then is
    // startup result successful.
    server.once('listening', () => {
      startResult = { ok: true, error: null };
    });

    if (initializeDb) {
      // Deliberately not awaited: liveness must answer while MongoDB is slow or
      // down. initializeDatabase() resolves instead of rejecting.
      initializeDatabase();
    }

    return server;
  }

  /**
   * Returns the result of the most recent start() call, or null if start()
   * has not been called.
   *
   * @returns {{ ok: boolean, error: Error } | null}
   */
  function getStartResult() {
    return startResult;
  }

  /**
   * Stops the listener, waits for in-flight requests, closes tenant database
   * connections, then closes the master database connection. New tenant
   * connections are blocked as soon as shutdown starts. Safe to call more than
   * once.
   *
   * @param {{ signal?: string }} [options]
   * @returns {Promise<{ ok: boolean }>}
   */
  function shutdown({ signal = 'shutdown' } = {}) {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    shutdownPromise = (async () => {
      // 1. Not ready any more, so readiness checks fail during shutdown.
      runtime.markShuttingDown();
      logger.log(`[TenantOS] ${signal} received. Shutting down.`);

      let httpShutdownFailed = false;

      // 2. Stop accepting new connections and 3. let current requests finish.
      // Tenant database connections remain available while in-flight HTTP
      // requests drain, so those requests can still acquire a tenant connection.
      if (server) {
        const currentServer = server;
        server = null;
        started = false;

        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            // Stuck or idle keep-alive sockets must not block shutdown.
            if (typeof currentServer.closeAllConnections === 'function') {
              currentServer.closeAllConnections();
            }
            resolve();
          }, shutdownTimeoutMs);

          try {
            currentServer.close(() => {
              clearTimeout(timer);
              resolve();
            });

            if (typeof currentServer.closeIdleConnections === 'function') {
              currentServer.closeIdleConnections();
            }
          } catch (error) {
            // HTTP shutdown failure must not skip database cleanup.
            httpShutdownFailed = true;
            clearTimeout(timer);
            logger.error(`[TenantOS] HTTP server shutdown failed: ${safeErrorText(error)}`);
            resolve();
          }
        });
      }

      // 4. After HTTP drain, stop accepting new tenant database connections.
      if (stopAcceptingTenantConnections) {
        try {
          await stopAcceptingTenantConnections();
        } catch (error) {
          logger.error(
            `[TenantOS] Tenant connection stop signal failed: ${safeErrorText(error)}`
          );
        }
      }

      // 5. Stop the billing scheduler and await its in-flight tracked work.
      // Runs after HTTP drain so no new webhook/usage requests arrive, but
      // before tenant and master connections close. M2's stop() uses
      // Promise.allSettled and does not throw.
      if (billingLifecycle) {
        try {
          await billingLifecycle.stop();
          logger.log('[TenantOS] Billing scheduler stopped.');
        } catch (error) {
          logger.error(
            `[TenantOS] Billing scheduler stop failed: ${safeErrorText(error)}`
          );
        }
      }

      // 6. Close the master database connection at most once.
      const cleanupResult = await closeDatabaseOnce();

      const tenantCleanupFailed = cleanupResult.tenantCleanupFailed;
      const masterCleanupFailed = cleanupResult.masterCleanupFailed;

      if (!tenantCleanupFailed && !masterCleanupFailed) {
        logger.log('[TenantOS] Master database connection closed.');
      }

      return {
        ok: !tenantCleanupFailed && !masterCleanupFailed && !httpShutdownFailed,
        tenantCleanupFailed,
        masterCleanupFailed,
        httpShutdownFailed,
      };
    })();

    return shutdownPromise;
  }

  return {
    start,
    initializeDatabase,
    shutdown,
    getServer: () => server,
    getInitialization: () => initialization,
    getStartResult,
    getServerClosePromise: () => serverClosePromise,
    isStarted: () => started,
  };
}

/**
 * Command-line entry point. Signal handlers and the listener exist only here,
 * so importing this module in a test starts nothing.
 */
function startFromCommandLine(options = {}) {
  const { lifecycle: injectedLifecycle, expressApp } = options;
  const lifecycle = injectedLifecycle || createServerLifecycle({ expressApp });
  let server;

  try {
    server = lifecycle.start();
  } catch (error) {
    // Synchronous listen failure: exit immediately.
    process.exit(1);
    return;
  }

  // Wait for the listening event (success) or error event (failure) before
  // proceeding. Both handlers are attached synchronously so no async event
  // can be missed between start() returning and the handlers being registered.
  let startupSucceeded = false;
  const startupDone = new Promise((resolve, reject) => {
    server.once('listening', () => {
      startupSucceeded = true;
      resolve();
    });
    server.once('error', () => {
      startupSucceeded = false;
      reject();
    });
  });

  startupDone.then(() => {
    if (!startupSucceeded) {
      return;
    }

    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : config.port;
    console.log(`[TenantOS] API running in ${config.env} mode on http://localhost:${port}${config.apiPrefix}`);

    const stop = (signal) => {
      lifecycle
        .shutdown({ signal })
        .then((result) => {
          process.exit(result.ok ? 0 : 1);
        })
        .catch(() => {
          process.exit(1);
        });
    };

    process.on('SIGINT', () => stop('SIGINT'));
    process.on('SIGTERM', () => stop('SIGTERM'));
    process.on('unhandledRejection', (reason) => {
      console.error('[TenantOS] Unhandled promise rejection:', safeErrorText(reason));
    });

    process.on('uncaughtException', (error) => {
      console.error('[TenantOS] Uncaught exception:', safeErrorText(error));
      stop('uncaughtException');
    });
  }).catch(() => {
    // Asynchronous listen failure: exit with code 1.
    process.exit(1);
  });
}

if (require.main === module) {
  startFromCommandLine();
}

module.exports = {
  createServerLifecycle,
  SHUTDOWN_TIMEOUT_MS,
  startFromCommandLine,
};
