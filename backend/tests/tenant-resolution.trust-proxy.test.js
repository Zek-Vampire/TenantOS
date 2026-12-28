'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const app = require('../src/app');
const { appRuntime } = require('../src/runtime/app-runtime');
const { createRateLimiter } = require('../src/middleware/rate-limit.middleware');

function createFakeService() {
  const calls = [];

  return {
    calls,
    async getActiveTenant(slug) {
      calls.push(slug);

      return {
        id: `tenant-${slug}`,
        slug,
        name: slug === 'acme' ? 'Acme Technologies' : 'Ghouls Ltd',
        status: 'active',
        _internal: { database: 'private-db' },
      };
    },
  };
}

function installContainer(service) {
  appRuntime.setTenantContainer({ tenantService: service, tenantRepository: {} });
}

function request(port, { method = 'GET', requestPath = '/api/v1/tenant', host, headers = {}, body, localAddress } = {}) {
  return new Promise((resolve, reject) => {
    const allHeaders = { Connection: 'close', ...headers };

    if (host !== undefined) {
      allHeaders.Host = host;
    }

    if (body !== undefined) {
      allHeaders['Content-Type'] = 'application/json';
      allHeaders['Content-Length'] = Buffer.byteLength(body);
    }

    const options = {
      host: '127.0.0.1',
      port,
      path: requestPath,
      method,
      headers: allHeaders,
    };

    if (localAddress !== undefined) {
      options.localAddress = localAddress;
    }

    const req = http.request(
      options,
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

function listen(expressApp) {
  const server = expressApp.listen(0, '127.0.0.1');

  return new Promise((resolve, reject) => {
    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function createForwardingProxy(backendPort) {
  const proxy = express();

  proxy.use((req, res) => {
    const clientAddress = req.socket.remoteAddress || '';
    const incomingForwardedFor = req.headers['x-forwarded-for'];
    const forwardedFor = incomingForwardedFor
      ? `${incomingForwardedFor}, ${clientAddress}`
      : clientAddress;

    const headers = { ...req.headers, 'x-forwarded-for': forwardedFor };

    const upstreamRequest = http.request(
      {
        host: '127.0.0.1',
        port: backendPort,
        method: req.method,
        path: req.originalUrl,
        headers,
      },
      (upstreamResponse) => {
        res.status(upstreamResponse.statusCode || 502);

        for (const [name, value] of Object.entries(upstreamResponse.headers)) {
          if (value !== undefined) {
            res.setHeader(name, value);
          }
        }

        upstreamResponse.pipe(res);
      }
    );

    upstreamRequest.on('error', () => {
      if (!res.headersSent) {
        res.status(502).json({ success: false });
        return;
      }

      res.destroy();
    });

    req.pipe(upstreamRequest);
  });

  return proxy;
}

// The real application was created with config.trustProxy (false by default).
// Enable one trusted proxy for these tests so Express would use
// X-Forwarded-Host for req.hostname. Tenant resolution must still use Host.
let server;
let port;

test.before(async () => {
  app.set('trust proxy', 1);
  server = await listen(app);
  port = server.address().port;
});

test.after(async () => {
  appRuntime.reset();
  await close(server);
});

test.beforeEach(() => {
  appRuntime.reset();
});

test('trust proxy 1: Host acme wins over X-Forwarded-Host ghouls', async () => {
  const service = createFakeService();
  installContainer(service);

  const response = await request(port, {
    host: 'acme.tenantos.local',
    headers: { 'X-Forwarded-Host': 'ghouls.tenantos.local' },
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.data.slug, 'acme');
  assert.equal(response.body.data.name, 'Acme Technologies');
  assert.deepEqual(service.calls, ['acme']);
});

test('trust proxy 1: Host ghouls wins over X-Forwarded-Host acme', async () => {
  const service = createFakeService();
  installContainer(service);

  const response = await request(port, {
    host: 'ghouls.tenantos.local',
    headers: { 'X-Forwarded-Host': 'acme.tenantos.local' },
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.data.slug, 'ghouls');
  assert.equal(response.body.data.name, 'Ghouls Ltd');
  assert.deepEqual(service.calls, ['ghouls']);
});

test('trust proxy 1: root Host stays system-level and reserved subdomains still fail', async () => {
  const service = createFakeService();
  installContainer(service);

  const root = await request(port, {
    host: 'tenantos.local',
    headers: { 'X-Forwarded-Host': 'acme.tenantos.local' },
  });

  assert.equal(root.status, 400);
  assert.equal(root.body.success, false);
  assert.equal(root.body.error.code, 'TENANT_REQUIRED');
  assert.deepEqual(service.calls, []);

  const reserved = await request(port, {
    host: 'api.tenantos.local',
    headers: { 'X-Forwarded-Host': 'acme.tenantos.local' },
  });

  assert.equal(reserved.status, 403);
  assert.equal(reserved.body.error.code, 'RESERVED_SUBDOMAIN');
  assert.deepEqual(service.calls, []);
});

test('trust proxy 1: X-Tenant-Slug, query parameters and body fields cannot override Host', async () => {
  const service = createFakeService();
  installContainer(service);

  const response = await request(port, {
    method: 'GET',
    requestPath: '/api/v1/tenant?tenant=ghouls&slug=ghouls',
    host: 'acme.tenantos.local',
    headers: {
      'X-Forwarded-Host': 'ghouls.tenantos.local',
      'X-Tenant-Slug': 'ghouls',
    },
    body: JSON.stringify({ tenant: 'ghouls', slug: 'ghouls', tenantSlug: 'ghouls' }),
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.data.slug, 'acme');
  assert.equal(response.raw.includes('ghouls'), false);
  assert.deepEqual(service.calls, ['acme']);
});

test('trust proxy 1: real proxy appends the trusted client address for req.ip and rate limiting', async () => {
  const limiter = createRateLimiter({ windowMs: 60000, limit: 2 });
  const backend = express();
  backend.set('trust proxy', 1);
  backend.get('/ip', limiter, (req, res) => res.status(200).json({ success: true, ip: req.ip }));

  const backendServer = await listen(backend);
  const backendPort = backendServer.address().port;

  let proxyServer;

  try {
    proxyServer = await listen(createForwardingProxy(backendPort));
    const proxyPort = proxyServer.address().port;

    // Client A (127.0.0.1) tries to spoof the left side of the chain.
    const first = await request(proxyPort, {
      requestPath: '/ip',
      headers: { 'X-Forwarded-For': '198.51.100.99' },
      localAddress: '127.0.0.1',
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.ip, '127.0.0.1');

    // Client A tries another spoofed left-side value. It is still the same client.
    const second = await request(proxyPort, {
      requestPath: '/ip',
      headers: { 'X-Forwarded-For': '198.51.100.123' },
      localAddress: '127.0.0.1',
    });
    assert.equal(second.status, 200);
    assert.equal(second.body.ip, '127.0.0.1');

    // The same client is now limited, even with a new spoofed left-side value.
    const limited = await request(proxyPort, {
      requestPath: '/ip',
      headers: { 'X-Forwarded-For': '198.51.100.200' },
      localAddress: '127.0.0.1',
    });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.error.code, 'TOO_MANY_REQUESTS');

    // Client B (127.0.0.2) tries to choose the rightmost value. The proxy appends
    // its real incoming address after that value, so the backend uses 127.0.0.2.
    const other = await request(proxyPort, {
      requestPath: '/ip',
      headers: { 'X-Forwarded-For': '203.0.113.7' },
      localAddress: '127.0.0.2',
    });
    assert.equal(other.status, 200);
    assert.equal(other.body.ip, '127.0.0.2');
  } finally {
    if (proxyServer) {
      await close(proxyServer);
    }
    await close(backendServer);
  }
});
