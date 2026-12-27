// Synthetic benchmark for Phase 4 analytics and member ordering helpers.
// Run from frontend/: node scripts/bench-phase4-analytics.mjs
import { performance } from 'node:perf_hooks';
import {
  filterByDateRange,
  summarizeUsage,
  comparePeriods,
  deriveInsights,
} from '../src/features/dashboard/analytics.js';
import { orderMembers } from '../src/features/users/orderMembers.js';

function members(count) {
  const statuses = ['active', 'invited', 'suspended'];
  return Array.from({ length: count }, (_, index) => ({
    id: 'usr-' + index,
    name: 'Member ' + String(index).padStart(5, '0'),
    email: `member${index}@acme.tenantos.local`,
    role: 'Viewer',
    status: statuses[index % statuses.length],
    lastActiveAt: index % 7 === 0 ? null : new Date(Date.UTC(2026, 0, 1) + index * 60000).toISOString(),
  }));
}

function daily(count) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(2026, 0, 1) + index * 86400000).toISOString().slice(0, 10);
    return { date, requests: 1000 + ((index * 37) % 500) };
  });
}

function measure(label, callback, iterations = 20) {
  const runs = [];
  for (let i = 0; i < iterations; i += 1) {
    const start = performance.now();
    callback();
    runs.push(performance.now() - start);
  }
  runs.sort((a, b) => a - b);
  const median = runs[Math.floor(runs.length / 2)];
  console.log(`${label}: median ${median.toFixed(2)} ms (min ${runs[0].toFixed(2)}, max ${runs.at(-1).toFixed(2)})`);
}

console.log('Synthetic data only. Node.js, no browser rendering or DOM involved.');
for (const count of [100, 1000, 5000]) {
  const rows = members(count);
  measure(`orderMembers ${count} rows (by name, ascending)`, () => orderMembers(rows, 'ascending', 'name'));
  measure(`orderMembers ${count} rows (lastActiveAt, descending)`, () => orderMembers(rows, 'descending', 'lastActiveAt'));
  measure(`filter ${count} member rows by status`, () => rows.filter((row) => row.status === 'active'));
}
for (const days of [100, 1000, 5000]) {
  const usage = {
    usedRequests: 100000,
    includedRequests: 250000,
    seatsUsed: 10,
    seatsIncluded: 25,
    daily: daily(days),
    endpoints: [{ method: 'GET', path: '/users', requests: 50 }],
  };
  measure(`summarizeUsage ${days} daily rows`, () => summarizeUsage(usage));
  measure(`filterByDateRange ${days} daily rows`, () =>
    filterByDateRange(usage.daily, { from: '2026-06-01', to: '2026-12-31' }));
  measure(`comparePeriods ${days} daily rows`, () => comparePeriods(usage.daily, 30));
  measure(`deriveInsights ${days} daily rows`, () => deriveInsights({ usage, stats: { totalUsers: 10, activeUsers: 8, pendingInvites: 2 } }));
}
