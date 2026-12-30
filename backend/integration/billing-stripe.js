'use strict';

// Optional, read-only Stripe sandbox check. No customers, subscriptions or usage writes.
const test = require('node:test');
const { loadBillingConfig, inspectPrice, clientFor } = require('../src/modules/billing/stripe');

test('Stripe test account exposes a compatible recurring price and meter', {
  skip: !process.env.STRIPE_SECRET_KEY && 'No Stripe test credentials',
}, async () => {
  const config = loadBillingConfig(process.env);
  if (!config || config.live) throw Error('Enabled Stripe test configuration required');
  try {
    await inspectPrice(clientFor(config), config);
  } catch {
    throw Error('Stripe test price inspection failed');
  }
});
