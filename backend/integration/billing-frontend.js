'use strict';

// Load the actual frontend normalizers from a combined snapshot.
const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('../tests/fixtures/billing');

test('M3 billing normalizers preserve projected service data including zero usage', async () => {
  const { cleanSubscription, cleanUsage } = await import('../../frontend/src/features/billing/metrics.js');
  const f = fixture();
  await f.api.subscribe(f.actor);
  const subscription = await f.api.getSubscription(f.actor);
  assert.deepEqual(cleanSubscription(subscription), subscription);
  assert.equal(cleanUsage(await f.api.getUsage(f.actor)).usedRequests, 0);
  await f.record();
  const usage = await f.api.getUsage(f.actor);
  assert.deepEqual(cleanUsage(usage), { ...usage, includedRequests: undefined });
});
