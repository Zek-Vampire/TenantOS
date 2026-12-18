'use strict';

const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { loadBackendConfig } = require('./config/runtime');
const { createDatabaseHooks } = require('./tenant-integration');
const { createTenantHandlers } = require('./tenant-handlers');

function start({ modelDefinitions = [], createAuthStorage } = {}) {
  const config = loadBackendConfig();
  if (!config.isProduction) {
    throw new Error('Set NODE_ENV to production for npm start');
  }
  if (!existsSync(join(__dirname, 'server.js'))) {
    throw new Error('Missing Express integration (backend/src/server.js)');
  }
  if (!existsSync(join(__dirname, '../../database/src/index.js'))) {
    throw new Error('Missing database integration (database/src/index.js)');
  }

  const database = require('./database-bindings');
  const { createServerLifecycle } = require('./server');
  const { appRuntime } = require('./runtime/app-runtime');
  const tenantRoutes = require('./routes/tenant.routes');
  const handlers = createTenantHandlers(appRuntime);
  tenantRoutes.get('/config', handlers.publicConfig);

  const lifecycle = createServerLifecycle({
    appConfig: config,
    runtime: appRuntime,
    ...createDatabaseHooks(database, config, modelDefinitions, createAuthStorage),
  });
  lifecycle.start();

  // Importing server.js does not install its CLI signal handlers.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      lifecycle.shutdown({ signal }).catch(() => {
        console.error('Backend shutdown failed');
        process.exitCode = 1;
      });
    });
  }
  return lifecycle;
}

if (require.main === module) start();

module.exports = { start };
