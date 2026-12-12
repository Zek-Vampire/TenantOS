'use strict';

const path = require('path');
const dotenv = require('dotenv');
const { isValidHostname } = require('../utils/tenant-hostname');

// Load .env from the backend root, independent of the current working directory.
// Outside production the .env file wins over stray shell variables (for example a
// global PORT set by another tool). In production the real process environment wins,
// so a stale .env on the server cannot override deployed settings.
const overrideEnvFile = (process.env.NODE_ENV || '').trim() !== 'production';
dotenv.config({
  path: path.resolve(__dirname, '..', '..', '.env'),
  override: overrideEnvFile,
  quiet: true,
});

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

const readPort = (name, fallback) => {
  const raw = process.env[name];

  if (!isNonEmptyString(raw)) {
    return fallback;
  }

  const port = Number(raw.trim());

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push(`${name} must be an integer between 1 and 65535. Received "${raw}".`);
    return undefined;
  }

  return port;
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
  allowed: ['development', 'test', 'production'],
});

const PORT = readPort('PORT', 5000);
const CLIENT_URL = readString('CLIENT_URL', { required: true });
const ROOT_DOMAIN = String(readString('ROOT_DOMAIN', { fallback: 'tenantos.local' })).toLowerCase();
const RESERVED_SUBDOMAINS = readSubdomainList('RESERVED_SUBDOMAINS', 'www,api,admin,app');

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

if (errors.length > 0) {
  throw new Error(
    [
      'Invalid environment configuration:',
      ...errors.map((message) => `  - ${message}`),
      'Check backend/.env against backend/.env.example.',
    ].join('\n')
  );
}

const config = Object.freeze({
  env: NODE_ENV,
  isDevelopment: NODE_ENV === 'development',
  isProduction: NODE_ENV === 'production',
  isTest: NODE_ENV === 'test',
  port: PORT,
  clientUrl: CLIENT_URL,
  rootDomain: ROOT_DOMAIN,
  reservedSubdomains: Object.freeze(RESERVED_SUBDOMAINS),
  apiPrefix: '/api/v1',
  rateLimit: Object.freeze({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // requests per window per IP
  }),
});

module.exports = config;
