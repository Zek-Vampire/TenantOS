'use strict';

// Validates and parses TENANTOS_TEST_MONGODB_URI for integration tests.
// Never falls back to MONGO_URI or any application configuration.
// Only permits localhost hosts and database names prefixed with tenantos_test_.

const TEST_DATABASE_PREFIX = 'tenantos_test_';
const LOCALHOST_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

class TestUriError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TestUriError';
  }
}

// Normalize an IPv6 loopback address to '::1' for comparison.
function normalizeHostname(hostname) {
  if (!hostname) {
    return hostname;
  }
  // IPv6 loopback may appear as ::1, [::1], or 0:0:0:0:0:0:0:1.
  const normalized = hostname.replace(/^\[|\]$/g, '');
  if (normalized === '::1' || normalized === '0:0:0:0:0:0:0:1' || normalized === '0:0:0:0:0:0:0:0%1') {
    return '::1';
  }
  return normalized;
}

// Validate the test URI without ever printing credentials or full connection strings.
// Returns a safe configuration object with only the database name.
// Throws TestUriError for any invalid input.
function validateTestUri(uri) {
  if (!uri || typeof uri !== 'string' || uri.trim() === '') {
    throw new TestUriError('TENANTOS_TEST_MONGODB_URI is required but was not set');
  }

  const trimmed = uri.trim();

  let url;
  try {
    url = new URL(trimmed);
  } catch {
    throw new TestUriError('TENANTOS_TEST_MONGODB_URI is malformed');
  }

  const protocol = url.protocol;
  if (protocol !== 'mongodb:' && protocol !== 'mongodb+srv:') {
    throw new TestUriError('TENANTOS_TEST_MONGODB_URI must use mongodb:// or mongodb+srv:// scheme');
  }

  // Reject SRV (Atlas) connections explicitly.
  if (protocol === 'mongodb+srv:') {
    throw new TestUriError('TENANTOS_TEST_MONGODB_URI must not use mongodb+srv:// (Atlas SRV) scheme');
  }

  const hostname = url.hostname;
  if (!hostname) {
    throw new TestUriError('TENANTOS_TEST_MONGODB_URI is missing a host');
  }

  const normalizedHost = normalizeHostname(hostname);
  if (!LOCALHOST_HOSTS.has(normalizedHost)) {
    throw new TestUriError('TENANTOS_TEST_MONGODB_URI host must be localhost (127.0.0.1, localhost, or ::1)');
  }

  const pathname = url.pathname || '/';
  const dbName = pathname.replace(/^\//, '');

  if (!dbName) {
    throw new TestUriError('TENANTOS_TEST_MONGODB_URI is missing a database name');
  }

  if (!dbName.startsWith(TEST_DATABASE_PREFIX)) {
    throw new TestUriError(
      `TENANTOS_TEST_MONGODB_URI database name must start with prefix '${TEST_DATABASE_PREFIX}'`
    );
  }

  // Return only safe, non-sensitive configuration. Never include the full
  // connection string or credentials.
  return {
    databaseName: dbName,
    host: normalizedHost,
    protocol,
  };
}

module.exports = {
  validateTestUri,
  TEST_DATABASE_PREFIX,
  TestUriError,
};
