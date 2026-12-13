'use strict';

const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { loadRuntimeConfig } = require('./config/runtime');

if (!loadRuntimeConfig().isProduction) {
  throw new Error('Set NODE_ENV to production for npm start');
}

// Member 1 owns the HTTP entry point. Never substitute test repositories.
if (!existsSync(join(__dirname, 'server.js'))) {
  throw new Error('Cannot start HTTP service until Member 1 supplies src/server.js');
}
require('./server.js');
