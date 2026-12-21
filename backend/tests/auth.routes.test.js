'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');
const { rateLimiters } = require('../src/middleware/rate-limit.middleware');

const verifiedTenant = Object.freeze({
  id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
});

const USER_ID = 'user-acme-001';
const SESSION_ID = 'session-acme-001';
const TOKEN_ID = 'token-acme-001';
const SECRET = crypto.createHash('sha256').update('phase3-jwt-secret').digest('base64url');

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
        path,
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
          resolve({ status: res.statusCode, body: bodyResult, raw });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function withServer(run) {
  const server = app.listen(0);
  await once(server, 'listening');
  try {
    await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test.beforeEach(() => {
  appRuntime.reset();
  // Reset the auth rate limiter between tests so tests are independent.
  // express-rate-limit exposes resetKey on the middleware function.
  try {
    if (rateLimiters.auth.resetKey) {
      rateLimiters.auth.resetKey('127.0.0.1');
    }
    if (rateLimiters.auth.resetAll) {
      rateLimiters.auth.resetAll();
    }
  } catch {
    /* ignore reset errors */
  }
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
      body: { email: 'not-an-email', password: 'password123' },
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
      headers: { Host: 'unknown.tenantos.local' },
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
        body: { email: 'user@example.com', password: 'correct-password' },
      });
      assert.equal(response.status, 200);
    }

    // 21st request should be rate limited
    const response = await request(port, '/api/v1/auth/login', {
      method: 'POST',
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
        body: { email: 'newuser@example.com', password: 'correct-password' },
      });
      assert.equal(response.status, 201);
    }

    // 21st request should be rate limited
    const response = await request(port, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'newuser@example.com', password: 'correct-password' },
    });

    assert.equal(response.status, 429);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'TOO_MANY_REQUESTS');
    assert.equal(response.body.error.message, 'Too many requests, please try again later');
  });
});
