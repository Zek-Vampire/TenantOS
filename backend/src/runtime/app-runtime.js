'use strict';

// Application runtime/context.
//
// It holds the small amount of state that the server lifecycle owns and that
// request handlers must read: database state, the tenant container, readiness
// and the shutdown flag.
//
// Rules this module keeps:
// - It connects to nothing. Only the server lifecycle changes database state.
// - It imports no app, server, route or database module, so it cannot create a
//   circular dependency.
// - State changes go through the small methods below.

const { ServiceError } = require('../utils/service-error');

const DATABASE_STATE = Object.freeze({
  DISCONNECTED: 'disconnected',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
});

const CONTAINER_STATE = Object.freeze({
  UNINITIALIZED: 'uninitialized',
  INITIALIZED: 'initialized',
});

function createAppRuntime() {
  let databaseState = DATABASE_STATE.DISCONNECTED;
  let tenantContainer = null;
  let containerState = CONTAINER_STATE.UNINITIALIZED;
  let shuttingDown = false;

  return Object.freeze({
    markDatabaseConnecting() {
      if (shuttingDown) {
        return;
      }

      databaseState = DATABASE_STATE.CONNECTING;
    },

    markDatabaseConnected() {
      if (shuttingDown) {
        return;
      }

      databaseState = DATABASE_STATE.CONNECTED;
    },

    markDatabaseDisconnected() {
      databaseState = DATABASE_STATE.DISCONNECTED;
    },

    getDatabaseState() {
      return databaseState;
    },

    isDatabaseConnected() {
      return databaseState === DATABASE_STATE.CONNECTED;
    },

    /**
     * Stores the tenant container. It may be called once: a second call is a
     * programming error, because one connection must produce one container.
     */
    setTenantContainer(container) {
      if (shuttingDown) {
        throw new ServiceError({
          code: 'SERVICE_CONFIGURATION_ERROR',
          message: 'Tenant container cannot be initialized during shutdown',
          statusCode: 500,
          publicMessage: 'Tenant service is not ready',
        });
      }

      if (containerState === CONTAINER_STATE.INITIALIZED) {
        throw new ServiceError({
          code: 'SERVICE_CONFIGURATION_ERROR',
          message: 'Tenant container is already initialized',
          statusCode: 500,
          publicMessage: 'Tenant container is already initialized',
        });
      }

      if (!container || typeof container !== 'object' || !container.tenantService) {
        throw new ServiceError({
          code: 'SERVICE_CONFIGURATION_ERROR',
          message: 'A valid tenant container is required',
          statusCode: 500,
          publicMessage: 'A valid tenant container is required',
        });
      }

      tenantContainer = container;
      containerState = CONTAINER_STATE.INITIALIZED;
    },

    hasTenantContainer() {
      return containerState === CONTAINER_STATE.INITIALIZED;
    },

    /**
     * Safe access point for future tenant routes. Callers get 503 when the
     * container is not ready, so a tenant route can send a clear error.
     */
    getTenantContainer() {
      if (!tenantContainer) {
        throw new ServiceError({
          code: 'TENANT_CONTAINER_UNAVAILABLE',
          message: 'Tenant service is not ready',
          statusCode: 503,
          publicMessage: 'Tenant service is not ready',
        });
      }

      return tenantContainer;
    },

    markShuttingDown() {
      shuttingDown = true;
    },

    isShuttingDown() {
      return shuttingDown;
    },

    /**
     * @returns {{ ready: boolean, database: string, tenantContainer: string }}
     */
    getReadiness() {
      return {
        ready:
          !shuttingDown &&
          databaseState === DATABASE_STATE.CONNECTED &&
          containerState === CONTAINER_STATE.INITIALIZED,
        database: databaseState,
        tenantContainer: containerState,
      };
    },

    /**
     * Test helper. Returns the runtime to its first-run state. Production code
     * must not call it.
     */
    reset() {
      databaseState = DATABASE_STATE.DISCONNECTED;
      tenantContainer = null;
      containerState = CONTAINER_STATE.UNINITIALIZED;
      shuttingDown = false;
    },
  });
}

// One process-wide runtime. The server lifecycle writes to it and route
// handlers read from it.
const appRuntime = createAppRuntime();

module.exports = {
  createAppRuntime,
  appRuntime,
  DATABASE_STATE,
  CONTAINER_STATE,
};
