'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTenantBrowser } = require('../src/tenant-browser');
const { createTenantService } = require('../src/modules/tenant/tenant.service');
const { createTenantIntegration, createDatabaseHooks } = require('../src/tenant-integration');

function fixture() {
  const record = { id: 'a', slug: 'acme', name: 'Acme', status: 'active', frontendOrigin: 'https://acme.example' };
  const tenantService = createTenantService({
    tenantRepository: {
      findBySlug: () => record,
      updateFrontendOrigin: ({ frontendOrigin }) => ({ id: 'a', status: 'active', frontendOrigin }),
    },
    normalizeFrontendOrigin: value => value,
  });
  const browser = createTenantBrowser({ getTenantContainer: () => ({ tenantService }) });
  const req = { tenant: Object.freeze({ ...record }), tenantContext: { slug: record.slug },
    headers: { origin: record.frontendOrigin, 'x-client-type': 'api' } };
  return { browser, req, record, tenantService };
}

test('browser mutations require the current registry origin, active verified ID and Host slug', async () => {
  const { browser, req, record } = fixture();
  const validate = () => browser.validateOrigin(req, {}, error => { if (error) throw error; });
  await validate();
  for (const value of [null, undefined, 'null', '*', ['https://acme.example'], 'https://globex.example',
    'http://acme.example', 'https://acme.example:443', 'https://user@acme.example', 'https://acme.example/',
    'https://acme.example?q', 'https://acme.example#', 'https://acme.example,path', 'https://acme.example:444']) {
    req.headers.origin = value;
    await assert.rejects(validate(), { statusCode: 403 });
  }
  req.headers.origin = record.frontendOrigin;
  req.tenantContext.slug = 'globex';
  await assert.rejects(validate(), { statusCode: 403 });
  req.tenantContext.slug = 'acme';
  record.id = 'b';
  await assert.rejects(validate(), { statusCode: 403 });
  record.id = 'a';
  record.frontendOrigin = undefined;
  await assert.rejects(validate(), { statusCode: 403 });
  record.status = 'suspended';
  await assert.rejects(validate(), { code: 'TENANT_INACTIVE' });
});

test('CORS helper grants credentialed preflight only to the matched origin', async () => {
  const { browser, req } = fixture();
  req.method = 'OPTIONS';
  req.headers['access-control-request-method'] = 'POST';
  async function preflight(origin) {
    req.headers.origin = origin;
    const headers = {};
    const res = { vary: () => {}, getHeader: k => headers[k], setHeader: (k, v) => { headers[k] = v; },
      end() { this.finished = true; } };
    await browser.tenantCors(req, res, err => { if (err) throw err; });
    return headers;
  }
  const allowed = await preflight('https://acme.example');
  assert.equal(allowed['Access-Control-Allow-Origin'], 'https://acme.example');
  assert.equal(allowed['Access-Control-Allow-Credentials'], 'true');
  const denied = await preflight('https://globex.example');
  assert.equal(denied['Access-Control-Allow-Origin'], undefined);
  assert.equal(denied['Access-Control-Allow-Credentials'], undefined);
});

test('tenant mutation and lifecycle exports coexist and only return public metadata', async () => {
  const { tenantService, record } = fixture();
  assert.equal(typeof createDatabaseHooks, 'function');
  const service = createTenantIntegration({ tenantService });
  const args = { tenantId: record.id, frontendOrigin: 'https://new.example' };
  await assert.rejects(service.updateFrontendOrigin(args), { statusCode: 403 });
  assert.deepEqual(await service.updateFrontendOrigin({ ...args, slug: record.slug }), {
    name: 'Acme', status: 'active', slug: 'acme', frontendOrigin: args.frontendOrigin,
  });
});

test('no global fallback on missing browser policy or a registry failure', async () => {
  const { req } = fixture();
  const missing = createTenantBrowser({ getTenantContainer: () => ({ tenantService: {} }) });
  await assert.rejects(missing.validateOrigin(req, {}, assert.fail), { code: 'SERVICE_CONFIGURATION_ERROR' });
  const tenantService = createTenantService({ tenantRepository: { findBySlug() { throw Error('private'); } } });
  const unavailable = createTenantBrowser({ getTenantContainer: () => ({ tenantService }) });
  await assert.rejects(unavailable.validateOrigin(req, {}, assert.fail), { code: 'TENANT_REPOSITORY_FAILURE' });
});
