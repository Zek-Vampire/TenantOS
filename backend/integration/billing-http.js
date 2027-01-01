'use strict';

// Run in a combined snapshot. Real M1 HTTP boundary and Stripe signatures,
// simulated Stripe API and storage. Bind only to loopback.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { fixture } = require('../tests/fixtures/billing');

test.afterEach(() => require('../src/runtime/app-runtime').appRuntime.reset());

test('the Stripe route commits a signed update once before acknowledging it', async t => {
  const f = fixture();
  const app = require('../src/app');
  const { appRuntime } = require('../src/runtime/app-runtime');
  await f.api.subscribe(f.actor);
  const tenantService = { getActiveTenant: () => ({ id: 'acme', slug: 'acme', status: 'active', name: 'Acme' }) };
  appRuntime.setTenantContainer({ tenantService, ...f.runtime.services });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const body = JSON.stringify({ type: 'customer.subscription.updated', id: 'evt_update', livemode: false,
    data: { object: { object: 'subscription', id: f.sub.id, customer: f.customer.id } } });
  const signature = f.stripe.webhooks.generateTestHeaderString({ payload: body, secret: f.config.webhook });
  function post(payload) {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: server.address().port,
        method: 'POST', path: '/api/v1/billing/webhook', headers: {
          Host: 'acme.tenantos.local', 'Content-Type': 'application/json', 'stripe-signature': signature,
        } }, res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(payload);
    });
  }
  f.sub.status = 'paused';
  assert.equal(await post(body + ' '), 400);
  assert.equal(f.receipts.size, 0);
  assert.equal(await post(body), 200);
  assert.equal(f.account.subscription.status, 'paused');
  const revision = f.account.revision;
  assert.equal(await post(body), 200);
  assert.equal(f.account.revision, revision);
  assert.equal(f.receipts.size, 1);
  assert.equal(f.webhook.rows.get('evt_update').status, 'completed');
  assert.equal(f.webhook.calls.filter(c => c.name === 'complete').length, 1);
  f.webhook.master.claim = async () => ({ outcome: 'busy' });
  assert.equal(await post(body), 503, 'an unresolved claim must never be acknowledged');
});

const origin = 'https://acme.example.com';
function request(port, method, path, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: '/api/v1/billing/' + path,
      headers: { Host: 'acme.tenantos.local', Origin: origin, Authorization: 'Bearer fixture',
        'Content-Type': 'application/json', Connection: 'close' } }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(raw) }); }
        catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.end(method === 'POST' ? JSON.stringify(body) : undefined);
  });
}

const routes = [
  ['GET', 'subscription', 'getSubscription', false],
  ['GET', 'subscription', 'getSubscription', true],
  ['GET', 'usage', 'getUsage', true],
  ['GET', 'invoices', 'listInvoices', true],
  ['POST', 'subscribe', 'subscribe', false,
    { email: 'example@example.test', priceId: 'price_test', successUrl: origin, cancelUrl: origin }],
  ['POST', 'cancel', 'cancelSubscription', true],
  ['POST', 'portal', 'openPortal', true, { returnUrl: origin }],
  ['POST', 'usage', 'reportUsage', true, { metric: 'api_requests', quantity: '1' }],
];
for (const [method, path, name, subscribed, legacy] of routes) {
  test(method + ' /billing/' + path + ' → ' + name + (subscribed ? ' with plan' : ' without plan'), async t => {
    const f = fixture();
    if (subscribed) await f.api.subscribe(f.actor);
    const calls = [];
    const { appRuntime } = require('../src/runtime/app-runtime');
    appRuntime.setTenantContainer({
      tenantService: { getActiveTenant: () => ({ id: 'acme', slug: 'acme', name: 'Acme',
        status: 'active', frontendOrigin: origin }) },
      authService: { authenticateAccessToken: () => ({ ...f.actor.principal, sessionId: 's', tokenId: 't' }) },
      permissionService: f.dependencies.permissionService,
      billingService(tenantId) {
        const service = f.runtime.services.billingService(tenantId);
        return { async [name](input) {
          const call = { tenantId, input };
          calls.push(call);
          call.result = await service[name](input);
          return call.result;
        } };
      },
    });
    const server = require('../src/app').listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const port = server.address().port;
    const response = await request(port, method, path, {});
    if (legacy && response.status === 400) {
      // Diagnose the old schema separately. It cannot make the empty-body test pass.
      const probe = await request(port, method, path, legacy);
      t.diagnostic('Empty body returned 400. Legacy probe returned ' + probe.status);
    }
    const [call] = calls;
    assert.equal(call?.tenantId, 'acme', name + ' did not reach the verified factory');
    assert.deepEqual(call.input.principal, f.actor.principal);
    assert.deepEqual(Object.keys(call.input), ['principal'], name + ' must receive only principal');
    assert.equal(response.status, name === 'subscribe' ? 201 : 200);
    assert.deepEqual(response.body, { success: true, data: call.result }, name + ' must return the direct M2 projection');
  });
}
