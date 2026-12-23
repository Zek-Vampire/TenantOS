'use strict';

const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { loadApplicationConfig } = require('./config/runtime');
const { createDatabaseHooks } = require('./tenant-integration');
const { createTenantHandlers } = require('./tenant-handlers');

let started = false;

function start({ modelDefinitions, createAuthStorage, registrationPolicy, development = false } = {}) {
  if (started) throw new Error('Backend startup already initiated');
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
  // The package index does not yet re-export its model's canonical validator.
  const { normalizeFrontendOrigin } = require('../../database/src/models/tenant.model');
  const { createServerLifecycle } = require('./server');
  const { appRuntime } = require('./runtime/app-runtime');
  const tenantRoutes = require('./routes/tenant.routes');
  const { registryTenantResolution } = require('./middleware/tenant-resolution.middleware');
  const { authenticate } = require('./middleware/auth.middleware');
  const { requireRole } = require('./middleware/authorization.middleware');
  const { OWNER, ADMIN } = require('./modules/auth/roles');
  const handlers = createTenantHandlers(appRuntime);

  // Production registration goes through the trusted worker only, even if
  // a development fixture supplies a permissive public registration policy.
  const hooks = createDatabaseHooks({ ...database, normalizeFrontendOrigin }, config,
    modelDefinitions, createAuthStorage, config.isProduction ? undefined : registrationPolicy);
  const server = createServerLifecycle({
    appConfig: config,
    runtime: appRuntime,
    ...hooks,
  });
  const lifecycle = withCleanupStatus(server, hooks);
  started = true;
  tenantRoutes.get('/config', handlers.publicConfig);
  // authenticate verifies the five-field principal and its tenant binding.
  tenantRoutes.patch('/frontend-origin', registryTenantResolution, authenticate,
    requireRole(OWNER, ADMIN), handlers.updateFrontendOrigin);
  lifecycle.start();

  // Importing server.js does not install its CLI signal handlers.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      lifecycle.shutdown({ signal }).then(result => {
        if (!result?.ok) process.exitCode = 1;
      }).catch(() => {
        console.error('Backend shutdown failed');
        process.exitCode = 1;
      });
    });
  }
  return lifecycle;
}

// The published server logs hook errors but can still resolve with ok:true.
// Preserve its orchestration and surface any failed hook to this entry point.
function withCleanupStatus(server, hooks) {
  let shutdown;
  return {
    ...server,
    shutdown(options) {
      return shutdown ??= server.shutdown(options).then(result => {
        const failures = hooks.getCleanupFailures();
        return failures.length ? { ...result, ok: false, cleanupFailures: failures } : result;
      });
    },
  };
}

if (require.main === module) start({ development: process.argv.includes('--dev') });

module.exports = { start, withCleanupStatus };
