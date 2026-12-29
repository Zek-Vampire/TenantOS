'use strict';

const path = require('path');
const dotenv = require('dotenv');
const { isValidHostname } = require('../utils/tenant-hostname');
const { parseTrustProxy } = require('../utils/trust-proxy');
const { loadAuthConfig } = require('./runtime');

// Load .env from the backend root, independent of the current working directory.
// Outside production the .env file wins over stray shell variables (for example a
// global PORT set by another tool). In production the real process environment wins,
// so a stale .env on the server cannot override deployed settings.
// An explicitly supplied process NODE_ENV must never be overridden by .env: capture
// it before loading and restore it afterwards, while leaving every other key's
// override behaviour unchanged.
const rawNodeEnv = process.env.NODE_ENV;
const explicitNodeEnv =
  typeof rawNodeEnv === 'string' && rawNodeEnv.trim() !== '' ? rawNodeEnv : undefined;

// dotenv is skipped when the caller opts out (for example an isolated
// subprocess test). Normal production loading is unchanged: without the opt-out
// the backend/.env file is loaded exactly as before.
if (process.env.TENANTOS_SKIP_DOTENV !== '1') {
  const overrideEnvFile = (process.env.NODE_ENV || '').trim() !== 'production';
  dotenv.config({
    path: path.resolve(__dirname, '..', '..', '.env'),
    override: overrideEnvFile,
    quiet: true,
  });
}

if (explicitNodeEnv !== undefined) {
  process.env.NODE_ENV = explicitNodeEnv;
}

const errors = [];

const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

const readString = (name, { required = false, fallback, allowed } = {}) => {
  const raw = process.env[name];
  const value = isNonEmptyString(raw) ? raw.trim() : fallback;

  if (value === undefined || value === null || value === '') {
    if (required) {
      errors.push(`${name} is required but was not set.`);
    }
    return undefined;
  }

  if (allowed && !allowed.includes(value)) {
    errors.push(`${name} must be one of: ${allowed.join(', ')}. Received "${value}".`);
    return undefined;
  }

  return value;
};

// Ordinary decimal integer notation only. Surrounding whitespace is trimmed,
// then the text must contain digits only. This rejects "1e3", "0x10", "1.5",
// "-1", "+1" and any other text. Unset, empty or whitespace-only values are
// treated as unset and use the fallback default.
const DECIMAL_INTEGER_PATTERN = /^\d+$/;

const readDecimalInteger = (raw) => {
  const text = raw.trim();

  if (!DECIMAL_INTEGER_PATTERN.test(text)) {
    return null;
  }

  const value = Number(text);

  return Number.isSafeInteger(value) ? value : null;
};

const readPort = (name, fallback) => {
  const raw = process.env[name];

  if (!isNonEmptyString(raw)) {
    return fallback;
  }

  const port = readDecimalInteger(raw);

  if (port === null || port < 1 || port > 65535) {
    errors.push(`${name} must be an integer between 1 and 65535. Received "${raw}".`);
    return undefined;
  }

  return port;
};

const readBoundedInt = (name, fallback, { min, max }) => {
  const raw = process.env[name];

  if (!isNonEmptyString(raw)) {
    return fallback;
  }

  const value = readDecimalInteger(raw);

  if (value === null || value < min || value > max) {
    errors.push(`${name} must be an integer between ${min} and ${max}. Received "${raw}".`);
    return fallback;
  }

  return value;
};

// Comma-separated list, for example "www,api,admin,app".
const readSubdomainList = (name, fallback) => {
  const raw = process.env[name];
  const source = isNonEmptyString(raw) ? raw.trim() : fallback;
  const list = source
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  if (list.length === 0) {
    errors.push(`${name} must contain at least one subdomain.`);
    return [];
  }

  list.forEach((item) => {
    if (!isValidHostname(item)) {
      errors.push(`${name} contains an invalid subdomain "${item}". Use one DNS label per entry.`);
    }
  });

  return [...new Set(list)];
};

const NODE_ENV = readString('NODE_ENV', {
  fallback: 'development',
  allowed: ['development', 'test', 'production', 'staging'],
});

const PORT = readPort('PORT', 5000);
const CLIENT_URL = readString('CLIENT_URL', { required: true });
const ROOT_DOMAIN = String(readString('ROOT_DOMAIN', { fallback: 'tenantos.local' })).toLowerCase();
const RESERVED_SUBDOMAINS = readSubdomainList('RESERVED_SUBDOMAINS', 'www,api,admin,app');

// Express "trust proxy" setting. The default false is safe for local
// development and direct connections: forwarded headers are ignored.
// Production behind a known number of reverse proxies sets the hop count
// (for example 1).
const trustProxyResult = parseTrustProxy(process.env.TRUST_PROXY);
if (!trustProxyResult.ok) {
  errors.push(trustProxyResult.error);
}
const TRUST_PROXY = trustProxyResult.ok ? trustProxyResult.value : false;

// Rate limit settings. Every limiter has its own window and maximum. The
// global defaults keep the existing behavior (100 requests per 15 minutes).
const RATE_LIMIT_WINDOW_DEFAULT_MS = 15 * 60 * 1000;
const RATE_LIMIT_MIN_WINDOW_MS = 1000;
const RATE_LIMIT_MAX_WINDOW_MS = 24 * 60 * 60 * 1000;
const RATE_LIMIT_MAX_VALUE = 1000000;

const readRateLimitWindow = (name) =>
  readBoundedInt(name, RATE_LIMIT_WINDOW_DEFAULT_MS, {
    min: RATE_LIMIT_MIN_WINDOW_MS,
    max: RATE_LIMIT_MAX_WINDOW_MS,
  });

const RATE_LIMIT = Object.freeze({
  global: Object.freeze({
    windowMs: readRateLimitWindow('RATE_LIMIT_GLOBAL_WINDOW_MS'),
    max: readBoundedInt('RATE_LIMIT_GLOBAL_MAX', 100, { min: 1, max: RATE_LIMIT_MAX_VALUE }),
  }),
  auth: Object.freeze({
    windowMs: readRateLimitWindow('RATE_LIMIT_AUTH_WINDOW_MS'),
    max: readBoundedInt('RATE_LIMIT_AUTH_MAX', 20, { min: 1, max: RATE_LIMIT_MAX_VALUE }),
  }),
  tenant: Object.freeze({
    windowMs: readRateLimitWindow('RATE_LIMIT_TENANT_WINDOW_MS'),
    max: readBoundedInt('RATE_LIMIT_TENANT_MAX', 60, { min: 1, max: RATE_LIMIT_MAX_VALUE }),
  }),
  sensitiveWrite: Object.freeze({
    windowMs: readRateLimitWindow('RATE_LIMIT_WRITE_WINDOW_MS'),
    max: readBoundedInt('RATE_LIMIT_WRITE_MAX', 30, { min: 1, max: RATE_LIMIT_MAX_VALUE }),
  }),
});

// MongoDB settings for the master tenant registry. They are optional for now:
// this milestone only adds the database layer, so the API must still boot and
// the unit tests must still run without a database. The server bootstrap
// milestone will make them required.
const MONGO_URI = readString('MONGO_URI');
const MONGO_DB_NAME = readString('MONGO_DB_NAME');

if (!isValidHostname(ROOT_DOMAIN)) {
  errors.push(
    `ROOT_DOMAIN must be a valid hostname without a port or path. Received "${ROOT_DOMAIN}".`
  );
}

// CORS needs a valid origin URL. Reject malformed values early.
const isHttpUrl = (value) => {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

if (CLIENT_URL && !isHttpUrl(CLIENT_URL)) {
  errors.push(`CLIENT_URL must be a valid http(s) URL. Received "${CLIENT_URL}".`);
}

// Only the scheme and parseability are checked. The value is never echoed back,
// because a connection string can contain a password.
const isMongoUri = (value) => {
  if (typeof value !== 'string') {
    return false;
  }

  if (!value.startsWith('mongodb://') && !value.startsWith('mongodb+srv://')) {
    return false;
  }

  try {
    return Boolean(new URL(value));
  } catch {
    return false;
  }
};

// MongoDB database names are 1-64 bytes and cannot contain spaces or
// /\\. "$*<>:|? characters.
const MONGO_DB_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

if (MONGO_URI !== undefined && !isMongoUri(MONGO_URI)) {
  errors.push('MONGO_URI must be a mongodb:// or mongodb+srv:// connection string.');
}

if (MONGO_DB_NAME !== undefined && !MONGO_DB_NAME_PATTERN.test(MONGO_DB_NAME)) {
  errors.push(
    'MONGO_DB_NAME must be 1-64 characters and use only letters, digits, "_" or "-".'
  );
}

// A half-configured database is a configuration mistake, not a disabled feature.
if ((MONGO_URI === undefined) !== (MONGO_DB_NAME === undefined)) {
  errors.push('MONGO_URI and MONGO_DB_NAME must be set together.');
}

// Authentication settings follow Siddharth's runtime contract. Production
// requires them. In development and test they are optional, but setting any
// AUTH_* value requires the complete valid set. Values are never logged or
// included in configuration errors.
const AUTH_ENV_KEYS = [
  'AUTH_JWT_SECRET',
  'AUTH_REFRESH_TOKEN_PEPPER',
  'AUTH_JWT_ISSUER',
  'AUTH_JWT_AUDIENCE',
  'AUTH_ACCESS_TOKEN_TTL',
  'AUTH_REFRESH_TOKEN_TTL_DAYS',
];
const authRequested = AUTH_ENV_KEYS.some((name) => process.env[name] !== undefined);
let AUTH_CONFIG;

if (NODE_ENV === 'production' || authRequested) {
  try {
    AUTH_CONFIG = loadAuthConfig(process.env);
  } catch {
    errors.push(
      'Authentication configuration is invalid. Check AUTH_JWT_SECRET, AUTH_REFRESH_TOKEN_PEPPER, AUTH_JWT_ISSUER, AUTH_JWT_AUDIENCE, AUTH_ACCESS_TOKEN_TTL and AUTH_REFRESH_TOKEN_TTL_DAYS.'
    );
  }
}

if (errors.length > 0) {
  throw new Error(
    [
      'Invalid environment configuration:',
      ...errors.map((message) => `  - ${message}`),
      'Check backend/.env against backend/.env.example.',
    ].join('\n')
  );
}

const configValues = {
  env: NODE_ENV,
  isDevelopment: NODE_ENV === 'development',
  isProduction: NODE_ENV === 'production',
  isTest: NODE_ENV === 'test',
  isStaging: NODE_ENV === 'staging',
  port: PORT,
  clientUrl: CLIENT_URL,
  rootDomain: ROOT_DOMAIN,
  reservedSubdomains: Object.freeze(RESERVED_SUBDOMAINS),
  trustProxy: TRUST_PROXY,
  mongoUri: MONGO_URI,
  mongoDbName: MONGO_DB_NAME,
  apiPrefix: '/api/v1',
  rateLimit: Object.freeze({
    // Kept for compatibility: these equal the global limiter values.
    windowMs: RATE_LIMIT.global.windowMs,
    max: RATE_LIMIT.global.max,
    global: RATE_LIMIT.global,
    auth: RATE_LIMIT.auth,
    tenant: RATE_LIMIT.tenant,
    sensitiveWrite: RATE_LIMIT.sensitiveWrite,
  }),
};

// Keep the validated authentication object out of JSON snapshots and spreads.
Object.defineProperty(configValues, 'auth', { value: AUTH_CONFIG });
const config = Object.freeze(configValues);

module.exports = config;
