import { expect, it } from 'vitest';
import { cleanSubscription, cleanUsage, isNonEmptyString, optionalPanel } from '../src/features/billing/metrics.js';

it('requires real nonempty labels without coercion', () => {
  for (const input of [null, 2, false, ['name'], {}, '  ']) {
    expect(isNonEmptyString(input)).toBe(false);
    expect(cleanSubscription({planName: input})).toBeNull();
  }
  expect(cleanSubscription({planName: ' Team '}).planName).toBe('Team');
});

it('rejects a response containing only invalid dates but keeps zero readings', () => {
  expect(cleanUsage({daily: [{date: {}, requests: 2}]})).toBeNull();
  expect(cleanUsage({daily: [{date: '2026-03-01', requests: 0}]}).daily).toHaveLength(1);
});

it('keeps aborts distinct from an optional panel outage', async () => {
  const abort = new DOMException('Stopped', 'AbortError');
  await expect(optionalPanel(Promise.reject(abort))).rejects.toBe(abort);
  await expect(optionalPanel(Promise.reject(null))).resolves.toBeNull();
});
