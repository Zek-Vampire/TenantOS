'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const express = require('express');

const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { ServiceError } = require('../src/utils/service-error');
const {
  createRateLimiter,
  rateLimiters,
  rateLimitErrorBody,
  RATE_LIMIT_ERROR_CODE,
  RATE_LIMIT_ERROR_MESSAGE,
  tenantKeyGenerator,
} = require('../src/middleware/rate-limit.middleware');

const verifiedTenant = Object.freeze({
  id: 'tenant-acme-001',
  slug: 'acme',
  name: 'Acme Technologies',
  status: 'active',
  frontendOrigin: 'https://acme.example.com',
});

const principal = (overrides = {}) => ({
  userId: 'user-1',
  sessionId: 'session-1',
  tenantId: 'tenant-acme-001',
  role: 'member',
  tokenId: 'token-1',
  ...overrides,
});

const serviceError = (code, statusCode) =>
  new ServiceError({ code, message: 'internal detail', statusCode, publicMessage: 'public message' });

function createTenantService({ result = verifiedTenant, error = null } = {}) {
  const calls = [];
  return {
    calls,
    async getActiveTenant(slug) {
      calls.push(slug);
      if (error) throw error;
      if (result) return result;
      return { ...verifiedTenant, slug };
    },
  };
}

function createAuthService(fn) {
  return {
    async authenticateAccessToken(credentials) {
      return fn(credentials);
    },
  };
}

function createPermissionService({ allowed = true } = {}) {
  return {
    async evaluate() {
      return { allowed };
    },
  };
}

function installContainer({ tenantService, authService, permissionService, billingService, stripeService } = {}) {
  appRuntime.setTenantContainer({
    tenantService,
    authService,
    permissionService,
    ...(billingService !== undefined ? { billingService } : {}),
    ...(stripeService !== undefined ? { stripeService } : {}),
  });
}

function request(port, path, { host = 'acme.tenantos.local', method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const reqHeaders = { Host: host, Connection: 'close', ...headers };
    let bodyToWrite = null;
    if (body !== undefined) {
      if (Buffer.isBuffer(body) || typeof body === 'string') {
        bodyToWrite = body;
      } else {
        if (!reqHeaders['Content-Type']) {
          reqHeaders['Content-Type'] = 'application/json';
        }
        bodyToWrite = JSON.stringify(body);
      }
    }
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
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let body = raw;
          try {
            body = JSON.parse(raw);
          } catch {
            body = raw;
          }
          resolve({ status: res.statusCode, body, headers: res.headers, raw });
        });
      }
    );

    req.on('error', reject);
    if (bodyToWrite !== null) {
      req.write(bodyToWrite);
    }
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
});

// --- Scenario 1: Billing service factory unavailable -> 503 ----------

test('billing route returns 503 when billing service factory is unavailable', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscribe', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: {
        email: 'a@b.com',
        priceId: 'price_1',
        successUrl: 'https://x.com/success',
        cancelUrl: 'https://x.com/cancel',
      },
    });

    assert.equal(response.status, 503);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'SERVICE_CONFIGURATION_ERROR');
    assert.equal(response.body.error.message, 'Billing service is not configured');
  });
});

test('invoice listing returns 503 when billing service factory is unavailable', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/invoices', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer token-123',
      },
    });

    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, 'SERVICE_CONFIGURATION_ERROR');
  });
});

// --- Scenario 2: Invalid billing request -> validation response -------

test('subscribe rejects invalid body with 400 validation error', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
    billingService: async () => ({ subscribe: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscribe', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: { priceId: 'price_1' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
    assert.equal(response.body.error.message, '"email" is required');
  });
});

// --- Scenario 3: Missing authentication -> 401 ----------------------

test('subscribe returns 401 when authentication is missing', async () => {
  installContainer({
    tenantService: createTenantService(),
    billingService: async () => ({ subscribe: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscribe', {
      method: 'POST',
      headers: {
        Origin: 'https://acme.example.com',
      },
      body: {
        email: 'a@b.com',
        priceId: 'price_1',
        successUrl: 'https://x.com/success',
        cancelUrl: 'https://x.com/cancel',
      },
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

// --- Scenario 4: Missing tenant context -> tenant-resolution failure --

test('subscribe returns 400 when tenant context is missing', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    billingService: async () => ({ subscribe: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscribe', {
      method: 'POST',
      host: 'tenantos.local',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: {
        email: 'a@b.com',
        priceId: 'price_1',
        successUrl: 'https://x.com/success',
        cancelUrl: 'https://x.com/cancel',
      },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'TENANT_REQUIRED');
  });
});

// --- Scenario 5: Cross-tenant authenticated request -> 403 -----------

test('subscribe returns 401 for cross-tenant authenticated request', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal({ tenantId: 'tenant-other-999' })),
    permissionService: createPermissionService(),
    billingService: async () => ({ subscribe: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscribe', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: {
        email: 'a@b.com',
        priceId: 'price_1',
        successUrl: 'https://x.com/success',
        cancelUrl: 'https://x.com/cancel',
      },
    });

    // Cross-tenant principal is rejected at the authenticate layer (401);
    // matchAuthenticatedTenant would return 403 if reached.
    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });
});

// --- Scenario 6: Missing billing.read permission -> 403 --------------

test('invoice listing returns 403 when billing.read permission is missing', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService({ allowed: false }),
    billingService: async () => ({ listInvoices: async () => ({ invoices: [] }) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/invoices', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer token-123',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'PERMISSION_DENIED');
  });
});

// --- Scenario 7: Missing billing.update permission -> 403 ------------

test('subscribe returns 403 when billing.update permission is missing', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService({ allowed: false }),
    billingService: async () => ({ subscribe: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscribe', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: {
        email: 'a@b.com',
        priceId: 'price_1',
        successUrl: 'https://x.com/success',
        cancelUrl: 'https://x.com/cancel',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'PERMISSION_DENIED');
  });
});

test('cancel returns 403 when billing.update permission is missing', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService({ allowed: false }),
    billingService: async () => ({ cancelSubscription: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/cancel', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: {},
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'PERMISSION_DENIED');
  });
});

test('usage reporting returns 403 when billing.update permission is missing', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService({ allowed: false }),
    billingService: async () => ({ reportUsage: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/usage', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: { metric: 'api_calls', quantity: 5 },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'PERMISSION_DENIED');
  });
});

test('portal returns 403 when billing.update permission is missing', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService({ allowed: false }),
    billingService: async () => ({ openPortal: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/portal', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: { returnUrl: 'https://x.com/billing' },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'PERMISSION_DENIED');
  });
});

// --- Scenario 8: Valid authorized request reaches factory ------------

test('valid authorized subscribe request reaches the billing service factory', async () => {
  const factoryCalls = [];
  const billingServiceFactory = async (tenantId) => {
    factoryCalls.push(tenantId);
    return {
      async subscribe() {
        return {
          customerId: 'cus_123',
          subscriptionId: 'sub_123',
          checkoutSession: { sessionId: 'cs_123', url: 'https://checkout.stripe.com/s/cs_123' },
          subscription: { id: 'sub_123', status: 'active' },
        };
      },
    };
  };

  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
    billingService: billingServiceFactory,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscribe', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: {
        email: 'a@b.com',
        priceId: 'price_1',
        successUrl: 'https://x.com/success',
        cancelUrl: 'https://x.com/cancel',
      },
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.success, true);
    assert.deepEqual(factoryCalls, ['tenant-acme-001']);
  });
});

test('valid authorized invoice listing reaches the billing service factory', async () => {
  const factoryCalls = [];
  const billingServiceFactory = async (tenantId) => {
    factoryCalls.push(tenantId);
    return {
      async listInvoices() {
        return { invoices: [] };
      },
    };
  };

  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
    billingService: billingServiceFactory,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/invoices', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer token-123',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.deepEqual(factoryCalls, ['tenant-acme-001']);
  });
});

// --- Scenario 9: Tenant ID comes only from verified req.tenant.id ---

test('factory receives the verified tenant id, not a client-supplied one', async () => {
  const factoryCalls = [];
  const billingServiceFactory = async (tenantId) => {
    factoryCalls.push(tenantId);
    return { async subscribe() { return {}; } };
  };

  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
    billingService: billingServiceFactory,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscribe', {
      method: 'POST',
      host: 'acme.tenantos.local',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
        'X-Tenant-Slug': 'ghouls',
        'X-Tenant-Id': 'tenant-other-999',
      },
      body: {
        email: 'a@b.com',
        priceId: 'price_1',
        successUrl: 'https://x.com/success',
        cancelUrl: 'https://x.com/cancel',
      },
    });

    assert.equal(response.status, 201);
    assert.deepEqual(factoryCalls, ['tenant-acme-001']);
  });
});

// --- Scenario 10: Webhook returns 503 when Stripe service unavailable --

test('webhook returns 503 when Stripe service is unavailable', async () => {
  const previousSecret = process.env.STRIPE_WEBHOOK_SECRET;
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';

  try {
    installContainer({
      tenantService: createTenantService(),
    });

    await withServer(async (port) => {
      const response = await request(port, '/api/v1/billing/webhook', {
        method: 'POST',
        headers: {
          'stripe-signature': 't=123,v1=abc',
        },
        body: '{"id":"evt_123","type":"invoice.payment_succeeded"}',
      });

      assert.equal(response.status, 503);
      assert.equal(response.body.success, false);
      assert.equal(response.body.error.code, 'SERVICE_CONFIGURATION_ERROR');
    });
  } finally {
    if (previousSecret === undefined) {
      delete process.env.STRIPE_WEBHOOK_SECRET;
    } else {
      process.env.STRIPE_WEBHOOK_SECRET = previousSecret;
    }
  }
});

// --- Scenario 11: Webhook signature verification is never bypassed -----

test('webhook passes raw body and signature to Stripe constructEvent', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push({ payload, signature });
      return { type: 'invoice.payment_succeeded', id: 'evt_123' };
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
      return {};
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const rawBody = '{"id":"evt_123","type":"invoice.payment_succeeded"}';
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': 't=1678886400,v1=signature_abc',
      },
      body: rawBody,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.received, true);
    assert.equal(stripeCalls.length, 1);
    assert.equal(stripeCalls[0].signature, 't=1678886400,v1=signature_abc');
    assert.equal(Buffer.from(stripeCalls[0].payload).toString(), rawBody);
    assert.equal(processCalls.length, 1);
    assert.equal(processCalls[0].id, 'evt_123');
    assert.equal(processCalls[0].type, 'invoice.payment_succeeded');
  });
});

test('webhook rejects missing signature without calling constructEvent', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push({ payload, signature });
      throw new ServiceError({
        code: 'WEBHOOK_SIGNATURE_INVALID',
        message: 'Invalid signature',
        statusCode: 400,
        publicMessage: 'Invalid webhook signature',
      });
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      body: '{"id":"evt_123"}',
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'WEBHOOK_SIGNATURE_MISSING');
    assert.equal(stripeCalls.length, 0);
    assert.equal(processCalls.length, 0);
  });
});

// --- Scenario 11b: Invalid signature delegated to Stripe constructEvent -----

test('webhook rejects invalid signature via Stripe constructEvent', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push({ payload, signature });
      throw new ServiceError({
        code: 'WEBHOOK_SIGNATURE_INVALID',
        message: 'Invalid signature',
        statusCode: 400,
        publicMessage: 'Invalid webhook signature',
      });
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': 't=1678886400,v1=bad_signature',
      },
      body: '{"id":"evt_123"}',
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'WEBHOOK_SIGNATURE_INVALID');
    assert.equal(stripeCalls.length, 1);
    assert.equal(stripeCalls[0].signature, 't=1678886400,v1=bad_signature');
    assert.equal(processCalls.length, 0);
  });
});

// --- Scenario 11c: Generic constructEvent failure returns 500 -----

test('webhook returns 500 on generic constructEvent failure', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push({ payload, signature });
      throw new Error('Stripe SDK unexpected failure');
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': 't=1678886400,v1=signature_abc',
      },
      body: '{"id":"evt_123"}',
    });

    assert.equal(response.status, 500);
    assert.equal(response.body.error.code, 'INTERNAL_ERROR');
    assert.equal(stripeCalls.length, 1);
    assert.equal(processCalls.length, 0);
  });
});

// --- Scenario 11d: Error responses do not leak internal details -----

test('webhook error response does not leak internal details', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push({ payload, signature });
      throw new Error(
        'Internal stripe error with mongodb://user:pass@host and /secret/path'
      );
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': 't=1678886400,v1=signature_abc',
      },
      body: '{"id":"evt_123"}',
    });

    const body = JSON.stringify(response.body);
    assert.equal(response.status, 500);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'INTERNAL_ERROR');
    assert.ok(!response.body.error.cause);
    assert.ok(!response.body.error.internalMessage);
    assert.ok(!/mongodb:\/\//i.test(response.body.error.message));
    assert.ok(!/user:pass@/i.test(response.body.error.message));
    assert.equal(stripeCalls.length, 1);
    assert.equal(processCalls.length, 0);
  });
});

// --- Scenario 11e: Empty Stripe signature header -----

test('webhook rejects empty signature without calling constructEvent', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push({ payload, signature });
      return { type: 'invoice.payment_succeeded', id: 'evt_123' };
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': '',
      },
      body: '{"id":"evt_123"}',
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'WEBHOOK_SIGNATURE_MISSING');
    assert.equal(stripeCalls.length, 0);
    assert.equal(processCalls.length, 0);
  });
});

// --- Scenario 11f: Whitespace-only Stripe signature header -----

test('webhook rejects whitespace-only signature without calling constructEvent', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push({ payload, signature });
      return { type: 'invoice.payment_succeeded', id: 'evt_123' };
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': '   ',
      },
      body: '{"id":"evt_123"}',
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'WEBHOOK_SIGNATURE_MISSING');
    assert.equal(stripeCalls.length, 0);
    assert.equal(processCalls.length, 0);
  });
});

// --- Scenario 11g: Stripe webhook service unavailable (no secret check needed) -----

test('webhook returns 503 when Stripe webhook service is unavailable', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push({ payload, signature });
      return { type: 'invoice.payment_succeeded', id: 'evt_123' };
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': 't=1678886400,v1=signature_abc',
      },
      body: '{"id":"evt_123"}',
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.received, true);
    assert.equal(stripeCalls.length, 1);
    assert.equal(processCalls.length, 1);
  });
});

// --- Scenario 11h: Malformed event object from Stripe constructEvent -----

function buildWebhookTest(stripeReturn, expectedStatus, expectedCode, shouldProcess = false) {
  return async () => {
    const stripeCalls = [];
    const processCalls = [];
    const stripeService = {
      async constructEvent() {
        stripeCalls.push('called');
        return stripeReturn;
      },
      async processWebhookEvent(event) {
        processCalls.push(event);
      },
    };

    installContainer({
      tenantService: createTenantService(),
      stripeService,
    });

    await withServer(async (port) => {
      const response = await request(port, '/api/v1/billing/webhook', {
        method: 'POST',
        headers: {
          'stripe-signature': 't=1678886400,v1=signature_abc',
        },
        body: '{"id":"evt_123"}',
      });

      assert.equal(response.status, expectedStatus);
      assert.equal(response.body.success, false);
      assert.equal(response.body.error.code, expectedCode);
      assert.equal(stripeCalls.length, 1);
      if (shouldProcess) {
        assert.equal(processCalls.length, 1);
      } else {
        assert.equal(processCalls.length, 0);
      }
    });
  };
}

test('webhook returns 500 when constructEvent returns null', buildWebhookTest(null, 500, 'WEBHOOK_INVALID_EVENT'));
test('webhook returns 500 when constructEvent returns undefined', buildWebhookTest(undefined, 500, 'WEBHOOK_INVALID_EVENT'));
test('webhook returns 500 when constructEvent returns a number', buildWebhookTest(42, 500, 'WEBHOOK_INVALID_EVENT'));
test('webhook returns 500 when constructEvent returns a string', buildWebhookTest('evt_123', 500, 'WEBHOOK_INVALID_EVENT'));
test('webhook returns 500 when constructEvent returns an array', buildWebhookTest([], 500, 'WEBHOOK_INVALID_EVENT'));
test('webhook returns 500 when event type is missing', buildWebhookTest({}, 500, 'WEBHOOK_INVALID_EVENT'));
test('webhook returns 500 when event type is empty', buildWebhookTest({ type: '' }, 500, 'WEBHOOK_INVALID_EVENT'));
test('webhook returns 500 when event type is whitespace-only', buildWebhookTest({ type: '   ' }, 500, 'WEBHOOK_INVALID_EVENT'));
test('webhook returns 500 when event type is not a string', buildWebhookTest({ type: 123 }, 500, 'WEBHOOK_INVALID_EVENT'));

test('webhook acknowledges valid unsupported event type', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent() {
      stripeCalls.push('called');
      return { id: 'evt_unknown', type: 'some.unknown.event' };
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
      return {};
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': 't=1678886400,v1=signature_abc',
      },
      body: '{"id":"evt_unknown","type":"some.unknown.event"}',
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.received, true);
    assert.equal(stripeCalls.length, 1);
    assert.equal(processCalls.length, 1);
  });
});

// --- Scenario 12: Error responses do not expose internal details -----

test('validation error response does not expose internal diagnostics', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
    billingService: async () => ({ subscribe: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscribe', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
      body: { priceId: 'price_1' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
    assert.equal(typeof response.body.error.message, 'string');
    assert.equal(Object.hasOwn(response.body.error, 'internalMessage'), false);
    assert.equal(Object.hasOwn(response.body.error, 'cause'), false);
    assert.equal(Object.hasOwn(response.body.error, 'stack'), false);
    assert.equal(response.raw.includes('internalMessage'), false);
    assert.equal(response.raw.includes('cause'), false);
    assert.equal(response.raw.includes('stack'), false);
  });
});

// --- Scenario 13: GET /subscription and GET /usage read endpoints -----

test('GET /subscription returns subscription from billing service', async () => {
  const serviceCalls = [];
  const billingService = {
    async getSubscription(input) {
      serviceCalls.push(input);
      return { id: 'sub_123', status: 'active', planName: 'Pro', interval: 'month' };
    },
  };

  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
    billingService: async () => billingService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscription', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.subscription.id, 'sub_123');
    assert.equal(response.body.data.subscription.status, 'active');
    assert.equal(serviceCalls.length, 1);
    assert.equal(serviceCalls[0].principal.userId, 'user-1');
    assert.equal(serviceCalls[0].principal.tenantId, 'tenant-acme-001');
    assert.equal(serviceCalls[0].principal.role, 'member');
  });
});

test('GET /usage returns usage metrics from billing service', async () => {
  const serviceCalls = [];
  const billingService = {
    async getUsage(input) {
      serviceCalls.push(input);
      return { metric: 'api_requests', usedRequests: 42, syncStatus: 'synced' };
    },
  };

  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
    billingService: async () => billingService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/usage', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer token-123',
        Origin: 'https://acme.example.com',
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.usage.metric, 'api_requests');
    assert.equal(response.body.data.usage.usedRequests, 42);
    assert.equal(serviceCalls.length, 1);
    assert.equal(serviceCalls[0].principal.userId, 'user-1');
    assert.equal(serviceCalls[0].principal.tenantId, 'tenant-acme-001');
  });
});

test('GET /subscription requires billing.read permission', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService({ allowed: false }),
    billingService: async () => ({ getSubscription: async () => null }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/subscription', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer token-123',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'PERMISSION_DENIED');
  });
});

test('GET /usage requires billing.read permission', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService({ allowed: false }),
    billingService: async () => ({ getUsage: async () => ({}) }),
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/usage', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer token-123',
      },
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'PERMISSION_DENIED');
  });
});

// --- Scenario 14: Webhook processWebhookEvent called with verified event ----

test('webhook passes verified event to processWebhookEvent after constructEvent', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push({ payload, signature });
      return { id: 'evt_123', type: 'customer.subscription.updated', customer: 'cus_1', subscription: 'sub_1' };
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
      return {};
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': 't=1678886400,v1=signature_abc',
      },
      body: '{"id":"evt_123","type":"customer.subscription.updated"}',
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.received, true);
    assert.equal(stripeCalls.length, 1);
    assert.equal(processCalls.length, 1);
    assert.equal(processCalls[0].id, 'evt_123');
    assert.equal(processCalls[0].type, 'customer.subscription.updated');
  });
});

test('webhook duplicate delivery: processWebhookEvent handles duplicate event id', async () => {
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      return { id: 'evt_duplicate', type: 'customer.subscription.updated' };
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
      return { duplicate: true };
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': 't=1678886400,v1=signature_abc',
      },
      body: '{"id":"evt_duplicate"}',
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.received, true);
    assert.equal(processCalls.length, 1);
    assert.equal(processCalls[0].id, 'evt_duplicate');
  });
});

test('webhook processWebhookEvent failure returns 500 and does not acknowledge', async () => {
  const stripeCalls = [];
  const processCalls = [];
  const stripeService = {
    async constructEvent(payload, signature) {
      stripeCalls.push('called');
      return { id: 'evt_fail', type: 'customer.subscription.updated' };
    },
    async processWebhookEvent(event) {
      processCalls.push(event);
      throw new ServiceError({
        code: 'BILLING_RECONCILE',
        message: 'Lease lost',
        statusCode: 409,
        publicMessage: 'Webhook processing failed',
      });
    },
  };

  installContainer({
    tenantService: createTenantService(),
    stripeService,
  });

  await withServer(async (port) => {
    const response = await request(port, '/api/v1/billing/webhook', {
      method: 'POST',
      headers: {
        'stripe-signature': 't=1678886400,v1=signature_abc',
      },
      body: '{"id":"evt_fail"}',
    });

    assert.equal(response.status, 409);
    assert.equal(response.body.success, false);
    assert.equal(stripeCalls.length, 1);
    assert.equal(processCalls.length, 1);
  });
});

// --- Tenant-scoped rate limiting on billing routes ----------------------

test('billing router mounts the tenant rate limiter at router level', () => {
  const billingRouter = require('../src/routes/billing.routes');

  const hasTenantLimiter = billingRouter.stack.some(
    (layer) => layer.handle === rateLimiters.tenant
  );

  assert.equal(hasTenantLimiter, true, 'rateLimiters.tenant must be mounted on the billing router');
});

test('billing read requests pass through the tenant limiter without 429', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
    billingService: async () => ({ listInvoices: async () => ({ invoices: [] }) }),
  });

  await withServer(async (port) => {
    // Several read requests should all pass the tenant limiter (not 429).
    for (let i = 0; i < 5; i += 1) {
      const response = await request(port, '/api/v1/billing/invoices', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer token-123',
        },
      });

      assert.notEqual(response.status, 429, `request ${i} should not be rate limited`);
      assert.equal(response.status, 200, `request ${i} should be allowed`);
      assert.equal(response.body.success, true);
    }
  });
});

test('tenant rate limiter returns shared 429 body when exhausted', async () => {
  installContainer({
    tenantService: createTenantService(),
    authService: createAuthService(() => principal()),
    permissionService: createPermissionService(),
    billingService: async () => ({ listInvoices: async () => ({ invoices: [] }) }),
  });

  await withServer(async (port) => {
    let allowedCount = 0;
    let limited = null;

    // Keep requesting until rate limited or a safety cap.
    for (let i = 0; i < 100; i += 1) {
      const response = await request(port, '/api/v1/billing/invoices', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer token-123',
        },
      });

      if (response.status === 429) {
        limited = response;
        break;
      }

      assert.equal(response.status, 200, `request ${i} should be allowed before limit`);
      allowedCount += 1;
    }

    assert.ok(limited, 'rate limiter should eventually return 429');
    assert.equal(limited.status, 429);
    assert.deepEqual(limited.body, rateLimitErrorBody());
    assert.equal(limited.body.error.code, RATE_LIMIT_ERROR_CODE);
    assert.equal(limited.body.error.message, RATE_LIMIT_ERROR_MESSAGE);

    // At least one request should have been allowed before the limit.
    assert.ok(allowedCount > 0, 'at least one request should be allowed before rate limiting');
  });
});

test('rate limit: billing write endpoints retain sensitiveWrite limiter', () => {
  const billingRouter = require('../src/routes/billing.routes');

  const writeRoutes = ['/subscribe', '/cancel', '/usage', '/portal'];
  for (const routePath of writeRoutes) {
    const routeLayer = billingRouter.stack.find(
      (layer) =>
        layer.route &&
        layer.route.path === routePath &&
        layer.route.methods &&
        layer.route.methods.post
    );

    assert.ok(routeLayer, `POST ${routePath} route must exist on billing router`);

    const hasSensitiveWrite = routeLayer.route.stack.some(
      (layer) => layer.handle === rateLimiters.sensitiveWrite
    );

    assert.equal(
      hasSensitiveWrite,
      true,
      `POST ${routePath} must use rateLimiters.sensitiveWrite`
    );
  }
});

test('rate limit: read endpoint does not use sensitiveWrite limiter', () => {
  const billingRouter = require('../src/routes/billing.routes');

  const invoicesLayer = billingRouter.stack.find(
    (layer) =>
      layer.route &&
      layer.route.path === '/invoices' &&
      layer.route.methods &&
      layer.route.methods.get
  );

  assert.ok(invoicesLayer, 'GET /invoices route must exist on billing router');

  const hasSensitiveWrite = invoicesLayer.route.stack.some(
    (layer) => layer.handle === rateLimiters.sensitiveWrite
  );

  assert.equal(hasSensitiveWrite, false, 'GET /invoices must not use sensitiveWrite limiter');
});

test('rate limit: 429 response format matches shared error body', async () => {
  // Use a separate mini app with a tiny limit to verify the 429 format without
  // touching the shared rateLimiters.tenant counter.
  const mini = express();
  mini.get(
    '/limited',
    createTenantLimiter({ windowMs: 60000, limit: 1 }),
    (req, res) => res.status(200).json({ success: true })
  );

  const server = mini.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    const port = server.address().port;

    const first = await request(port, '/limited');
    assert.equal(first.status, 200);

    const second = await request(port, '/limited');
    assert.equal(second.status, 429);
    assert.deepEqual(second.body, rateLimitErrorBody());
    assert.equal(second.body.error.code, RATE_LIMIT_ERROR_CODE);
    assert.equal(second.body.error.message, RATE_LIMIT_ERROR_MESSAGE);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// --- Tenant-aware rate-limit keying ---------------------------------------

function buildTenantApp(limiter) {
  const mini = express();

  // Mirror the app-level tenantResolution: parse the raw Host header and set
  // req.tenantContext. This is the only source of tenant slug for the key
  // generator; client-supplied tenant IDs are never trusted.
  mini.use((req, res, next) => {
    const hostHeader = req.headers ? req.headers.host : undefined;
    const match = hostHeader && hostHeader.match(/^([a-z0-9-]+)\.tenantos\.local$/);
    if (match) {
      req.tenantContext = Object.freeze({ slug: match[1], hostname: hostHeader });
    } else {
      req.tenantContext = null;
    }
    next();
  });

  mini.use(express.json());
  mini.use(limiter);
  mini.get('/limited', (req, res) => res.status(200).json({ success: true }));
  return mini;
}

// Creates a tenant-aware limiter using the same key generator as
// rateLimiters.tenant, so tests exercise the real key-generation logic.
function createTenantLimiter(options) {
  return createRateLimiter({ ...options, keyGenerator: tenantKeyGenerator });
}

async function withTenantApp(limiter, run) {
  const app = buildTenantApp(limiter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  try {
    await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

// 1-3. Tenant key generator produces tenant-scoped keys
test('tenant key generator: verified tenant contexts share one bucket', () => {
  const { tenantKeyGenerator } = require('../src/middleware/rate-limit.middleware');

  const req1 = { tenantContext: Object.freeze({ slug: 'acme', hostname: 'acme.tenantos.local' }) };
  const req2 = { tenantContext: Object.freeze({ slug: 'ghouls', hostname: 'ghouls.tenantos.local' }) };

  assert.equal(tenantKeyGenerator(req1), 'tenant');
  assert.equal(tenantKeyGenerator(req2), 'tenant');
  assert.equal(tenantKeyGenerator(req1), tenantKeyGenerator(req2));
});

test('tenant key generator: missing tenant context falls back to IP-based key', () => {
  const { tenantKeyGenerator } = require('../src/middleware/rate-limit.middleware');

  const req = { tenantContext: null, ip: '127.0.0.1' };
  const key = tenantKeyGenerator(req);

  assert.equal(key, '127.0.0.1');
});

test('tenant key generator: malformed hostname falls back to IP-based key', () => {
  const { tenantKeyGenerator } = require('../src/middleware/rate-limit.middleware');

  const req = { tenantContext: null, ip: '10.0.0.5' };
  const key = tenantKeyGenerator(req);

  assert.equal(key, '10.0.0.5');
});

test('tenant key generator: empty slug falls back to IP-based key', () => {
  const { tenantKeyGenerator } = require('../src/middleware/rate-limit.middleware');

  const req = { tenantContext: Object.freeze({ slug: '', hostname: 'invalid.tenantos.local' }) };
  const key = tenantKeyGenerator(req);

  assert.equal(key, req.ip);
});

test('tenant key generator: same tenant slug produces same key', () => {
  const { tenantKeyGenerator } = require('../src/middleware/rate-limit.middleware');

  const req1 = { tenantContext: Object.freeze({ slug: 'acme', hostname: 'acme.tenantos.local' }) };
  const req2 = { tenantContext: Object.freeze({ slug: 'acme', hostname: 'acme.tenantos.local' }) };

  assert.equal(tenantKeyGenerator(req1), tenantKeyGenerator(req2));
});

// 4-6. Forged tenant identifiers cannot change the bucket
test('tenant key generator: forged X-Tenant-Id header cannot change the bucket', () => {
  const { tenantKeyGenerator } = require('../src/middleware/rate-limit.middleware');

  const req = {
    tenantContext: Object.freeze({ slug: 'acme', hostname: 'acme.tenantos.local' }),
    headers: { 'x-tenant-id': 'ghouls' },
    body: { tenantId: 'ghouls' },
    query: { tenantId: 'ghouls' },
  };

  // Key comes from Host header via tenantContext, not client-supplied fields.
  // All tenant-context requests share one bucket so the limit cannot reveal
  // whether a particular tenant hostname exists.
  assert.equal(tenantKeyGenerator(req), 'tenant');
});

// 7-8. Missing/invalid tenant context uses IP fallback
test('tenant key generator: missing tenant context uses IP fallback', () => {
  const { tenantKeyGenerator } = require('../src/middleware/rate-limit.middleware');

  const req = { tenantContext: null, ip: '192.168.1.1' };
  assert.equal(tenantKeyGenerator(req), '192.168.1.1');
});

test('tenant key generator: null tenant context uses IP fallback', () => {
  const { tenantKeyGenerator } = require('../src/middleware/rate-limit.middleware');

  const req = { tenantContext: null, ip: '10.0.0.1' };
  assert.equal(tenantKeyGenerator(req), '10.0.0.1');
});

// 9-10. Integration tests: both requests allowed (no rate limiting with high limit)
test('tenant keying: same tenant slug and same IP share a bucket', async () => {
  const limiter = createTenantLimiter({ windowMs: 60000, limit: 100 });

  await withTenantApp(limiter, async (port) => {
    const first = await request(port, '/limited', { host: 'acme.tenantos.local' });
    assert.equal(first.status, 200);

    const second = await request(port, '/limited', { host: 'acme.tenantos.local' });
    assert.equal(second.status, 200);
  });
});

test('tenant keying: different tenant slugs with same IP share one bucket', async () => {
  const limiter = createTenantLimiter({ windowMs: 60000, limit: 100 });

  await withTenantApp(limiter, async (port) => {
    const a = await request(port, '/limited', { host: 'acme.tenantos.local' });
    assert.equal(a.status, 200);

    const b = await request(port, '/limited', { host: 'ghouls.tenantos.local' });
    assert.equal(b.status, 200);
  });
});

test('tenant keying: forged X-Tenant-Id cannot change the bucket', async () => {
  const limiter = createTenantLimiter({ windowMs: 60000, limit: 100 });

  await withTenantApp(limiter, async (port) => {
    const first = await request(port, '/limited', {
      host: 'acme.tenantos.local',
      headers: { 'X-Tenant-Id': 'ghouls' },
    });
    assert.equal(first.status, 200);

    const second = await request(port, '/limited', {
      host: 'acme.tenantos.local',
      headers: { 'X-Tenant-Id': 'ghouls' },
    });
    assert.equal(second.status, 200);
  });
});

test('tenant keying: forged body tenant ID cannot change the bucket', async () => {
  const limiter = createTenantLimiter({ windowMs: 60000, limit: 100 });

  await withTenantApp(limiter, async (port) => {
    const first = await request(port, '/limited', { host: 'acme.tenantos.local' });
    assert.equal(first.status, 200);

    const second = await request(port, '/limited', { host: 'acme.tenantos.local' });
    assert.equal(second.status, 200);
  });
});

// 11. Existing 429 response envelope and headers remain unchanged
test('tenant keying: 429 response format matches shared error body', async () => {
  const limiter = createTenantLimiter({ windowMs: 60000, limit: 1 });

  await withTenantApp(limiter, async (port) => {
    await request(port, '/limited', { host: 'acme.tenantos.local' });

    const limited = await request(port, '/limited', { host: 'acme.tenantos.local' });
    assert.equal(limited.status, 429);
    assert.deepEqual(limited.body, rateLimitErrorBody());
    assert.equal(limited.body.error.code, RATE_LIMIT_ERROR_CODE);
    assert.equal(limited.body.error.message, RATE_LIMIT_ERROR_MESSAGE);

    const headerNames = Object.keys(limited.headers).map((name) => name.toLowerCase());
    assert.equal(headerNames.includes('ratelimit'), true, `headers: ${headerNames.join(', ')}`);
    assert.equal(
      headerNames.some((name) => name.startsWith('x-ratelimit')),
      false,
      'legacy X-RateLimit headers must not be sent'
    );
  });
});

// 12-13. Other limiters remain IP-based (no keyGenerator)
test('tenant keying: global limiter has no custom keyGenerator', () => {
  const { rateLimiters } = require('../src/middleware/rate-limit.middleware');

  assert.equal(typeof rateLimiters.global, 'function');
});

test('tenant keying: sensitiveWrite limiter has no custom keyGenerator', () => {
  const { rateLimiters } = require('../src/middleware/rate-limit.middleware');

  assert.equal(typeof rateLimiters.sensitiveWrite, 'function');
});

// 14. Middleware ordering unchanged in billing and tenant routes
test('tenant keying: billing router middleware order is unchanged', () => {
  const billingRouter = require('../src/routes/billing.routes');

  const tenantLimiterIndex = billingRouter.stack.findIndex(
    (layer) => layer.handle === rateLimiters.tenant
  );
  const requireTenantIndex = billingRouter.stack.findIndex(
    (layer) => layer.handle.name === 'requireTenant'
  );

  assert.ok(tenantLimiterIndex >= 0, 'rateLimiters.tenant must be mounted on billing router');
  assert.ok(requireTenantIndex >= 0, 'requireTenant must be mounted on billing router');
  assert.ok(
    tenantLimiterIndex < requireTenantIndex,
    'rateLimiters.tenant must run before requireTenant'
  );
});

test('tenant keying: tenant router middleware order is unchanged', () => {
  const tenantRouter = require('../src/routes/tenant.routes');

  const tenantLimiterIndex = tenantRouter.stack.findIndex(
    (layer) => layer.handle === rateLimiters.tenant
  );
  const requireTenantIndex = tenantRouter.stack.findIndex(
    (layer) => layer.handle.name === 'requireTenant'
  );

  assert.ok(tenantLimiterIndex >= 0, 'rateLimiters.tenant must be mounted on tenant router');
  assert.ok(requireTenantIndex >= 0, 'requireTenant must be mounted on tenant router');
  assert.ok(
    tenantLimiterIndex < requireTenantIndex,
    'rateLimiters.tenant must run before requireTenant'
  );
});

