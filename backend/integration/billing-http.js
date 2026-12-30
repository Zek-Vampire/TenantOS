'use strict';

// Run in a combined snapshot. Real M1 HTTP boundary and Stripe signatures,
// simulated Stripe API and storage. Bind only to loopback.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { fixture } = require('../tests/fixtures/billing');

test('the Stripe route commits a signed update once before acknowledging it', async t => {
  const f = fixture();
  const previous = process.env.STRIPE_WEBHOOK_SECRET;
  process.env.STRIPE_WEBHOOK_SECRET = f.config.webhook;
  t.after(() => {
    if (previous === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = previous;
  });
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
});
