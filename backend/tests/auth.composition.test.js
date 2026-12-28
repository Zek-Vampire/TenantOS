'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { composeAuth } = require('../src/modules/auth/index');
const { createTokenService } = require('../src/modules/auth/access');

const makeSecret = (label) =>
  crypto.createHash('sha256').update(label).digest('base64url');

const VALID_CONFIG = Object.freeze({
  secret: makeSecret('composition-test-jwt-secret'),
  pepper: makeSecret('composition-test-refresh-pepper'),
  issuer: 'tenantos',
  audience: 'tenantos-api',
  seconds: 900,
  days: 7,
});

function makeValidStorage() {
  return Object.freeze({
    identityRepository: Object.freeze({
      findById: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }),
      findByEmail: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active', passwordHash: 'hash' }),
      create: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }),
    }),
    registrationPolicy: async () => ({ allowed: true, name: 'Approved User' }),
    membershipRepositoryProvider: async () => Object.freeze({
      findByUserId: async () => ({ userId: 'user-1', status: 'active', role: 'member' }),
      create: async () => ({ userId: 'user-1', status: 'active', role: 'member' }),
    }),
    sessionRepositoryProvider: async () => Object.freeze({
      create: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      findById: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      findByRefreshTokenHash: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      rotate: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: null }),
      revoke: async () => ({ sessionId: 'session-1', userId: 'user-1', expiresAt: new Date(Date.now() + 120000), revokedAt: new Date() }),
    }),
    withRegistration: async ({ tenantId }, write) => {
      const identityRepository = Object.freeze({ create: async () => ({ id: 'user-1', email: 'user@example.com', status: 'active' }) });
      const membershipRepository = Object.freeze({ create: async ({ userId, tenantId: t, role, status }) => ({ tenantId: t, userId, role, status }) });
      return write({ identityRepository, membershipRepository });
    },
  });
}

test('composeAuth: creates an auth service with valid storage and configuration', async () => {
  const storage = makeValidStorage();
  const config = VALID_CONFIG;

  const service = composeAuth(storage, config);

  assert.ok(service, 'service should be defined');
  assert.equal(Object.isFrozen(service), true, 'service should be frozen');
});

test('composeAuth: returned service exposes the expected public methods', async () => {
  const service = composeAuth(makeValidStorage(), VALID_CONFIG);

  const expectedMethods = [
    'registerUser',
    'login',
    'refreshSession',
    'logoutSession',
    'verifyAccessToken',
    'getPrincipal',
    'getCurrentUser',
    'authenticateAccessToken',
  ];

  for (const method of expectedMethods) {
    assert.equal(typeof service[method], 'function', `method ${method} should be a function`);
  }
});

test('composeAuth: missing storage throws CONFIGURATION_ERROR', () => {
  assert.throws(
    () => composeAuth(undefined, VALID_CONFIG),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      assert.equal(error.getPublicMessage(), 'Authentication unavailable');
      return true;
    }
  );
});

test('composeAuth: missing configuration throws CONFIGURATION_ERROR', () => {
  assert.throws(
    () => composeAuth(makeValidStorage(), undefined),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      assert.equal(error.getPublicMessage(), 'Authentication unavailable');
      return true;
    }
  );
});

test('composeAuth: missing both storage and configuration throws CONFIGURATION_ERROR', () => {
  assert.throws(
    () => composeAuth(undefined, undefined),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: invalid configuration (weak secret) throws CONFIGURATION_ERROR', () => {
  const storage = makeValidStorage();
  const badConfig = {
    ...VALID_CONFIG,
    secret: 'short-secret',
  };

  assert.throws(
    () => composeAuth(storage, badConfig),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      assert.equal(error.getPublicMessage(), 'Authentication unavailable');
      return true;
    }
  );
});

test('composeAuth: invalid configuration (weak pepper) throws CONFIGURATION_ERROR', () => {
  const storage = makeValidStorage();
  const badConfig = {
    ...VALID_CONFIG,
    pepper: 'weak-pepper',
  };

  assert.throws(
    () => composeAuth(storage, badConfig),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: invalid configuration (secret equals pepper) throws CONFIGURATION_ERROR', () => {
  const storage = makeValidStorage();
  const shared = makeSecret('shared-secret');
  const badConfig = { ...VALID_CONFIG, secret: shared, pepper: shared };

  assert.throws(
    () => composeAuth(storage, badConfig),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: invalid configuration (seconds not divisible by 60) throws CONFIGURATION_ERROR', () => {
  const storage = makeValidStorage();
  const badConfig = { ...VALID_CONFIG, seconds: 901 };

  assert.throws(
    () => composeAuth(storage, badConfig),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: invalid configuration (days out of range) throws CONFIGURATION_ERROR', () => {
  const storage = makeValidStorage();
  const badConfig = { ...VALID_CONFIG, days: 0 };

  assert.throws(
    () => composeAuth(storage, badConfig),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: missing required storage dependency (identityRepository) throws CONFIGURATION_ERROR', () => {
  const storage = makeValidStorage();
  const { identityRepository, ...rest } = storage;

  assert.throws(
    () => composeAuth(rest, VALID_CONFIG),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: missing required storage dependency (membershipRepositoryProvider) throws CONFIGURATION_ERROR', () => {
  const storage = makeValidStorage();
  const { membershipRepositoryProvider, ...rest } = storage;

  assert.throws(
    () => composeAuth(rest, VALID_CONFIG),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: missing required storage dependency (sessionRepositoryProvider) throws CONFIGURATION_ERROR', () => {
  const storage = makeValidStorage();
  const { sessionRepositoryProvider, ...rest } = storage;

  assert.throws(
    () => composeAuth(rest, VALID_CONFIG),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: missing required storage dependency (registrationPolicy) is validated lazily at registerUser time', async () => {
  const storage = makeValidStorage();
  const { registrationPolicy, ...rest } = storage;

  const service = composeAuth(rest, VALID_CONFIG);
  assert.equal(typeof service.registerUser, 'function');

  await assert.rejects(
    () => service.registerUser({ email: 'new@example.com', password: 'password12345', tenantId: 'tenant-acme-001' }),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: missing required storage dependency (withRegistration) is validated lazily at registerUser time', async () => {
  const storage = makeValidStorage();
  const { withRegistration, ...rest } = storage;

  const service = composeAuth(rest, VALID_CONFIG);
  assert.equal(typeof service.registerUser, 'function');

  await assert.rejects(
    () => service.registerUser({ email: 'new@example.com', password: 'password12345', tenantId: 'tenant-acme-001' }),
    (error) => {
      assert.equal(error.code, 'AUTH_CONFIGURATION_ERROR');
      assert.equal(error.statusCode, 500);
      return true;
    }
  );
});

test('composeAuth: does not mutate the supplied storage object', () => {
  const storage = makeValidStorage();
  const config = VALID_CONFIG;

  const storageBefore = JSON.stringify(storage);
  const configBefore = JSON.stringify(config);

  composeAuth(storage, config);

  assert.equal(JSON.stringify(storage), storageBefore);
  assert.equal(JSON.stringify(config), configBefore);
});

test('composeAuth: does not mutate the supplied configuration object', () => {
  const storage = makeValidStorage();
  const config = VALID_CONFIG;

  composeAuth(storage, config);

  assert.equal(Object.isFrozen(config), true);
  assert.equal(Object.hasOwn(config, 'secret'), true);
  assert.equal(Object.hasOwn(config, 'pepper'), true);
});

test('composeAuth: repeated composition calls create independent service instances', async () => {
  const storage = makeValidStorage();
  const config = VALID_CONFIG;

  const service1 = composeAuth(storage, config);
  const service2 = composeAuth(storage, config);

  assert.notStrictEqual(service1, service2);
  assert.notStrictEqual(service1.authenticateAccessToken, service2.authenticateAccessToken);
  assert.equal(typeof service1.authenticateAccessToken, 'function');
  assert.equal(typeof service2.authenticateAccessToken, 'function');
});

test('composeAuth: service exposes frozen auth methods', async () => {
  const service = composeAuth(makeValidStorage(), VALID_CONFIG);

  assert.equal(Object.isFrozen(service), true);
  assert.equal(Object.keys(service).length, 9);
});
