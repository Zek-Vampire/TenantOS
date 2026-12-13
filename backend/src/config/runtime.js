'use strict';

// Read only shared runtime fields. Hostname policy belongs to Express.
function loadRuntimeConfig(source = process.env) {
  const { NODE_ENV: env = 'development', PORT, CLIENT_URL } = source;
  if (!['development', 'test', 'production'].includes(env)) {
    throw new Error('NODE_ENV must be development, test or production');
  }

  const isProduction = env === 'production';
  if (isProduction && PORT === undefined) {
    throw new Error('PORT is required in production');
  }
  const port = PORT === undefined ? '5000' : PORT;
  if (typeof port !== 'string' || !/^[0-9]+$/.test(port) ||
      Number(port) < 1 || Number(port) > 65535) {
    throw new Error('PORT must be a decimal integer from 1 to 65535');
  }

  if (isProduction && CLIENT_URL === undefined) {
    throw new Error('CLIENT_URL is required in production');
  }
  const clientUrl = CLIENT_URL === undefined ? 'http://tenantos.local:5173' : CLIENT_URL;
  const url = typeof clientUrl === 'string' ? URL.parse(clientUrl) : null;
  if (!url || !/^https?:\/\/[^\s\\/?#@]+\/?$/i.test(clientUrl) ||
      url.port === '0' || (isProduction && url.protocol !== 'https:')) {
    throw new Error('CLIENT_URL must be an HTTP(S) origin without credentials or paths (HTTPS in production)');
  }

  return Object.freeze({
    env,
    isDevelopment: env === 'development',
    isTest: env === 'test',
    isProduction,
    port: Number(port),
    clientUrl: url.origin,
  });
}

if (require.main === module) {
  loadRuntimeConfig();
}

module.exports = { loadRuntimeConfig };
