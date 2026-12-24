'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const express = require('express');

const config = require('../src/config/env');
const app = require('../src/app');
const errorHandler = require('../src/middleware/error.middleware');
const { ServiceError } = require('../src/utils/service-error');
const { failure } = require('../src/modules/auth/errors');
const { createTenantService } = require('../src/modules/tenant/tenant.service');
const { createBrandingService } = require('../src/modules/tenant/branding.service');

// --- Production-mode test helper -------------------------------------------

// Forces NODE_ENV=production, clears the require cache for config and the error
// middleware, re-requires them so config.isProduction is true, runs the test
// callback, then restores the original environment and module cache. This lets
// us assert production-specific error-handling behaviour (masked messages, no
// stack traces) even when the test suite runs in development mode.
function withProductionConfig(fn) {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalClientUrl = process.env.CLIENT_URL;
  const originalPort = process.env.PORT;
  const originalAuthEnv = {};

  // Production requires AUTH_* env vars (runtime.js line 49). Set minimal valid
  // values so config loads successfully in production mode.
  const authKeys = [
    'AUTH_JWT_SECRET',
    'AUTH_REFRESH_TOKEN_PEPPER',
    'AUTH_JWT_ISSUER',
    'AUTH_JWT_AUDIENCE',
    'AUTH_ACCESS_TOKEN_TTL',
    'AUTH_REFRESH_TOKEN_TTL_DAYS',
  ];

  // Strong secrets: 43-char base64url strings with >=12 unique chars
  const strongSecret = crypto.randomBytes(32).toString('base64url');
  const strongPepper = crypto.randomBytes(32).toString('base64url');

  for (const key of authKeys) {
    originalAuthEnv[key] = process.env[key];
    if (key === 'AUTH_JWT_SECRET') process.env[key] = strongSecret;
    else if (key === 'AUTH_REFRESH_TOKEN_PEPPER') process.env[key] = strongPepper;
    else if (key === 'AUTH_ACCESS_TOKEN_TTL') process.env[key] = '15m';
    else if (key === 'AUTH_REFRESH_TOKEN_TTL_DAYS') process.env[key] = '7';
    else process.env[key] = 'tenantos';
  }

  process.env.NODE_ENV = 'production';
  process.env.PORT = '5000';
  process.env.CLIENT_URL = 'https://tenantos.local:5173';

  const configPath = require.resolve('../src/config/env');
  const errorMiddlewarePath = require.resolve('../src/middleware/error.middleware');

  delete require.cache[configPath];
  delete require.cache[errorMiddlewarePath];

  const productionConfig = require('../src/config/env');
  const productionErrorHandler = require('../src/middleware/error.middleware');

  try {
    return fn(productionConfig, productionErrorHandler);
  } finally {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalClientUrl === undefined) {
      delete process.env.CLIENT_URL;
    } else {
      process.env.CLIENT_URL = originalClientUrl;
    }
    if (originalPort === undefined) {
      delete process.env.PORT;
    } else {
      process.env.PORT = originalPort;
    }

    for (const key of authKeys) {
      if (originalAuthEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalAuthEnv[key];
      }
    }

    delete require.cache[configPath];
    delete require.cache[errorMiddlewarePath];
    require('../src/config/env');
    require('../src/middleware/error.middleware');
  }
}

// --- Test-mode test helper --------------------------------------------------

function withTestConfig(fn) {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalClientUrl = process.env.CLIENT_URL;
  const originalPort = process.env.PORT;

  process.env.NODE_ENV = 'test';
  process.env.PORT = '5000';
  process.env.CLIENT_URL = 'http://tenantos.local:5173';

  const configPath = require.resolve('../src/config/env');
  const errorMiddlewarePath = require.resolve('../src/middleware/error.middleware');

  delete require.cache[configPath];
  delete require.cache[errorMiddlewarePath];

  const testConfig = require('../src/config/env');
  const testErrorHandler = require('../src/middleware/error.middleware');

  try {
    return fn(testConfig, testErrorHandler);
  } finally {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalClientUrl === undefined) {
      delete process.env.CLIENT_URL;
    } else {
      process.env.CLIENT_URL = originalClientUrl;
    }
    if (originalPort === undefined) {
      delete process.env.PORT;
    } else {
      process.env.PORT = originalPort;
    }

    delete require.cache[configPath];
    delete require.cache[errorMiddlewarePath];
    require('../src/config/env');
    require('../src/middleware/error.middleware');
  }
}

// --- Staging-mode test helper ----------------------------------------------

// Mirrors withProductionConfig: staging must sanitize errors like production
// (generic 500, no stack, no secrets). Staging requires the same AUTH_* values
// as production to load a valid config.
function withStagingConfig(fn) {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalClientUrl = process.env.CLIENT_URL;
  const originalPort = process.env.PORT;
  const originalAuthEnv = {};

  const authKeys = [
    'AUTH_JWT_SECRET',
    'AUTH_REFRESH_TOKEN_PEPPER',
    'AUTH_JWT_ISSUER',
    'AUTH_JWT_AUDIENCE',
    'AUTH_ACCESS_TOKEN_TTL',
    'AUTH_REFRESH_TOKEN_TTL_DAYS',
  ];

  const strongSecret = crypto.randomBytes(32).toString('base64url');
  const strongPepper = crypto.randomBytes(32).toString('base64url');

  for (const key of authKeys) {
    originalAuthEnv[key] = process.env[key];
    if (key === 'AUTH_JWT_SECRET') process.env[key] = strongSecret;
    else if (key === 'AUTH_REFRESH_TOKEN_PEPPER') process.env[key] = strongPepper;
    else if (key === 'AUTH_ACCESS_TOKEN_TTL') process.env[key] = '15m';
    else if (key === 'AUTH_REFRESH_TOKEN_TTL_DAYS') process.env[key] = '7';
    else process.env[key] = 'tenantos';
  }

  process.env.NODE_ENV = 'staging';
  process.env.PORT = '5000';
  process.env.CLIENT_URL = 'https://tenantos.local:5173';

  const configPath = require.resolve('../src/config/env');
  const errorMiddlewarePath = require.resolve('../src/middleware/error.middleware');

  delete require.cache[configPath];
  delete require.cache[errorMiddlewarePath];

  const stagingConfig = require('../src/config/env');
  const stagingErrorHandler = require('../src/middleware/error.middleware');

  try {
    return fn(stagingConfig, stagingErrorHandler);
  } finally {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalClientUrl === undefined) {
      delete process.env.CLIENT_URL;
    } else {
      process.env.CLIENT_URL = originalClientUrl;
    }
    if (originalPort === undefined) {
      delete process.env.PORT;
    } else {
      process.env.PORT = originalPort;
    }

    for (const key of authKeys) {
      if (originalAuthEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalAuthEnv[key];
      }
    }

    delete require.cache[configPath];
    delete require.cache[errorMiddlewarePath];
    require('../src/config/env');
    require('../src/middleware/error.middleware');
  }
}

function makeTestApp(routes) {
  let handler;
  withTestConfig((testConfig, testErrorHandler) => {
    const mini = express();
    mini.use(express.json({ limit: '1kb' }));

    for (const [routePath, routeHandler] of Object.entries(routes)) {
      mini.all(routePath, routeHandler);
    }

    mini.use(testErrorHandler);
    handler = mini;
  });

  return handler;
}

function makeProductionApp(routes) {
  let handler;
  withProductionConfig((productionConfig, productionErrorHandler) => {
    const mini = express();
    mini.use(express.json({ limit: '1kb' }));

    for (const [routePath, routeHandler] of Object.entries(routes)) {
      mini.all(routePath, routeHandler);
    }

    mini.use(productionErrorHandler);
    handler = mini;
  });

  return handler;
}

function makeStagingApp(routes) {
  let handler;
  withStagingConfig((stagingConfig, stagingErrorHandler) => {
    const mini = express();
    mini.use(express.json({ limit: '1kb' }));

    for (const [routePath, routeHandler] of Object.entries(routes)) {
      mini.all(routePath, routeHandler);
    }

    mini.use(stagingErrorHandler);
    handler = mini;
  });

  return handler;
}

// --- helpers -------------------------------------------------------------

const makeSecret = (label) => crypto.createHash('sha256').update(label).digest('base64url');

const SECRET_PASSWORD = 's3cret-p4ss';
const SECRET_TOKEN = 'tok_live_abc123';
const FAKE_URI = `mongodb://admin:${SECRET_PASSWORD}@10.1.2.3:27017/private_db`;

function request(port, { path: requestPath, method = 'GET', host = 'tenantos.local', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const allHeaders = { Host: host, Connection: 'close', ...headers };

    if (body !== undefined) {
      allHeaders['Content-Type'] = 'application/json';
      allHeaders['Content-Length'] = Buffer.byteLength(body);
    }

    const req = http.request(
      { host: '127.0.0.1', port, path: requestPath, method, headers: allHeaders },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, body: parsed, raw });
        });
      }
    );

    req.on('error', reject);

    if (body !== undefined) {
      req.write(body);
    }

    req.end();
  });
}

async function call(target, requestPath, options = {}) {
  const server = target.listen(0, '127.0.0.1');

  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    return await request(server.address().port, { path: requestPath, ...options });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function callQuiet(target, requestPath, options) {
  const original = console.error;
  console.error = () => {};

  try {
    return await call(target, requestPath, options);
  } finally {
    console.error = original;
  }
}

function makeApp(routes) {
  const mini = express();
  mini.use(express.json({ limit: '1kb' }));

  for (const [routePath, handler] of Object.entries(routes)) {
    mini.all(routePath, handler);
  }

  mini.use(errorHandler);
  return mini;
}

const errorBody = (response) => response.body.error;

// --- Helpers ---

function makeTenantRepository(behavior) {
  return Object.freeze({
    findBySlug: behavior,
  });
}

function makeAuthFailure() {
  return failure('REPOSITORY_FAILURE', undefined, 'database connection failed for private_db');
}

function tenantInactiveLegacy() {
  return new ServiceError({
    code: 'TENANT_INACTIVE',
    message: 'Tenant is not active for private_db',
    statusCode: 403,
  });
}

function unexpectedRepoError() {
  return new Error(`repository exploded ${FAKE_URI} password=${SECRET_PASSWORD}`);
}

// --- Test group 1: Member 2 tenant service error propagation ---

test('error propagation: tenant service TENANT_NOT_FOUND passes through Express handler', async () => {
  const repo = makeTenantRepository(async () => null);
  const service = createTenantService({ tenantRepository: repo });

  const mini = makeApp({
    '/tenant': async () => {
      await service.getTenantBySlug('acme');
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 404);
  assert.equal(errorBody(response).code, 'TENANT_NOT_FOUND');
  assert.equal(errorBody(response).message, 'Tenant not found');
});

test('error propagation: tenant service TENANT_REPOSITORY_FAILURE passes through with safe message', async () => {
  const repo = makeTenantRepository(async () => {
    throw new Error(`driver failed ${FAKE_URI}`);
  });
  const service = createTenantService({ tenantRepository: repo });

  const mini = makeApp({
    '/tenant': async () => {
      await service.getTenantBySlug('acme');
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 503);
  assert.equal(errorBody(response).code, 'TENANT_REPOSITORY_FAILURE');
  assert.equal(errorBody(response).message, 'Unable to look up tenant');
  assert.equal(errorBody(response).message.includes(FAKE_URI), false);
  assert.equal(errorBody(response).message.includes('driver failed'), false);
});

test('error propagation: tenant service TENANT_INACTIVE preserves public message', async () => {
  const repo = makeTenantRepository(async () => Object.freeze({
    id: 'tenant-acme-001',
    slug: 'acme',
    name: 'Acme Technologies',
    status: 'suspended',
  }));
  const service = createTenantService({ tenantRepository: repo });

  const mini = makeApp({
    '/tenant': async () => {
      await service.getActiveTenant('acme');
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 403);
  assert.equal(errorBody(response).code, 'TENANT_INACTIVE');
  assert.equal(errorBody(response).message, 'Tenant is not active');
});

// --- Test group 2: Authentication failure() error propagation ---

test('error propagation: auth failure() REPOSITORY_FAILURE passes through Express handler', async () => {
  const error = makeAuthFailure();

  const mini = makeApp({
    '/auth': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/auth');

  assert.equal(response.status, 503);
  assert.equal(errorBody(response).code, 'AUTH_REPOSITORY_FAILURE');
  assert.equal(errorBody(response).message, 'Authentication unavailable');
  assert.equal(errorBody(response).message.includes('database connection failed'), false);
  assert.equal(errorBody(response).message.includes('private_db'), false);
});

test('error propagation: auth failure() USER_INACTIVE passes through Express handler', async () => {
  const error = failure('USER_INACTIVE');

  const mini = makeApp({
    '/auth': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/auth');

  assert.equal(response.status, 403);
  assert.equal(errorBody(response).code, 'AUTH_USER_INACTIVE');
  assert.equal(errorBody(response).message, 'Access denied');
});

test('error propagation: auth failure() passes through real app (not just mini app)', async () => {
  const error = makeAuthFailure();

  const mini = makeApp({
    '/auth': () => {
      throw error;
    },
  });

  const response = await call(mini, '/auth');

  assert.equal(response.status, 503);
  assert.equal(errorBody(response).code, 'AUTH_REPOSITORY_FAILURE');
  assert.equal(errorBody(response).message, 'Authentication unavailable');
});

// --- Test group 3: Legacy TENANT_INACTIVE without publicMessage ---

test('error propagation: legacy TENANT_INACTIVE without publicMessage uses message as public text (legacy client code)', async () => {
  const error = tenantInactiveLegacy();

  const mini = makeApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 403);
  assert.equal(errorBody(response).code, 'TENANT_INACTIVE');
  // TENANT_INACTIVE is a legacy client code: without explicit publicMessage,
  // message flows as public text (service-error.js legacyClientCodes).
  assert.equal(errorBody(response).message, 'Tenant is not active for private_db');
});

test('error propagation: legacy TENANT_NOT_FOUND without publicMessage uses message as public text', async () => {
  const error = new ServiceError({
    code: 'TENANT_NOT_FOUND',
    message: 'Tenant not found',
    statusCode: 404,
  });

  const mini = makeApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 404);
  assert.equal(errorBody(response).code, 'TENANT_NOT_FOUND');
  assert.equal(errorBody(response).message, 'Tenant not found');
});

// --- Test group 4: sanitizeRepositoryError cause preservation (indirect, via branding service) ---

test('error propagation: sanitizeRepositoryError preserves original error as cause (via branding service)', async () => {
  const original = new Error(`repository connection failed ${FAKE_URI}`);
  const brandingRepository = Object.freeze({
    findByTenantId: async () => { throw original; },
  });
  const tenantService = Object.freeze({
    getActiveTenant: async () => Object.freeze({
      id: 'tenant-acme-001',
      slug: 'acme',
      name: 'Acme Technologies',
      status: 'active',
    }),
  });
  const service = createBrandingService({ tenantService, brandingRepository });

  await assert.rejects(
    () => service.getBrandingForVerifiedTenant(Object.freeze({
      id: 'tenant-acme-001', slug: 'acme', name: 'Acme Technologies', status: 'active',
    })),
    (error) => {
      assert.ok(error instanceof ServiceError);
      assert.equal(error.code, 'BRANDING_REPOSITORY_FAILURE');
      assert.equal(error.statusCode, 503);
      assert.equal(error.publicMessage, 'Unable to retrieve tenant branding');
      assert.equal(error.cause, original);
      assert.equal(error.cause.message, `repository connection failed ${FAKE_URI}`);
      return true;
    }
  );
});

test('error propagation: sanitizeRepositoryError cause is non-enumerable', async () => {
  const original = new Error('original failure');
  const brandingRepository = Object.freeze({
    findByTenantId: async () => { throw original; },
  });
  const tenantService = Object.freeze({
    getActiveTenant: async () => Object.freeze({
      id: 'tenant-acme-001', slug: 'acme', name: 'Acme Technologies', status: 'active',
    }),
  });
  const service = createBrandingService({ tenantService, brandingRepository });

  await assert.rejects(
    () => service.getBrandingForVerifiedTenant(Object.freeze({
      id: 'tenant-acme-001', slug: 'acme', name: 'Acme Technologies', status: 'active',
    })),
    (error) => {
      assert.equal(Object.prototype.propertyIsEnumerable.call(error, 'cause'), false);
      return true;
    }
  );
});

// --- Test group 5: Unexpected repository error safe 500 (development mode) ---

test('error propagation: unexpected repository error returns error message in development mode', async () => {
  const error = unexpectedRepoError();

  const mini = makeApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 500);
  assert.equal(errorBody(response).code, 'INTERNAL_ERROR');
  // Development keeps debugging detail but redacts sensitive values before the
  // client sees the message.
  assert.notEqual(errorBody(response).message, error.message);
  assert.equal(errorBody(response).message.includes(FAKE_URI), false);
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('repository exploded'), true);
});

test('error propagation: unexpected repository error keeps stack in development mode', async () => {
  const error = unexpectedRepoError();

  const mini = makeApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await call(mini, '/tenant');

  assert.equal(response.status, 500);
  assert.equal(Object.hasOwn(errorBody(response), 'stack'), true);
});

// --- Test group 6: Unexpected repository error safe 500 (production mode) ---

test('error propagation: unexpected repository error returns generic 500 in production mode', async () => {
  const error = unexpectedRepoError();
  const mini = makeProductionApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 500);
  assert.equal(errorBody(response).code, 'INTERNAL_ERROR');
  assert.equal(errorBody(response).message, 'Internal server error');
  assert.equal(errorBody(response).message.includes(FAKE_URI), false);
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('repository exploded'), false);
});

test('error propagation: unexpected repository error does not leak stack in production mode', async () => {
  const error = unexpectedRepoError();
  const mini = makeProductionApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await call(mini, '/tenant');

  assert.equal(response.status, 500);
  assert.equal(Object.hasOwn(errorBody(response), 'stack'), false);
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('mongodb://'), false);
});

// --- Test group 7: Trusted ServiceError hides internal diagnostics in production ---

test('error propagation: trusted auth error hides internal message in production mode', async () => {
  const error = makeAuthFailure();
  const mini = makeProductionApp({
    '/auth': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/auth');

  assert.equal(response.status, 503);
  const raw = response.raw;
  assert.equal(raw.includes('database connection failed'), false);
  assert.equal(raw.includes('private_db'), false);
  assert.equal(raw.includes(FAKE_URI), false);
  assert.equal(raw.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message, 'Authentication unavailable');
  assert.equal(Object.hasOwn(errorBody(response), 'stack'), false);
});

test('error propagation: trusted tenant error hides internal message in production mode', async () => {
  const repo = makeTenantRepository(async () => {
    throw new Error(`driver failed ${FAKE_URI} password=${SECRET_PASSWORD}`);
  });
  const service = createTenantService({ tenantRepository: repo });
  const mini = makeProductionApp({
    '/tenant': async () => {
      await service.getTenantBySlug('acme');
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 503);
  const raw = response.raw;
  assert.equal(raw.includes('driver failed'), false);
  assert.equal(raw.includes(FAKE_URI), false);
  assert.equal(raw.includes(SECRET_PASSWORD), false);
  assert.equal(raw.includes('private_db'), false);
  assert.equal(errorBody(response).message, 'Unable to look up tenant');
  assert.equal(Object.hasOwn(errorBody(response), 'stack'), false);
});

// --- Test mode: unexpected repository error safe 500 -----------------------

test('error propagation: unexpected repository error returns generic 500 in test mode', async () => {
  const error = unexpectedRepoError();
  const mini = makeTestApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 500);
  assert.equal(errorBody(response).code, 'INTERNAL_ERROR');
  assert.equal(errorBody(response).message, 'Internal server error');
  assert.equal(errorBody(response).message.includes(FAKE_URI), false);
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('repository exploded'), false);
});

test('error propagation: unexpected repository error does not leak stack in test mode', async () => {
  const error = unexpectedRepoError();
  const mini = makeTestApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await call(mini, '/tenant');

  assert.equal(response.status, 500);
  assert.equal(Object.hasOwn(errorBody(response), 'stack'), false);
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('mongodb://'), false);
});

// --- Staging mode: unexpected repository error safe 500 ---------------------

test('error propagation: unexpected repository error returns generic 500 in staging mode', async () => {
  const error = unexpectedRepoError();
  const mini = makeStagingApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 500);
  assert.equal(errorBody(response).code, 'INTERNAL_ERROR');
  assert.equal(errorBody(response).message, 'Internal server error');
  assert.equal(errorBody(response).message.includes(FAKE_URI), false);
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('repository exploded'), false);
});

test('error propagation: unexpected repository error does not leak stack in staging mode', async () => {
  const error = unexpectedRepoError();
  const mini = makeStagingApp({
    '/tenant': () => {
      throw error;
    },
  });

  const response = await call(mini, '/tenant');

  assert.equal(response.status, 500);
  assert.equal(Object.hasOwn(errorBody(response), 'stack'), false);
  assert.equal(errorBody(response).message.includes(SECRET_PASSWORD), false);
  assert.equal(errorBody(response).message.includes('mongodb://'), false);
});

// --- Test group 8: No internal diagnostics leak into development responses ---

test('error propagation: response does not leak auth internal message in development mode', async () => {
  const error = makeAuthFailure();

  const mini = makeApp({
    '/auth': () => {
      throw error;
    },
  });

  const response = await callQuiet(mini, '/auth');

  assert.equal(response.status, 503);
  const raw = response.raw;
  assert.equal(raw.includes('database connection failed'), false);
  assert.equal(raw.includes('private_db'), false);
  assert.equal(raw.includes(FAKE_URI), false);
  assert.equal(raw.includes(SECRET_PASSWORD), false);
  assert.equal(Object.hasOwn(errorBody(response), 'stack'), true);
});

test('error propagation: response does not leak tenant internal message in development mode', async () => {
  const repo = makeTenantRepository(async () => {
    throw new Error(`driver failed ${FAKE_URI} password=${SECRET_PASSWORD}`);
  });
  const service = createTenantService({ tenantRepository: repo });

  const mini = makeApp({
    '/tenant': async () => {
      await service.getTenantBySlug('acme');
    },
  });

  const response = await callQuiet(mini, '/tenant');

  assert.equal(response.status, 503);
  const raw = response.raw;
  assert.equal(raw.includes('driver failed'), false);
  assert.equal(raw.includes(FAKE_URI), false);
  assert.equal(raw.includes(SECRET_PASSWORD), false);
  assert.equal(raw.includes('private_db'), false);
  assert.equal(Object.hasOwn(errorBody(response), 'stack'), true);
});

test('error propagation: real app 404 for unknown route keeps safe envelope', async () => {
  const response = await call(app, '/api/v1/nonexistent-path');

  assert.equal(response.status, 404);
  assert.equal(errorBody(response).code, 'NOT_FOUND');
  assert.equal(errorBody(response).message, 'Route GET /api/v1/nonexistent-path not found');
  assert.deepEqual(Object.keys(errorBody(response)).sort(), ['code', 'message']);
});
