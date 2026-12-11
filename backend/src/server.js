'use strict';

const app = require('./app');
const config = require('./config/env');

const server = app.listen(config.port, () => {
  console.log(
    `[TenantOS] API running in ${config.env} mode on http://localhost:${config.port}${config.apiPrefix}`
  );
});

const shutdown = (signal) => {
  console.log(`[TenantOS] ${signal} received. Closing HTTP server...`);

  // Stop accepting new connections, then let in-flight requests finish.
  server.close((error) => {
    if (error) {
      console.error('[TenantOS] Error while closing HTTP server:', error.message);
      process.exit(1);
    }

    console.log('[TenantOS] HTTP server closed. Exiting.');
    process.exit(0);
  });

  // Never hang forever on stuck connections.
  setTimeout(() => {
    console.error('[TenantOS] Shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10_000).unref();
};

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[TenantOS] Port ${config.port} is already in use. Set PORT to another value.`);
  } else {
    console.error('[TenantOS] Failed to start HTTP server:', error.message);
  }

  process.exit(1);
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('[TenantOS] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('[TenantOS] Uncaught exception:', error.message);
  shutdown('uncaughtException');
});
