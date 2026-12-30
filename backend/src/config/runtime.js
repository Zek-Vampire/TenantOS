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

function isDatabaseName(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}

const authKeys = [
  'AUTH_JWT_SECRET', 'AUTH_REFRESH_TOKEN_PEPPER', 'AUTH_JWT_ISSUER',
  'AUTH_JWT_AUDIENCE', 'AUTH_ACCESS_TOKEN_TTL', 'AUTH_REFRESH_TOKEN_TTL_DAYS',
];

function loadAuthConfig(source = process.env) {
  const {
    AUTH_JWT_SECRET: secret, AUTH_REFRESH_TOKEN_PEPPER: pepper,
    AUTH_JWT_ISSUER: issuer = 'tenantos', AUTH_JWT_AUDIENCE: audience = 'tenantos-api',
    AUTH_ACCESS_TOKEN_TTL: ttl = '15m', AUTH_REFRESH_TOKEN_TTL_DAYS: days = '7',
  } = source;
  if (typeof ttl !== 'string' || !/^[1-9]\d{0,3}m$/.test(ttl) ||
      typeof days !== 'string' || !/^[1-9]\d{0,2}$/.test(days)) {
    throw new Error('Invalid authentication duration');
  }
  return validateAuthConfig({
    secret, pepper, issuer, audience, seconds: Number(ttl.slice(0, -1)) * 60, days: Number(days),
  });
}

function validateAuthConfig({ secret, pepper, issuer, audience, seconds, days }) {
  const strong = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value) &&
    Buffer.from(value, 'base64url').toString('base64url') === value && new Set(value).size >= 12;
  if (!strong(secret) || !strong(pepper) || secret === pepper ||
      ![issuer, audience].every(value => typeof value === 'string' && /^\S{1,256}$/.test(value)) ||
      !Number.isInteger(seconds) || seconds % 60 !== 0 || seconds < 60 || seconds > 9999 * 60 ||
      !Number.isInteger(days) || days < 1 || days > 999) {
    throw new Error('Invalid authentication configuration');
  }
  return Object.freeze(Object.defineProperties({
    issuer, audience, seconds, days,
  }, { secret: { value: secret }, pepper: { value: pepper } }));
}

// Keep credentials out of the shared runtime snapshot and JSON output.
function loadBackendConfig(source = process.env) {
  const runtime = loadRuntimeConfig(source);
  const billing = require('../modules/billing').loadBillingConfig(source);
  const auth = runtime.isProduction || authKeys.some(key => source[key] !== undefined)
    ? loadAuthConfig(source) : undefined;
  const { MONGO_URI: uri, MONGO_DB_NAME: name } = source;
  if (!runtime.isProduction && uri === undefined && name === undefined) {
    if (billing) throw new Error('Billing requires database configuration');
    return auth ? Object.freeze(Object.defineProperty({ ...runtime }, 'auth', { value: auth })) : runtime;
  }
  if (typeof uri !== 'string' || !/^mongodb(?:\+srv)?:\/\/[^\s/?#]+(?:[/?][^\s#]*)?$/.test(uri) ||
      !URL.parse(uri)?.hostname) {
    throw new Error('MONGO_URI must be a MongoDB connection URI');
  }
  if (!isDatabaseName(name)) {
    throw new Error('MONGO_DB_NAME must contain 1-64 letters, digits, underscores or hyphens');
  }
  return Object.freeze(Object.defineProperties({ ...runtime }, {
    auth: { value: auth },
    billing: { value: billing },
    mongoUri: { value: uri },
    mongoDbName: { value: name },
  }));
}

function loadApplicationConfig() {
  // Godson owns dotenv. Import his environment module before reading process.env.
  if (require('node:fs').existsSync(require('node:path').join(__dirname, 'env.js'))) {
    require('./env');
  }
  return loadBackendConfig();
}

module.exports = { loadApplicationConfig, loadRuntimeConfig, loadBackendConfig, loadAuthConfig, validateAuthConfig, isDatabaseName };

if (require.main === module) {
  if (process.argv.includes('--backend')) loadApplicationConfig();
  else loadRuntimeConfig();
}
