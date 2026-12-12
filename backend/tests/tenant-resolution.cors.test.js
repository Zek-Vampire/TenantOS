'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { isAllowedOrigin } = require('../src/utils/origin-policy');

const policy = {
  clientUrl: 'http://tenantos.local:5173',
  rootDomain: 'tenantos.local',
  allowLocalDevelopmentHosts: true,
};

test('allows the exact CLIENT_URL origin', () => {
  assert.equal(isAllowedOrigin('http://tenantos.local:5173', policy), true);
});

test('allows root domain and tenant subdomain origins', () => {
  assert.equal(isAllowedOrigin('http://tenantos.local:3000', policy), true);
  assert.equal(isAllowedOrigin('http://acme.tenantos.local:5173', policy), true);
  assert.equal(isAllowedOrigin('http://ghouls.tenantos.local:5173', policy), true);
  assert.equal(
    isAllowedOrigin('https://ghouls.tenantos.com', {
      clientUrl: 'https://app.tenantos.com',
      rootDomain: 'tenantos.com',
      allowLocalDevelopmentHosts: false,
    }),
    true
  );
});

test('allows localhost development origins only when enabled', () => {
  assert.equal(isAllowedOrigin('http://localhost:5173', policy), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:5173', policy), true);
});

test('denies unknown origins', () => {
  assert.equal(isAllowedOrigin('https://evil.com', policy), false);
  assert.equal(isAllowedOrigin('http://acme.tenantos.local.evil.com', policy), false);
  assert.equal(isAllowedOrigin('http://tenantos.local.evil.com', policy), false);
  assert.equal(isAllowedOrigin('http://evil-tenantos.local:5173', policy), false);
  assert.equal(isAllowedOrigin('file://tenantos.local', policy), false);
  assert.equal(isAllowedOrigin('http://user:pass@acme.tenantos.local', policy), false);
});

test('denies a missing Origin header', () => {
  assert.equal(isAllowedOrigin(undefined, policy), false);
  assert.equal(isAllowedOrigin('', policy), false);
});

test('does not allow localhost outside development', () => {
  const production = {
    clientUrl: 'https://tenantos.local',
    rootDomain: 'tenantos.local',
    allowLocalDevelopmentHosts: false,
  };

  // Other localhost ports are not trusted outside development.
  assert.equal(isAllowedOrigin('http://localhost:3000', production), false);
  assert.equal(isAllowedOrigin('http://127.0.0.1:5173', production), false);
  assert.equal(isAllowedOrigin('https://acme.example.com', production), false);
  // The root domain and its tenant subdomains are still allowed.
  assert.equal(isAllowedOrigin('https://acme.tenantos.local', production), true);
});

// Integration: the CORS middleware must echo allowed origins and stay silent for others.
const request = (port, pathname, host, origin) =>
  new Promise((resolve, reject) => {
    const headers = { Host: host };
    if (origin) {
      headers.Origin = origin;
    }

    const req = http.request({ host: '127.0.0.1', port, path: pathname, headers }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });

    req.on('error', reject);
    req.end();
  });

const app = require('../src/app');

let server;
let port;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  port = server.address().port;
});

test.after(() => new Promise((resolve) => server.close(resolve)));

test('health endpoint works on the root domain and on any host', async () => {
  const root = await request(port, '/api/v1/health', 'tenantos.local');
  assert.equal(root.status, 200);
  assert.equal(JSON.parse(root.body).message, 'TenantOS API is running');

  const probe = await request(port, '/api/v1/health', '127.0.0.1');
  assert.equal(probe.status, 200);
});

test('tenant route returns the resolved context for an allowed origin', async () => {
  const response = await request(
    port,
    '/api/v1/tenant/context',
    'acme.tenantos.local:5000',
    'http://acme.tenantos.local:5173'
  );

  assert.equal(response.status, 200);
  assert.equal(
    response.headers['access-control-allow-origin'],
    'http://acme.tenantos.local:5173'
  );
  assert.equal(response.headers['access-control-allow-credentials'], 'true');
  assert.deepEqual(JSON.parse(response.body).data.tenant, {
    slug: 'acme',
    hostname: 'acme.tenantos.local',
  });
});

test('a second tenant hostname resolves to its own slug', async () => {
  const response = await request(
    port,
    '/api/v1/tenant/context',
    'ghouls.tenantos.local:5000',
    'http://ghouls.tenantos.local:5173'
  );

  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body).data.tenant, {
    slug: 'ghouls',
    hostname: 'ghouls.tenantos.local',
  });
});

test('tenant route refuses the root domain', async () => {
  const response = await request(port, '/api/v1/tenant/context', 'tenantos.local');

  assert.equal(response.status, 400);
  assert.equal(JSON.parse(response.body).error.code, 'TENANT_REQUIRED');
});

test('reserved subdomain returns a structured 403', async () => {
  const response = await request(port, '/api/v1/tenant/context', 'api.tenantos.local');

  assert.equal(response.status, 403);
  assert.equal(JSON.parse(response.body).error.code, 'RESERVED_SUBDOMAIN');
});

test('nested subdomain returns a structured 400', async () => {
  const response = await request(port, '/api/v1/tenant/context', 'a.b.tenantos.local');

  assert.equal(response.status, 400);
  assert.equal(JSON.parse(response.body).error.code, 'INVALID_HOSTNAME');
});

test('unsupported domain returns a structured error', async () => {
  const response = await request(port, '/api/v1/tenant/context', 'acme.example.com');

  assert.equal(response.status, 400);
  assert.equal(JSON.parse(response.body).error.code, 'UNSUPPORTED_DOMAIN');
});

test('disallowed origin gets no CORS header', async () => {
  const response = await request(
    port,
    '/api/v1/tenant/context',
    'acme.tenantos.local',
    'https://evil.com'
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers['access-control-allow-origin'], undefined);
});

test('unknown tenant path keeps the structured 404', async () => {
  const response = await request(port, '/api/v1/nope', 'acme.tenantos.local');

  assert.equal(response.status, 404);
  assert.equal(JSON.parse(response.body).error.code, 'NOT_FOUND');
});
