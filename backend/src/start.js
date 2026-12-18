'use strict';

const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { loadApplicationConfig } = require('./config/runtime');
const { createDatabaseHooks } = require('./tenant-integration');
const { createTenantHandlers } = require('./tenant-handlers');

function start({ modelDefinitions, createAuthStorage, registrationPolicy, development = false } = {}) {
  const config = loadApplicationConfig();
  if (!config.isProduction && !(development && config.isDevelopment)) {
    throw new Error('Set NODE_ENV to production for npm start');
  }
  if (!existsSync(join(__dirname, 'server.js'))) {
    throw new Error('Missing Express integration (backend/src/server.js)');
  }
  if (!existsSync(join(__dirname, '../../database/src/index.js'))) {
    throw new Error('Missing database integration (database/src/index.js)');
  }

  const database = require('./database-bindings');
  const definitions = modelDefinitions ?? (config.auth ? database.authModelDefinitions : []);
  if (!Array.isArray(definitions) || (config.auth && !createAuthStorage &&
      !['Membership', 'Session'].every(name => definitions.some(item => item?.name === name && item.schema)))) {
    throw new Error('Missing database.authModelDefinitions for Membership and Session');
  }
  const { createServerLifecycle } = require('./server');
  const { appRuntime } = require('./runtime/app-runtime');
  const tenantRoutes = require('./routes/tenant.routes');
  const handlers = createTenantHandlers(appRuntime);
  tenantRoutes.get('/config', handlers.publicConfig);

  const lifecycle = createServerLifecycle({
    appConfig: config,
    runtime: appRuntime,
    ...createDatabaseHooks(database, config, definitions, createAuthStorage, registrationPolicy),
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

if (require.main === module) start({ development: process.argv.includes('--dev') });

module.exports = { start };
