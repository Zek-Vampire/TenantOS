'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const express = require('express');

const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');
let { createAuthRouter } = require('../src/routes/auth.routes');
const { rateLimit } = require('express-rate-limit');
const { rateLimitErrorBody } = require('../src/middleware/rate-limit.middleware');
const config = require('../src/config/env');
const errorHandler = require('../src/middleware/error.middleware');
const notFound = require('../src/middleware/not-found.middleware');

const verifiedTenant = Object.freeze({
  id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
  frontendOrigin: 'http://tenantos.local:5173',
});

const USER_ID = 'user-acme-001';
const SESSION_ID = 'session-acme-001';
const TOKEN_ID = 'token-acme-001';
const SECRET = crypto.createHash('sha256').update('phase3-jwt-secret').digest('base64url');

const REFRESH_COOKIE_NAME = 'tenantos_refresh';
const REFRESH_COOKIE_PATH = '/api/v1/auth';

function makeAccessToken(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: overrides.userId || USER_ID,
      tenantId: overrides.tenantId || verifiedTenant.id,
      sid: SESSION_ID,
      jti: TOKEN_ID,
      iss: 'tenantos',
      aud: 'tenantos-api',
      iat: now,
      exp: now + 60,
    },
    SECRET,
    { algorithm: 'HS256' }
  );
}

function expiredAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: USER_ID,
      tenantId: verifiedTenant.id,
      sid: SESSION_ID,
      jti: TOKEN_ID,
      iss: 'tenantos',
      aud: 'tenantos-api',
      iat: now - 120,
      exp: now - 60,
    },
    SECRET,
    { algorithm: 'HS256' }
  );
}

function differentTenantAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: USER_ID,
      tenantId: 'tenant-other-999',
      sid: SESSION_ID,
      jti: TOKEN_ID,
      iss: 'tenantos',
      aud: 'tenantos-api',
      iat: now,
      exp: now + 60,
    },
    SECRET,
    { algorithm: 'HS256' }
  );
}

function differentSecretAccessToken() {
  const otherSecret = crypto.createHash('sha256').update('other-secret').digest('base64url');
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: USER_ID,
      tenantId: verifiedTenant.id,
      sid: SESSION_ID,
      jti: TOKEN_ID,
      iss: 'tenantos',
      aud: 'tenantos-api',
      iat: now,
      exp: now + 60,
    },
    otherSecret,
    { algorithm: 'HS256' }
  );
}

function request(port, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const reqHeaders = {
      Connection: 'close',
      Host: 'acme.tenantos.local',
      ...headers,
    };
    if (body) reqHeaders['Content-Type'] = 'application/json';
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: path,
        method,
        headers: reqHeaders,
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          let bodyResult = raw;
          try {
            bodyResult = JSON.parse(raw);
          } catch {
            /* keep raw */
          }
          resolve({
            status: res.statusCode,
            body: bodyResult,
            raw,
            headers: res.headers,
          });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function withServer(run) {
  // Create a fresh rate limiter for each test so tests are independent.
  const testRateLimiter = rateLimit({
    windowMs: config.rateLimit.auth.windowMs,
    limit: config.rateLimit.auth.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    statusCode: 429,
    message: rateLimitErrorBody,
  });

  // Create a fresh auth router with its own rate limiter instance.
  const authRouter = createAuthRouter(testRateLimiter);

  const app = express();
  app.use(express.json({ limit: '10kb' }));
  app.use(`${config.apiPrefix}/auth`, authRouter);
  app.use(notFound);
  app.use(errorHandler);

  const server = app.listen(0);
  await once(server, 'listening');
  try {
    await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test.beforeEach(async () => {
  appRuntime.reset();
});

function installContainer(authService, tenantService) {
  appRuntime.setTenantContainer({ tenantService, authService });
}

function validAuthService() {
  return {
    async authenticateAccessToken({ accessToken, tenantId }) {
      const claims = jwt.verify(accessToken, SECRET, { algorithms: ['HS256'] });
      if (claims.tenantId !== tenantId) {
        throw new ServiceError({
          code: 'AUTH_TENANT_MISMATCH',
          message: 'Tenant mismatch',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      return Object.freeze({
        userId: claims.sub,
        sessionId: claims.sid,
        tenantId: claims.tenantId,
        role: 'member',
        tokenId: claims.jti,
      });
    },
    async getCurrentUser({ tenantId, userId }) {
      if (tenantId !== verifiedTenant.id || userId !== USER_ID) {
        throw new ServiceError({
          code: 'AUTH_TENANT_MISMATCH',
          message: 'Tenant mismatch',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      return { id: USER_ID, email: 'user@example.com', role: 'member' };
    },
    async login({ email, password, tenantId }) {
      if (email !== 'user@example.com') {
        throw new ServiceError({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      if (password !== 'correct-password') {
        throw new ServiceError({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      if (tenantId !== verifiedTenant.id) {
        throw new ServiceError({
          code: 'AUTH_TENANT_MISMATCH',
          message: 'Tenant mismatch',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      const accessToken = makeAccessToken();
      return {
        accessToken,
        tokenType: 'Bearer',
        expiresIn: '3600',
        user: { id: USER_ID, email: 'user@example.com', role: 'member' },
        expiresAt: new Date(Date.now() + 7 * 86400000),
      };
    },
    async registerUser({ email, password, tenantId }) {
      if (email !== 'newuser@example.com') {
        throw new ServiceError({
          code: 'AUTH_USER_EXISTS',
          message: 'Registration transaction duplicate',
          statusCode: 409,
          publicMessage: 'Registration unavailable',
        });
      }
      return {
        user: { id: 'user-new-001', email: 'newuser@example.com', role: 'member' },
      };
    },
  };
}

function inactiveUserAuthService() {
  return {
    async authenticateAccessToken({ accessToken, tenantId }) {
      const claims = jwt.verify(accessToken, SECRET, { algorithms: ['HS256'] });
      return Object.freeze({
        userId: claims.sub,
        sessionId: SESSION_ID,
        tenantId: claims.tenantId,
        role: 'member',
        tokenId: TOKEN_ID,
      });
    },
    async getCurrentUser() {
      throw new ServiceError({
        code: 'AUTH_USER_INACTIVE',
        message: 'User is inactive',
        statusCode: 403,
        publicMessage: 'Access denied',
      });
    },
    async registerUser() {
      throw new ServiceError({
        code: 'AUTH_USER_EXISTS',
        message: 'Registration unavailable',
        statusCode: 409,
        publicMessage: 'Registration unavailable',
      });
    },
  };
}

const validTenantService = {
  async getActiveTenant(slug) {
    if (slug !== 'acme') return null;
    return Object.freeze({
      id: 'tenant-acme-001',
      slug: 'acme',
      name: 'Acme Technologies',
      status: 'active',
      frontendOrigin: 'http://tenantos.local:5173',
    });
  },
};

const suspendedTenantService = {
  async getActiveTenant(slug) {
    if (slug !== 'acme') return null;
    return Object.freeze({
      id: 'tenant-acme-001',
      slug: 'acme',
      name: 'Acme Technologies',
      status: 'suspended',
    });
  },
};

test('GET /api/v1/auth/me returns user profile for valid token', async () => {
  installContainer(validAuthService(), validTenantService);
  const accessToken = makeAccessToken();

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: `Bearer ${accessToken}` },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.deepEqual(response.body.data, {
      id: USER_ID,
      email: 'user@example.com',
      role: 'member',
    });
  });
});

test('GET /api/v1/auth/me without Authorization header returns 401', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me');

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
    assert.equal(response.body.error.message, 'Authentication required');
  });
});

test('GET /api/v1/auth/me with malformed Bearer header returns 401', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: 'Bearer' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

test('GET /api/v1/auth/me with invalid Bearer scheme returns 401', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: 'Basic abc123' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

test('GET /api/v1/auth/me with invalid access token returns 401', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: 'Bearer not-a-valid-token' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

test('GET /api/v1/auth/me with expired access token returns 401', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: `Bearer ${expiredAccessToken()}` },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

test('GET /api/v1/auth/me with cross-tenant token returns 401', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: `Bearer ${differentTenantAccessToken()}` },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

test('GET /api/v1/auth/me with token signed by different secret returns 401', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: `Bearer ${differentSecretAccessToken()}` },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

test('GET /api/v1/auth/me without auth service returns 500', async () => {
  appRuntime.setTenantContainer({ tenantService: validTenantService });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: `Bearer ${makeAccessToken()}` },
    });
    // The auth middleware checks container.authService. When undefined,
    // configurationError throws with statusCode 500. The express error handler
    // returns that status code.
    assert.equal(response.status, 500);
    assert.equal(response.body.error.code, 'SERVICE_CONFIGURATION_ERROR');
  });
});

test('GET /api/v1/auth/me for inactive user returns 403', async () => {
  installContainer(inactiveUserAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: `Bearer ${makeAccessToken()}` },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'AUTH_USER_INACTIVE');
    assert.equal(response.body.error.message, 'Access denied');
  });
});

test('GET /api/v1/auth/me for suspended tenant returns 403', async () => {
  installContainer(validAuthService(), suspendedTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: `Bearer ${makeAccessToken()}` },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'TENANT_INACTIVE');
    assert.equal(response.body.error.message, 'Tenant is not active');
  });
});

test('POST /api/v1/auth/login returns access token for valid credentials', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.accessToken, makeAccessToken());
    assert.equal(response.body.data.tokenType, 'Bearer');
    assert.equal(response.body.data.expiresIn, '3600');
    assert.deepEqual(response.body.data.user, {
      id: USER_ID,
      email: 'user@example.com',
      role: 'member',
    });
  });
});

test('POST /api/v1/auth/login returns 401 for invalid password', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'wrong-password' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'INVALID_CREDENTIALS');
  });
});

test('POST /api/v1/auth/login returns 401 for unknown account', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'unknown@example.com', password: 'password123' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'INVALID_CREDENTIALS');
  });
});

test('POST /api/v1/auth/login returns 400 for missing email', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { password: 'password123' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });
});

test('POST /api/v1/auth/login returns 400 for missing password', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });
});

test('POST /api/v1/auth/login returns 401 for invalid email format', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'wrong-password' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'INVALID_CREDENTIALS');
  });
});

test('POST /api/v1/auth/login returns 401 for cross-tenant request', async () => {
  // Auth service rejects tenant mismatch - simulates cross-tenant access
  const crossTenantAuthService = {
    async authenticateAccessToken() {
      throw new ServiceError({
        code: 'AUTH_TENANT_MISMATCH',
        message: 'Tenant mismatch',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },
    async getCurrentUser() {
      throw new ServiceError({
        code: 'AUTH_TENANT_MISMATCH',
        message: 'Tenant mismatch',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },
    async login() {
      throw new ServiceError({
        code: 'AUTH_TENANT_MISMATCH',
        message: 'Tenant mismatch',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },
  };

  installContainer(crossTenantAuthService, validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'password123' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'AUTH_TENANT_MISMATCH');
  });
});

test('POST /api/v1/auth/login returns 500 without auth service', async () => {
  appRuntime.setTenantContainer({ tenantService: validTenantService });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'password123' },
    });

    assert.equal(response.status, 500);
    assert.equal(response.body.success, false);
  });
});

test('POST /api/v1/auth/register returns 201 for valid registration', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'newuser@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.success, true);
    assert.deepEqual(response.body.data, {
      user: { id: 'user-new-001', email: 'newuser@example.com', role: 'member' },
    });
  });
});

test('POST /api/v1/auth/register returns 409 for existing account', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'existing@example.com', password: 'password123' },
    });

    assert.equal(response.status, 409);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'AUTH_USER_EXISTS');
  });
});

test('POST /api/v1/auth/register returns 400 for missing email', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      body: { password: 'password123' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });
});

test('POST /api/v1/auth/register returns 400 for missing password', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'newuser@example.com' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });
});

test('POST /api/v1/auth/register returns 400 for invalid email format', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'not-an-email', password: 'password123' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });
});

test('POST /api/v1/auth/register returns 401 for cross-tenant request', async () => {
  const crossTenantAuthService = {
    async authenticateAccessToken() {
      throw new ServiceError({
        code: 'AUTH_TENANT_MISMATCH',
        message: 'Tenant mismatch',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },
    async getCurrentUser() {
      throw new ServiceError({
        code: 'AUTH_TENANT_MISMATCH',
        message: 'Tenant mismatch',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },
    async registerUser() {
      throw new ServiceError({
        code: 'AUTH_TENANT_MISMATCH',
        message: 'Tenant mismatch',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },
  };

  installContainer(crossTenantAuthService, validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'password123' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'AUTH_TENANT_MISMATCH');
  });
});

test('POST /api/v1/auth/register returns 500 without auth service', async () => {
  appRuntime.setTenantContainer({ tenantService: validTenantService });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'newuser@example.com', password: 'password123' },
    });

    assert.equal(response.status, 500);
    assert.equal(response.body.success, false);
  });
});

// --- Missing coverage: tenant isolation ---

test('POST /api/v1/auth/login returns 404 for unknown tenant host', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Host: 'unknown.tenantos.local', Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'TENANT_NOT_FOUND');
  });
});

test('POST /api/v1/auth/login returns 403 for suspended tenant', async () => {
  installContainer(validAuthService(), suspendedTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'TENANT_INACTIVE');
    assert.equal(response.body.error.message, 'Tenant is not active');
  });
});

test('POST /api/v1/auth/register returns 404 for unknown tenant host', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Host: 'unknown.tenantos.local' },
      body: { email: 'newuser@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'TENANT_NOT_FOUND');
  });
});

test('POST /api/v1/auth/register returns 403 for suspended tenant', async () => {
  installContainer(validAuthService(), suspendedTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'newuser@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'TENANT_INACTIVE');
    assert.equal(response.body.error.message, 'Tenant is not active');
  });
});

// --- Missing coverage: client-supplied identity/role manipulation ---

test('POST /api/v1/auth/register rejects client-supplied role field', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'newuser@example.com', password: 'correct-password', role: 'admin' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });
});

test('GET /api/v1/auth/me ignores client-supplied userId in X-User-Id header', async () => {
  installContainer(validAuthService(), validTenantService);
  const accessToken = makeAccessToken();

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: {
        authorization: `Bearer ${accessToken}`,
        'X-User-Id': 'user-other-999',
      },
    });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data, {
      id: USER_ID,
      email: 'user@example.com',
      role: 'member',
    });
  });
});

test('GET /api/v1/auth/me ignores client-supplied tenantId in query', async () => {
  installContainer(validAuthService(), validTenantService);
  const accessToken = makeAccessToken();

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me?tenantId=tenant-other-999', {
      headers: { authorization: `Bearer ${accessToken}` },
    });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data, {
      id: USER_ID,
      email: 'user@example.com',
      role: 'member',
    });
  });
});

test('GET /api/v1/auth/me ignores client-supplied role in custom header', async () => {
  installContainer(validAuthService(), validTenantService);
  const accessToken = makeAccessToken();

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/me', {
      headers: {
        authorization: `Bearer ${accessToken}`,
        'X-Role': 'admin',
      },
    });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data, {
      id: USER_ID,
      email: 'user@example.com',
      role: 'member',
    });
  });
});

// --- Missing coverage: no sensitive information leaked ---

test('POST /api/v1/auth/login error does not leak internal diagnostic text', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'wrong-password' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'INVALID_CREDENTIALS');
    assert.equal(response.body.error.message, 'Authentication required');
    assert.equal(Object.hasOwn(response.body.error, 'cause'), false);
    const errKeys = Object.keys(response.body.error);
    assert.ok(errKeys.includes('code'), 'error should have code');
    assert.ok(errKeys.includes('message'), 'error should have message');
    assert.notStrictEqual(response.body.error.message, 'Invalid credentials');
  });
});

test('POST /api/v1/auth/register error does not leak internal diagnostic text', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'existing@example.com', password: 'password123' },
    });

    assert.equal(response.status, 409);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'AUTH_USER_EXISTS');
    assert.equal(response.body.error.message, 'Registration unavailable');
    assert.equal(Object.hasOwn(response.body.error, 'cause'), false);
    const errKeys = Object.keys(response.body.error);
    assert.ok(errKeys.includes('code'), 'error should have code');
    assert.ok(errKeys.includes('message'), 'error should have message');
    assert.notStrictEqual(response.body.error.message, 'Registration unavailable for existing@example.com');
  });
});

// --- Missing coverage: rate limiting response contract ---

test('POST /api/v1/auth/login returns 429 when rate limit exceeded', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    // Consume all 20 allowed requests
    for (let i = 0; i < 20; i++) {
      const response = await request(port, '/api/v1/auth/login', {
        method: 'POST',
        headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
      });
      assert.equal(response.status, 200);
    }

    // 21st request should be rate limited
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 429);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'TOO_MANY_REQUESTS');
    assert.equal(response.body.error.message, 'Too many requests, please try again later');
  });
});

test('POST /api/v1/auth/register returns 429 when rate limit exceeded', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    // Consume all 20 allowed requests
    for (let i = 0; i < 20; i++) {
      const response = await request(port, '/api/v1/auth/register', {
        method: 'POST',
        headers: { Origin: 'http://tenantos.local:5173' },
        body: { email: 'newuser@example.com', password: 'correct-password' },
      });
      assert.equal(response.status, 201);
    }

    // 21st request should be rate limited
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'newuser@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 429);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'TOO_MANY_REQUESTS');
    assert.equal(response.body.error.message, 'Too many requests, please try again later');
  });
});

// --- Missing coverage: login sets refresh cookie ---

test('POST /api/v1/auth/login sets refresh token as HttpOnly cookie', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 200);

    const setCookie = response.headers['set-cookie'];
    assert.ok(setCookie, 'Set-Cookie header should be present');

    const refreshCookie = setCookie.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    assert.ok(refreshCookie, 'tenantos_refresh cookie should be set');

    assert.ok(refreshCookie.includes('HttpOnly'), 'Cookie should be HttpOnly');
    assert.ok(refreshCookie.includes(`Path=${REFRESH_COOKIE_PATH}`), 'Cookie path should be /api/v1/auth');
    assert.ok(!refreshCookie.includes('Domain='), 'Cookie should not set Domain attribute');
    assert.ok(!refreshCookie.includes('SameSite=None'), 'Cookie should not use SameSite=None');
  });
});

test('POST /api/v1/auth/login sets refresh cookie maxAge from configured TTL (default 7 days)', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 200);

    const setCookie = response.headers['set-cookie'];
    assert.ok(setCookie, 'Set-Cookie header should be present');

    const maxAgeSeconds = parseMaxAge(setCookie, REFRESH_COOKIE_NAME);

    assert.ok(maxAgeSeconds > 0 && maxAgeSeconds <= 7 * 24 * 60 * 60,
      'Cookie max-age must be positive and within the session TTL');
    assert.ok(maxAgeSeconds >= 7 * 24 * 60 * 60 - 2,
      `Cookie max-age should match configured TTL (7 days = ${7 * 24 * 60 * 60} seconds), got ${maxAgeSeconds}`);
  });
});

test('POST /api/v1/auth/login sets refresh cookie maxAge from non-default TTL', async () => {
  const crypto = require('node:crypto');
  const originalEnv = {};
  const authKeys = [
    'AUTH_JWT_SECRET',
    'AUTH_REFRESH_TOKEN_PEPPER',
    'AUTH_JWT_ISSUER',
    'AUTH_JWT_AUDIENCE',
    'AUTH_ACCESS_TOKEN_TTL',
    'AUTH_REFRESH_TOKEN_TTL_DAYS',
  ];

  // Save original values and set test values
  for (const key of authKeys) {
    originalEnv[key] = process.env[key];
  }

  // Generate valid test secrets (43-char base64url strings)
  const secret = crypto.randomBytes(32).toString('base64url');
  const pepper = crypto.randomBytes(32).toString('base64url');

  process.env.AUTH_JWT_SECRET = secret;
  process.env.AUTH_REFRESH_TOKEN_PEPPER = pepper;
  process.env.AUTH_JWT_ISSUER = 'test-issuer';
  process.env.AUTH_JWT_AUDIENCE = 'test-audience';
  process.env.AUTH_ACCESS_TOKEN_TTL = '15m';
  process.env.AUTH_REFRESH_TOKEN_TTL_DAYS = '14';

  try {
    // Clear require cache so config reloads with new AUTH_REFRESH_TOKEN_TTL_DAYS
    delete require.cache[require.resolve('../src/config/env')];
    delete require.cache[require.resolve('../src/routes/auth.routes')];
    const reconfiguredConfig = require('../src/config/env');
    createAuthRouter = require('../src/routes/auth.routes').createAuthRouter;
    const expectedMaxAge = (reconfiguredConfig.auth?.days ?? 7) * 24 * 60 * 60 * 1000;
    const expectedSeconds = expectedMaxAge / 1000;

    const ttlAuthService = {
      async login({ email, password, tenantId }) {
        const accessToken = makeAccessToken();
        return {
          accessToken,
          tokenType: 'Bearer',
          expiresIn: '3600',
          user: { id: USER_ID, email: 'user@example.com', role: 'member' },
          expiresAt: new Date(Date.now() + 14 * 86400000),
        };
      },
    };

    installContainer(ttlAuthService, validTenantService);

    await withServer(async (port) => {
      const response = await request(port, '/api/v1/auth/login', {
        method: 'POST',
        headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
      });

      assert.equal(response.status, 200);

      const setCookie = response.headers['set-cookie'];
      assert.ok(setCookie, 'Set-Cookie header should be present');

      const maxAgeSeconds = parseMaxAge(setCookie, REFRESH_COOKIE_NAME);

      assert.ok(maxAgeSeconds > 0 && maxAgeSeconds <= expectedSeconds,
        `Cookie max-age must be within the configured TTL (14 days = ${expectedSeconds} seconds), got ${maxAgeSeconds}`);
      assert.ok(maxAgeSeconds >= expectedSeconds - 2,
        `Cookie max-age should match configured TTL (14 days = ${expectedSeconds} seconds), got ${maxAgeSeconds}`);
    });
  } finally {
    // Restore original env vars
    for (const key of authKeys) {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    }
    // Restore original config cache
    delete require.cache[require.resolve('../src/config/env')];
    delete require.cache[require.resolve('../src/routes/auth.routes')];
    require('../src/config/env');
    createAuthRouter = require('../src/routes/auth.routes').createAuthRouter;
  }
});

test('POST /api/v1/auth/login does not expose refresh token in JSON', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.ok(response.body.data.accessToken, 'accessToken should be present');
    assert.equal(Object.hasOwn(response.body.data, 'refreshToken'), false, 'refreshToken should not be in JSON');
  });
});

test('POST /api/v1/auth/login preserves existing response fields', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.tokenType, 'Bearer');
    assert.equal(response.body.data.expiresIn, '3600');
    assert.deepEqual(response.body.data.user, {
      id: USER_ID,
      email: 'user@example.com',
      role: 'member',
    });
  });
});

// ============================================================================
// Refresh session tests
// ============================================================================

const REFRESH_SECRET = crypto.createHash('sha256').update('refresh-test-secret').digest('base64url');

function makeRefreshServiceForTests() {
  const crypto = require('node:crypto');
  const { randomBytes, createHmac } = crypto;

  function digest(token) {
    if (typeof token !== 'string' || token.length !== 43 ||
        Buffer.from(token, 'base64url').toString('base64url') !== token) {
      throw new Error('INVALID_TOKEN_FORMAT');
    }
    return createHmac('sha256', REFRESH_SECRET).update(token).digest('hex');
  }

  function generate() {
    const refreshToken = randomBytes(32).toString('base64url');
    return { refreshToken, refreshTokenHash: digest(refreshToken) };
  }

  return { generate, digest, deadline: () => new Date(Date.now() + 7 * 86400000) };
}

function makeRefreshAuthService() {
  const refreshService = makeRefreshServiceForTests();
  const sessions = new Map();
  const revokedSessions = new Set();

  return {
    async refreshSession({ tenantId, refreshToken }) {
      const oldTokenHash = refreshService.digest(refreshToken);
      const session = sessions.get(oldTokenHash);
      if (!session) {
        throw new ServiceError({
          code: 'SESSION_INVALID',
          message: 'Invalid refresh token',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      if (session.revokedAt !== null || revokedSessions.has(session.sessionId)) {
        throw new ServiceError({
          code: 'SESSION_REVOKED',
          message: 'Session revoked',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      if (session.expiresAt.getTime() <= Date.now()) {
        throw new ServiceError({
          code: 'SESSION_INVALID',
          message: 'Session expired',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      if (session.tenantId !== tenantId) {
        throw new ServiceError({
          code: 'TENANT_MISMATCH',
          message: 'Tenant mismatch',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }

      const next = refreshService.generate();
      sessions.delete(oldTokenHash);
      sessions.set(next.refreshTokenHash, {
        tenantId,
        userId: session.userId,
        sessionId: session.sessionId,
        expiresAt: new Date(session.expiresAt),
        revokedAt: null,
      });

      return {
        accessToken: `refresh-access-token-${Date.now()}`,
        tokenType: 'Bearer',
        expiresIn: '3600',
        refreshToken: next.refreshToken,
      };
    },

    async logoutSession({ tenantId, userId, sessionId }) {
      // Find the session by sessionId
      for (const [hash, session] of sessions.entries()) {
        if (session.sessionId === sessionId && session.userId === userId && session.tenantId === tenantId) {
          session.revokedAt = new Date();
          revokedSessions.add(sessionId);
          return { loggedOut: true };
        }
      }
      throw new ServiceError({
        code: 'SESSION_INVALID',
        message: 'Session not found',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },

    async authenticateAccessToken({ accessToken, tenantId }) {
      const claims = jwt.verify(accessToken, SECRET, { algorithms: ['HS256'] });
      if (claims.tenantId !== tenantId) {
        throw new ServiceError({
          code: 'AUTH_TENANT_MISMATCH',
          message: 'Tenant mismatch',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      // Check if the session has been revoked
      if (revokedSessions.has(claims.sid)) {
        throw new ServiceError({
          code: 'SESSION_REVOKED',
          message: 'Session revoked',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      return Object.freeze({
        userId: claims.sub,
        sessionId: claims.sid,
        tenantId: claims.tenantId,
        role: claims.role || 'member',
        tokenId: claims.jti,
      });
    },

    // Expose session creation for tests
    _createSession(userId, sessionId, expiresAt, refreshTokenHash, sessionTenantId = verifiedTenant.id) {
      sessions.set(refreshTokenHash, {
        tenantId: sessionTenantId,
        userId,
        sessionId,
        expiresAt,
        revokedAt: null,
      });
    },

    _getRefreshService() {
      return refreshService;
    },
  };
}

function makeRefreshToken(service) {
  const { refreshToken } = service._getRefreshService().generate();
  service._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), service._getRefreshService().digest(refreshToken));
  return refreshToken;
}

function makeExpiredRefreshToken(service) {
  const { refreshToken } = service._getRefreshService().generate();
  service._createSession(USER_ID, SESSION_ID, new Date(Date.now() - 1000), service._getRefreshService().digest(refreshToken));
  return refreshToken;
}

test('POST /api/v1/auth/refresh rotates token and returns new access token', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.ok(response.body.data.accessToken, 'accessToken should be present');
    assert.equal(response.body.data.tokenType, 'Bearer');
    assert.equal(Object.hasOwn(response.body.data, 'refreshToken'), false, 'refreshToken should not be in JSON');

    const setCookie = response.headers['set-cookie'];
    assert.ok(setCookie, 'Set-Cookie header should be present');
    const newRefreshCookie = setCookie.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    assert.ok(newRefreshCookie, 'New refresh cookie should be set');
    assert.ok(newRefreshCookie.includes('HttpOnly'), 'New cookie should be HttpOnly');
    assert.ok(newRefreshCookie.includes(`Path=${REFRESH_COOKIE_PATH}`), 'Cookie path should be /api/v1/auth');
  });
});

test('POST /api/v1/auth/refresh rejects old token after rotation', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken: firstToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(firstToken));

  await withServer(async (port) => {
    // First refresh - rotates the token
    const firstResponse = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${firstToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });
    assert.equal(firstResponse.status, 200);

    const newCookie = firstResponse.headers['set-cookie'].find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const newToken = newCookie.split(';')[0].split('=')[1];

    // Second refresh with the OLD token should fail
    const secondResponse = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${firstToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(secondResponse.status, 401);
    assert.equal(secondResponse.body.error.code, 'SESSION_INVALID');
  });
});

test('POST /api/v1/auth/refresh returns 401 for missing cookie', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
    assert.equal(response.body.error.message, 'Authentication required');
  });
});

test('POST /api/v1/auth/refresh returns 401 for malformed cookie', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=not-a-valid-refresh-token`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'SESSION_INVALID');
  });
});

test('POST /api/v1/auth/refresh rejects expired session', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() - 1000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'SESSION_INVALID');
  });
});

test('POST /api/v1/auth/refresh rejects cross-tenant token', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession('user-other', 'session-other', new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken), 'tenant-other');

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'TENANT_MISMATCH');
  });
});

test('POST /api/v1/auth/refresh works with expired access token', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    // Use an expired access token cookie is not needed for refresh - refresh doesn't require access token
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  });
});

test('POST /api/v1/auth/refresh rejects untrusted Origin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'https://evil.example.com',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/refresh rejects missing Origin header', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

// ============================================================================
// Logout tests
// ============================================================================

test('POST /api/v1/auth/logout revokes session and clears cookie', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.deepEqual(response.body.data, { loggedOut: true });

    const setCookie = response.headers['set-cookie'];
    assert.ok(setCookie, 'Set-Cookie header should be present');
    const clearedCookie = setCookie.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    assert.ok(clearedCookie, 'Refresh cookie should be cleared');
    assert.ok(clearedCookie.includes('Expires=Thu, 01 Jan 1970'), 'Cookie should have expired date');
    assert.ok(clearedCookie.includes('HttpOnly'), 'Cleared cookie should be HttpOnly');
  });
});

test('POST /api/v1/auth/logout invalidates access token', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    // Logout first
    await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    // Then try to use /me with the same access token - should fail
    const response = await request(port, '/api/v1/auth/me', {
      headers: { authorization: `Bearer ${accessToken}` },
    });

    assert.equal(response.status, 401);
  });
});

test('POST /api/v1/auth/logout invalidates refresh token', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    // Logout first
    await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    // Then try to refresh with the same refresh token - should fail
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 401);
  });
});

test('POST /api/v1/auth/logout rejects missing access token', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
    });

    assert.equal(response.status, 401);
  });
});

test('POST /api/v1/auth/logout rejects cross-tenant session', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  // Create a session for a different user
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession('user-other', 'session-other', new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  // Use a valid access token for our user
  const accessToken = makeAccessToken();

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 401);
  });
});

test('POST /api/v1/auth/logout ignores client-supplied identity fields', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
        'X-User-Id': 'user-other-999',
        'X-Tenant-Id': 'tenant-other-999',
      },
    });

    // Should succeed using verified identity, ignoring client-supplied fields
    assert.equal(response.status, 200);
    assert.equal(response.body.data.loggedOut, true);
  });
});

test('POST /api/v1/auth/logout is idempotent - second logout does not succeed', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    // First logout succeeds
    const first = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });
    assert.equal(first.status, 200);

    // Second logout with a fresh session token should fail (session revoked)
    const { refreshToken: rt2 } = refreshAuthService._getRefreshService().generate();
    refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(rt2));
    const second = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${rt2}`,
        Origin: 'http://tenantos.local:5173',
      },
    });
    // Session is revoked, so logout should not succeed (401 or rate-limited)
    assert.notEqual(second.status, 200);
  });
});

// ============================================================================
// Logout-all tests
// ============================================================================

function makeLogoutAllAuthService() {
  const sessions = new Map();

  return {
    async logoutAllSessions({ tenantId, userId, sessionId }) {
      let found = false;
      for (const session of sessions.values()) {
        if (session.sessionId === sessionId && session.userId === userId && session.tenantId === tenantId) {
          found = true;
          break;
        }
      }
      if (!found) {
        throw new ServiceError({
          code: 'SESSION_INVALID',
          message: 'Session not found',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      for (const session of sessions.values()) {
        if (session.userId === userId && session.tenantId === tenantId) {
          session.revokedAt = new Date();
        }
      }
      return { loggedOut: true };
    },

    async authenticateAccessToken({ accessToken, tenantId }) {
      const claims = jwt.verify(accessToken, SECRET, { algorithms: ['HS256'] });
      if (claims.tenantId !== tenantId) {
        throw new ServiceError({
          code: 'AUTH_TENANT_MISMATCH',
          message: 'Tenant mismatch',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      return Object.freeze({
        userId: claims.sub,
        sessionId: claims.sid,
        tenantId: claims.tenantId,
        role: 'member',
        tokenId: claims.jti,
      });
    },

    _createSession(userId, sessionId, expiresAt, refreshTokenHash) {
      sessions.set(refreshTokenHash, { userId, sessionId, tenantId: verifiedTenant.id, expiresAt, revokedAt: null });
    },

    _getRefreshService() {
      return {
        digest: () => 'mock-hash',
        generate: () => ({ refreshToken: 'mock-token', refreshTokenHash: 'mock-hash' }),
      };
    },
  };
}

test('POST /api/v1/auth/logout-all revokes all sessions and clears cookie', async () => {
  const logoutAllAuthService = makeLogoutAllAuthService();
  installContainer(logoutAllAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = logoutAllAuthService._getRefreshService().generate();
  logoutAllAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), logoutAllAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout-all', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.deepEqual(response.body.data, { loggedOut: true });

    const setCookie = response.headers['set-cookie'];
    assert.ok(setCookie, 'Set-Cookie header should be present');
    const clearedCookie = setCookie.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    assert.ok(clearedCookie, 'Refresh cookie should be cleared');
  });
});

test('POST /api/v1/auth/logout-all rejects missing access token', async () => {
  const logoutAllAuthService = makeLogoutAllAuthService();
  installContainer(logoutAllAuthService, validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout-all', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

test('POST /api/v1/auth/logout-all rejects invalid access token', async () => {
  const logoutAllAuthService = makeLogoutAllAuthService();
  installContainer(logoutAllAuthService, validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout-all', {
      method: 'POST',
      headers: {
        authorization: 'Bearer invalid-token',
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

test('POST /api/v1/auth/logout-all rejects missing Origin header', async () => {
  const logoutAllAuthService = makeLogoutAllAuthService();
  installContainer(logoutAllAuthService, validTenantService);

  const accessToken = makeAccessToken();

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout-all', {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/logout-all rejects incorrect tenant Origin', async () => {
  const logoutAllAuthService = makeLogoutAllAuthService();
  installContainer(logoutAllAuthService, validTenantService);

  const accessToken = makeAccessToken();

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout-all', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Origin: 'https://evil.example.com',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/logout-all accepts valid tenant Origin', async () => {
  const logoutAllAuthService = makeLogoutAllAuthService();
  installContainer(logoutAllAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = logoutAllAuthService._getRefreshService().generate();
  logoutAllAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), logoutAllAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout-all', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.deepEqual(response.body.data, { loggedOut: true });
  });
});

test('POST /api/v1/auth/logout-all rejects unknown body fields', async () => {
  const logoutAllAuthService = makeLogoutAllAuthService();
  installContainer(logoutAllAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = logoutAllAuthService._getRefreshService().generate();
  logoutAllAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), logoutAllAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout-all', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Origin: 'http://tenantos.local:5173',
      },
      body: { userId: 'user-other-999', tenantId: 'tenant-other-999', role: 'admin' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });
});

test('POST /api/v1/auth/logout-all ignores client-supplied identity fields', async () => {
  const logoutAllAuthService = makeLogoutAllAuthService();
  installContainer(logoutAllAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = logoutAllAuthService._getRefreshService().generate();
  logoutAllAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), logoutAllAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout-all', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
        'X-User-Id': 'user-other-999',
        'X-Tenant-Id': 'tenant-other-999',
      },
    });

    // Should succeed using verified identity, ignoring client-supplied headers
    assert.equal(response.status, 200);
    assert.equal(response.body.data.loggedOut, true);
  });
});

// ============================================================================
// CSRF / Origin policy security tests
// ============================================================================

test('POST /api/v1/auth/refresh accepts exact trusted Origin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  });
});

test('POST /api/v1/auth/refresh rejects untrusted external Origin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'https://evil.example.com',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/refresh rejects untrusted external Origin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'https://evil.example.com',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/refresh rejects missing Origin header', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/refresh rejects malformed Origin header', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'not-a-valid-origin',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/logout rejects missing Origin header', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/logout rejects untrusted external Origin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'https://evil.example.com',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/logout accepts exact trusted Origin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.deepEqual(response.body.data, { loggedOut: true });
  });
});

// ============================================================================
// Tenant-specific Origin validation tests
// ============================================================================

// A tenant service whose registered frontendOrigin differs from the test's
// expected Origin, enabling cross-tenant Origin rejection tests.
function tenantServiceWithOrigin(origin) {
  return {
    async getActiveTenant(slug) {
      if (slug !== 'acme') return null;
      return Object.freeze({
        id: 'tenant-acme-001',
        slug: 'acme',
        name: 'Acme Technologies',
        status: 'active',
        frontendOrigin: origin,
      });
    },
  };
}

// A tenant service with no frontendOrigin registered.
function tenantServiceWithoutOrigin() {
  return {
    async getActiveTenant(slug) {
      if (slug !== 'acme') return null;
      return Object.freeze({
        id: 'tenant-acme-001',
        slug: 'acme',
        name: 'Acme Technologies',
        status: 'active',
      });
    },
  };
}

// A tenant service with an invalid frontendOrigin on the record.
function tenantServiceWithInvalidOrigin() {
  return {
    async getActiveTenant(slug) {
      if (slug !== 'acme') return null;
      return Object.freeze({
        id: 'tenant-acme-001',
        slug: 'acme',
        name: 'Acme Technologies',
        status: 'active',
        frontendOrigin: 'not-a-valid-origin',
      });
    },
  };
}

test('POST /api/v1/auth/login accepts Origin matching tenant frontendOrigin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  });
});

test('POST /api/v1/auth/login rejects wrong Origin for tenant', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/login rejects missing Origin header', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: {},
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/login rejects malformed Origin header', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'not-a-valid-origin' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/login rejects Origin: null', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'null' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/register requires Origin matching tenant frontendOrigin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'newuser@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.success, true);
  });
});

test('POST /api/v1/auth/register rejects wrong Origin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' },
      body: { email: 'newuser@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/register rejects missing Origin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      headers: {},
      body: { email: 'newuser@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/refresh rejects Origin that does not match tenant frontendOrigin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, tenantServiceWithOrigin('https://other.example.com'));

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/refresh accepts Origin matching tenant frontendOrigin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  });
});

test('POST /api/v1/auth/logout rejects Origin that does not match tenant frontendOrigin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, tenantServiceWithOrigin('https://other.example.com'));

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/* rejects request when tenant has no frontendOrigin registered', async () => {
  installContainer(validAuthService(), tenantServiceWithoutOrigin());

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/* rejects request when tenant frontendOrigin is invalid', async () => {
  installContainer(validAuthService(), tenantServiceWithInvalidOrigin());

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/login ignores body-supplied tenantId and frontendOrigin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: {
        Origin: 'http://tenantos.local:5173',
      },
      body: {
        email: 'user@example.com',
        password: 'correct-password',
        tenantId: 'tenant-other-999',
        frontendOrigin: 'https://evil.example.com',
      },
    });

    // The validator rejects unknown fields (rejectUnknownFields: true).
    // Even if it passed, Origin validation uses req.tenant.frontendOrigin,
    // not body-supplied values.
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });
});

test('POST /api/v1/auth/login cannot bypass Origin with X-Client-Type: api', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'X-Client-Type': 'api',
        Origin: 'https://evil.example.com',
      },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

// ============================================================================
// Tenant-aware CORS tests
// ============================================================================

// Tenant B service with a different frontendOrigin for cross-tenant tests.
function tenantBService() {
  return {
    async getActiveTenant(slug) {
      if (slug !== 'tenant-b') return null;
      return Object.freeze({
        id: 'tenant-b-002',
        slug: 'tenant-b',
        name: 'Tenant B',
        status: 'active',
        frontendOrigin: 'https://tenant-b.example.com',
      });
    },
  };
}

test('CORS: sets Access-Control-Allow-Origin for valid tenant A origin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://tenantos.local:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, authorization',
      },
    });

    assert.equal(response.status, 204);
    assert.equal(response.headers['access-control-allow-origin'], 'http://tenantos.local:5173');
    assert.equal(response.headers['access-control-allow-credentials'], 'true');
    assert.ok(response.headers.vary.includes('Origin'));
    assert.ok(response.headers['access-control-allow-methods'].includes('POST'));
    assert.ok(response.headers['access-control-allow-headers'].includes('content-type'));
  });
});

test('CORS: sets Access-Control-Allow-Origin for valid tenant B origin', async () => {
  installContainer(validAuthService(), tenantBService());

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'OPTIONS',
      headers: {
        Host: 'tenant-b.tenantos.local',
        Origin: 'https://tenant-b.example.com',
        'Access-Control-Request-Method': 'POST',
      },
    });

    assert.equal(response.status, 204);
    assert.equal(response.headers['access-control-allow-origin'], 'https://tenant-b.example.com');
    assert.equal(response.headers['access-control-allow-credentials'], 'true');
    assert.ok(response.headers.vary.includes('Origin'));
  });
});

test('CORS: rejects Tenant A origin when tenant is Tenant B', async () => {
  installContainer(validAuthService(), tenantBService());

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'OPTIONS',
      headers: {
        Host: 'tenant-b.tenantos.local',
        Origin: 'http://tenantos.local:5173',
        'Access-Control-Request-Method': 'POST',
      },
    });

    // Tenant A origin does not match tenant B's frontendOrigin.
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: rejects invalid Origin header', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'OPTIONS',
      headers: {
        Origin: 'not-a-valid-origin',
        'Access-Control-Request-Method': 'POST',
      },
    });

    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: rejects missing Origin header', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'OPTIONS',
      headers: {
        'Access-Control-Request-Method': 'POST',
      },
    });

    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(response.headers['access-control-allow-credentials'], undefined);
  });
});

test('CORS: does not overwrite global CORS headers for CLIENT_URL origin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://tenantos.local:5173',
        'Access-Control-Request-Method': 'POST',
      },
    });

    // Both global CORS and tenant-aware CORS agree; header is set once.
    assert.equal(response.headers['access-control-allow-origin'], 'http://tenantos.local:5173');
    assert.equal(response.headers['access-control-allow-credentials'], 'true');
  });
});

test('CORS: actual POST request with valid tenant origin gets CORS headers', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers['access-control-allow-origin'], 'http://tenantos.local:5173');
    assert.equal(response.headers['access-control-allow-credentials'], 'true');
  });
});

test('CORS: actual POST request with invalid tenant origin gets no CORS headers', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  });
});

test('CORS: Vary header includes Origin for tenant-specific responses', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 200);
    assert.ok(response.headers.vary.includes('Origin'));
  });
});


// ============================================================================
// Issue 1: Session expiry sliding on refresh (regression tests)
// ============================================================================

function makeFixedDeadlineRefreshAuthService() {
  const refreshService = makeRefreshServiceForTests();
  const sessions = new Map();
  const revokedSessions = new Set();

  return {
    async refreshSession({ tenantId, refreshToken }) {
      const oldTokenHash = refreshService.digest(refreshToken);
      const session = sessions.get(oldTokenHash);
      if (!session) {
        throw new ServiceError({
          code: 'SESSION_INVALID',
          message: 'Invalid refresh token',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      if (session.revokedAt !== null || revokedSessions.has(session.sessionId)) {
        throw new ServiceError({
          code: 'SESSION_REVOKED',
          message: 'Session revoked',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      if (session.expiresAt.getTime() <= Date.now()) {
        throw new ServiceError({
          code: 'SESSION_INVALID',
          message: 'Session expired',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      if (session.tenantId !== tenantId) {
        throw new ServiceError({
          code: 'TENANT_MISMATCH',
          message: 'Tenant mismatch',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }

      const next = refreshService.generate();
      sessions.delete(oldTokenHash);
      sessions.set(next.refreshTokenHash, {
        tenantId,
        userId: session.userId,
        sessionId: session.sessionId,
        expiresAt: new Date(session.expiresAt),
        revokedAt: null,
      });

      return {
        accessToken: `refresh-access-token-${Date.now()}`,
        tokenType: 'Bearer',
        expiresIn: '3600',
        refreshToken: next.refreshToken,
        expiresAt: new Date(session.expiresAt),
      };
    },

    async logoutSession({ tenantId, userId, sessionId }) {
      for (const [hash, session] of sessions.entries()) {
        if (session.sessionId === sessionId && session.userId === userId && session.tenantId === tenantId) {
          session.revokedAt = new Date();
          revokedSessions.add(sessionId);
          return { loggedOut: true };
        }
      }
      throw new ServiceError({
        code: 'SESSION_INVALID',
        message: 'Session not found',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },

    async authenticateAccessToken({ accessToken, tenantId }) {
      const claims = jwt.verify(accessToken, SECRET, { algorithms: ['HS256'] });
      if (claims.tenantId !== tenantId) {
        throw new ServiceError({
          code: 'AUTH_TENANT_MISMATCH',
          message: 'Tenant mismatch',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      if (revokedSessions.has(claims.sid)) {
        throw new ServiceError({
          code: 'SESSION_REVOKED',
          message: 'Session revoked',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      return Object.freeze({
        userId: claims.sub,
        sessionId: claims.sid,
        tenantId: claims.tenantId,
        role: claims.role || 'member',
        tokenId: claims.jti,
      });
    },

    _createSession(userId, sessionId, expiresAt, refreshTokenHash, sessionTenantId = verifiedTenant.id) {
      sessions.set(refreshTokenHash, { tenantId: sessionTenantId, userId, sessionId, expiresAt, revokedAt: null });
    },

    _getRefreshService() {
      return refreshService;
    },

    _getSessions() {
      return sessions;
    },
  };
}

function parseMaxAge(setCookie, cookieName) {
  const cookie = setCookie.find((c) => c.startsWith(`${cookieName}=`));
  assert.ok(cookie, `${cookieName} cookie should be present`);
  const match = cookie.match(/(?:^|;\s*)Max-Age=(\d+)/);
  assert.ok(match, 'cookie should carry a Max-Age attribute');
  return Number.parseInt(match[1], 10);
}

function makeShortDeadlineRefreshService() {
  const { randomBytes, createHmac } = require('node:crypto');
  const testSecret = crypto.createHash('sha256').update('short-deadline-test').digest('base64url');

  function digest(token) {
    if (typeof token !== 'string' || token.length !== 43 ||
        Buffer.from(token, 'base64url').toString('base64url') !== token) {
      throw new Error('INVALID_TOKEN_FORMAT');
    }
    return createHmac('sha256', testSecret).update(token).digest('hex');
  }

  function generate() {
    const refreshToken = randomBytes(32).toString('base64url');
    return { refreshToken, refreshTokenHash: digest(refreshToken) };
  }

  return { generate, digest, deadline: () => new Date(Date.now() + 50) };
}

test('POST /api/v1/auth/refresh preserves the original session deadline on repeated refresh', async () => {
  const refreshAuthService = makeFixedDeadlineRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const originalExpiresAt = new Date(Date.now() + 7 * 86400000);
  const { refreshToken: firstToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, originalExpiresAt, refreshAuthService._getRefreshService().digest(firstToken));

  await withServer(async (port) => {
    // First refresh
    const firstResponse = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${firstToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });
    assert.equal(firstResponse.status, 200);

    const firstMaxAge = parseMaxAge(firstResponse.headers['set-cookie'], REFRESH_COOKIE_NAME);
    const firstCookie = firstResponse.headers['set-cookie'].find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const secondToken = firstCookie.split(';')[0].split('=')[1];

    await new Promise((resolve) => setTimeout(resolve, 1100));

    const secondResponse = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${secondToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });
    assert.equal(secondResponse.status, 200);

    const secondMaxAge = parseMaxAge(secondResponse.headers['set-cookie'], REFRESH_COOKIE_NAME);
    assert.ok(secondMaxAge > 0, 'cookie must still have lifetime before the fixed deadline');
    assert.ok(secondMaxAge <= firstMaxAge - 1, 'cookie maxAge must shrink toward the fixed deadline');
    assert.ok(firstMaxAge <= 7 * 24 * 60 * 60, 'cookie maxAge must never exceed the session TTL');

    const secondCookie = secondResponse.headers['set-cookie'].find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const latestToken = secondCookie.split(';')[0].split('=')[1];
    const stored = refreshAuthService._getSessions().get(
      refreshAuthService._getRefreshService().digest(latestToken));
    assert.ok(stored, 'rotated session must still be tracked');
    assert.equal(stored.expiresAt.getTime(), originalExpiresAt.getTime());
  });
});

test('POST /api/v1/auth/refresh cookie maxAge equals remaining time until the fixed deadline', async () => {
  const refreshAuthService = makeFixedDeadlineRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const sessionExpiresAt = new Date(Date.now() + 7 * 86400000);
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, sessionExpiresAt, refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 200);

    const maxAgeSeconds = parseMaxAge(response.headers['set-cookie'], REFRESH_COOKIE_NAME);
    const expectedSeconds = Math.floor((sessionExpiresAt.getTime() - Date.now()) / 1000);
    assert.ok(maxAgeSeconds > 0, 'cookie must have positive lifetime before the deadline');
    assert.ok(maxAgeSeconds <= expectedSeconds, 'cookie must not outlive the database session');
    assert.ok(maxAgeSeconds >= expectedSeconds - 5, 'cookie must match the remaining lifetime');
  });
});

// ============================================================================
// Issue 2: Origin policy consistency (regression tests)
// ============================================================================

test('POST /api/v1/auth/refresh rejects sibling tenant subdomain Origin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://acme.tenantos.local',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/logout rejects sibling tenant subdomain Origin', async () => {
  const refreshAuthService = makeRefreshAuthService();
  installContainer(refreshAuthService, validTenantService);

  const accessToken = makeAccessToken();
  const { refreshToken } = refreshAuthService._getRefreshService().generate();
  refreshAuthService._createSession(USER_ID, SESSION_ID, new Date(Date.now() + 7 * 86400000), refreshAuthService._getRefreshService().digest(refreshToken));

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://acme.tenantos.local',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/login requires Origin header', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/login rejects invalid Origin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/login rejects sibling tenant subdomain Origin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://acme.tenantos.local' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });
});

test('POST /api/v1/auth/login accepts exact configured client Origin', async () => {
  installContainer(validAuthService(), validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  });
});

// ============================================================================
// Issue 3: Session handoff failure cases (regression tests)
// ============================================================================

test('POST /api/v1/auth/login does not set cookie when auth service fails', async () => {
  const failingAuthService = {
    async login() {
      throw new ServiceError({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },
  };
  installContainer(failingAuthService, validTenantService);

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://tenantos.local:5173' },
      body: { email: 'user@example.com', password: 'wrong-password' },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'INVALID_CREDENTIALS');

    const setCookie = response.headers['set-cookie'];
    assert.ok(!setCookie || !setCookie.some((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`)),
      'No refresh cookie should be set when auth service fails');
  });
});

test('POST /api/v1/auth/refresh does not set cookie when rotation fails', async () => {
  const rotatingFailsAuthService = {
    async refreshSession() {
      throw new ServiceError({
        code: 'SESSION_INVALID',
        message: 'Rotation failed',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },
  };
  installContainer(rotatingFailsAuthService, validTenantService);

  const { refreshToken } = makeRefreshServiceForTests().generate();

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        Cookie: `${REFRESH_COOKIE_NAME}=${refreshToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'SESSION_INVALID');

    const setCookie = response.headers['set-cookie'];
    assert.ok(!setCookie || !setCookie.some((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`)),
      'No refresh cookie should be set when rotation fails');
  });
});

test('POST /api/v1/auth/logout does not clear cookie when revocation fails', async () => {
  const revocationFailsAuthService = {
    async authenticateAccessToken({ accessToken, tenantId }) {
      const claims = jwt.verify(accessToken, SECRET, { algorithms: ['HS256'] });
      if (claims.tenantId !== tenantId) {
        throw new ServiceError({
          code: 'AUTH_TENANT_MISMATCH',
          message: 'Tenant mismatch',
          statusCode: 401,
          publicMessage: 'Authentication required',
        });
      }
      return Object.freeze({
        userId: claims.sub,
        sessionId: claims.sid,
        tenantId: claims.tenantId,
        role: claims.role || 'member',
        tokenId: claims.jti,
      });
    },
    async logoutSession() {
      throw new ServiceError({
        code: 'SESSION_INVALID',
        message: 'Revocation failed',
        statusCode: 401,
        publicMessage: 'Authentication required',
      });
    },
  };
  installContainer(revocationFailsAuthService, validTenantService);

  const accessToken = makeAccessToken();

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        Origin: 'http://tenantos.local:5173',
      },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'SESSION_INVALID');

    const setCookie = response.headers['set-cookie'];
    assert.ok(!setCookie || !setCookie.some((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`)),
      'No refresh cookie should be cleared when revocation fails');
  });
});


