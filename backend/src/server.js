'use strict';

const app = require('./app');
const config = require('./config/env');
const { appRuntime } = require('./runtime/app-runtime');
const {
  connectMasterDatabase,
  getMasterConnection,
  closeMasterDatabase,
} = require('./database/master-connection');
const { createTenantContainer } = require('./modules/tenant/tenant.container');
const { redact } = require('./utils/log-redaction');

const SHUTDOWN_TIMEOUT_MS = 10_000;

const safeErrorText = (error) => {
  if (!error) {
    return 'unknown error';
  }

  const name = error.name || 'Error';
  const code = error.code ? ` (${error.code})` : '';
  return redact(`${name}${code}: ${error.message || 'no message'}`);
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
  connectDatabase = connectMasterDatabase,
  getDatabaseConnection = getMasterConnection,
  closeDatabase = closeMasterDatabase,
  buildContainer = createTenantContainer,
  logger = console,
  shutdownTimeoutMs = SHUTDOWN_TIMEOUT_MS,
} = {}) {
  let server = null;
  let started = false;
  let initialization = null;
  let shutdownPromise = null;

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
      if (!appConfig.mongoUri || !appConfig.mongoDbName) {
        runtime.markDatabaseDisconnected();
        logger.warn(
          '[TenantOS] MongoDB is not configured. Set MONGO_URI and MONGO_DB_NAME. The API stays live but not ready.'
        );
        return { ready: false, reason: 'not-configured' };
      }

      runtime.markDatabaseConnecting();

      try {
        await connectDatabase({ uri: appConfig.mongoUri, dbName: appConfig.mongoDbName });

        // Read the validated handle from the connection module. This keeps one
        // master connection and never opens a second one.
        const masterConnection = getDatabaseConnection();
        const container = buildContainer({ masterConnection });

        // Container first, then the connected state: readiness flips only when
        // both halves exist.
        runtime.setTenantContainer(container);
        runtime.markDatabaseConnected();
        logger.log('[TenantOS] Master database connected. Tenant container initialized.');
        return { ready: true };
      } catch (error) {
        runtime.markDatabaseDisconnected();
        logger.error(`[TenantOS] Master database initialization failed: ${safeErrorText(error)}`);
        return { ready: false, reason: 'connection-failed' };
      }
    })();

    return initialization;
  }

  /**
   * Starts the HTTP listener. The listener does not wait for MongoDB.
   *
   * @param {{ port?: number, initializeDb?: boolean }} [options]
   * @returns {object} the Node HTTP server
   */
  function start({ port = appConfig.port, initializeDb = true } = {}) {
    if (started && server) {
      return server;
    }

    server = expressApp.listen(port);
    started = true;

    server.on('error', (error) => {
      if (error && error.code === 'EADDRINUSE') {
        logger.error(`[TenantOS] Port ${port} is already in use. Set PORT to another value.`);
        return;
      }

      logger.error(`[TenantOS] HTTP server error: ${safeErrorText(error)}`);
    });

    if (initializeDb) {
      // Deliberately not awaited: liveness must answer while MongoDB is slow or
      // down. initializeDatabase() resolves instead of rejecting.
      initializeDatabase();
    }

    return server;
  }

  /**
   * Stops the listener, waits for in-flight requests, then closes the master
   * database connection. Safe to call more than once.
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

      // 2. Stop accepting new connections and 3. let current requests finish.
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
            // 13. HTTP shutdown failure must not skip database cleanup.
            clearTimeout(timer);
            logger.error(`[TenantOS] HTTP server shutdown failed: ${safeErrorText(error)}`);
            resolve();
          }
        });
      }

      // 4. Close the master database connection.
      try {
        await closeDatabase();
        logger.log('[TenantOS] Master database connection closed.');
      } catch (error) {
        logger.error(`[TenantOS] Master database close failed: ${safeErrorText(error)}`);
      }

      return { ok: true };
    })();

    return shutdownPromise;
  }

  return {
    start,
    initializeDatabase,
    shutdown,
    getServer: () => server,
    getInitialization: () => initialization,
    isStarted: () => started,
  };
}

/**
 * Command-line entry point. Signal handlers and the listener exist only here,
 * so importing this module in a test starts nothing.
 */
function startFromCommandLine() {
  const lifecycle = createServerLifecycle();
  const server = lifecycle.start();

  server.on('listening', () => {
    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : config.port;
    console.log(`[TenantOS] API running in ${config.env} mode on http://localhost:${port}${config.apiPrefix}`);
  });

  const stop = (signal) => {
    lifecycle
      .shutdown({ signal })
      .then(() => {
        process.exit(0);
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
}

if (require.main === module) {
  startFromCommandLine();
}

module.exports = {
  createServerLifecycle,
  SHUTDOWN_TIMEOUT_MS,
};
