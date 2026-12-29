import { describe, expect, it } from 'vitest';
import {
  availableWindowSize,
  comparePeriods,
  deriveInsights,
  filterByDateRange,
  measuredDaily,
  seatUtilization,
  summarizeUsage,
  validDaily,
  workspaceHealth,
} from '../src/features/dashboard/analytics.js';
import {
  clearPreferences,
  DASHBOARD_WIDGETS,
  defaultPreferences,
  loadPreferences,
  moveWidget,
  normalizePreferences,
  preferenceKey,
  savePreferences,
  toggleWidget,
  visibleWidgets,
} from '../src/features/dashboard/preferences.js';
import { csvCell, sanitizeFilename, toCsv } from '../src/utils/csv.js';

const days = (count, start = 1) =>
  Array.from({ length: count }, (_, index) => ({
    date: `2026-12-${String(start + index).padStart(2, '0')}`,
    requests: (index + 1) * 100,
  }));

describe('Phase 4 analytics metrics', () => {
  it('keeps missing and invalid usage values null instead of zero', () => {
    const empty = summarizeUsage(null);
    expect(empty.used).toBeNull();
    expect(empty.included).toBeNull();
    expect(empty.total).toBeNull();
    expect(empty.quotaPct).toBeNull();
    expect(empty.overage).toBeNull();

    const invalid = summarizeUsage({
      usedRequests: -5,
      includedRequests: 'many',
      daily: [{ date: 'not-a-date', requests: 50 }, { date: '2026-12-01', requests: -1 }],
    });
    expect(invalid.days).toHaveLength(0);
    expect(invalid.used).toBeNull();
    expect(invalid.dayCount).toBe(0);
  });

  it('accepts zero readings and reports overage correctly', () => {
    const zero = summarizeUsage({ usedRequests: 0, includedRequests: 100, daily: [{ date: '2026-12-01', requests: 0 }] });
    expect(zero.dayCount).toBe(1);
    expect(zero.total).toBe(0);
    expect(zero.quotaPct).toBe(0);
    expect(zero.overage).toBe(0);

    const over = summarizeUsage({ usedRequests: 150, includedRequests: 100, daily: days(2) });
    expect(over.remaining).toBe(-50);
    expect(over.overage).toBe(50);
    expect(over.quotaPct).toBe(100);
  });

  it('filters date ranges inclusively and handles reversed bounds', () => {
    const rows = validDaily(days(5));
    expect(rows).toHaveLength(5);
    expect(filterByDateRange(rows, { from: '2026-12-02', to: '2026-12-04' }).map((d) => d.date))
      .toEqual(['2026-12-02', '2026-12-03', '2026-12-04']);
    expect(filterByDateRange(rows, { from: '2026-12-04', to: '2026-12-02' }).map((d) => d.date))
      .toEqual(['2026-12-02', '2026-12-03', '2026-12-04']);
    expect(filterByDateRange(rows, { from: 'bad', to: '' })).toHaveLength(5);
    expect(measuredDaily([{ date: '2026-12-01', requests: 1 }, { date: '2026-12-02', requests: null }]))
      .toHaveLength(1);
    expect(validDaily(days(3)).map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });

  it('compares equal periods and refuses zero or incomplete baselines', () => {
    const complete = days(4);
    const result = comparePeriods(complete, 2);
    expect(result.available).toBe(true);
    expect(result.previousTotal).toBe(300);
    expect(result.currentTotal).toBe(700);
    expect(result.deltaPct).toBeCloseTo(133.3, 1);

    const incomplete = comparePeriods(days(3), 2);
    expect(incomplete.available).toBe(false);
    expect(incomplete.reason).toMatch(/Not enough recorded days/);

    const zeroBaseline = comparePeriods(
      [
        { date: '2026-12-01', requests: 0 },
        { date: '2026-12-02', requests: 0 },
        { date: '2026-12-03', requests: 1 },
        { date: '2026-12-04', requests: 2 },
      ],
      2
    );
    expect(zeroBaseline.available).toBe(false);
    expect(zeroBaseline.reason).toMatch(/zero/);
    expect(comparePeriods(days(4), 0).available).toBe(false);
    expect(availableWindowSize(days(5))).toBe(2);
  });

  it('handles unlimited, missing, zero and exceeded seat limits', () => {
    expect(seatUtilization(3, Infinity)).toMatchObject({ status: 'unlimited', pct: null });
    expect(seatUtilization(3, null)).toMatchObject({ status: 'unavailable', pct: null });
    expect(seatUtilization(null, 10)).toMatchObject({ status: 'unavailable' });
    expect(seatUtilization(2, 10)).toMatchObject({ status: 'ok', pct: 20, remaining: 8 });
    expect(seatUtilization(9, 10)).toMatchObject({ status: 'attention', pct: 90, remaining: 1 });
    expect(seatUtilization(12, 10)).toMatchObject({ status: 'over', remaining: -2, overage: 2 });
    expect(seatUtilization(1, 0)).toMatchObject({ status: 'over', overage: 1 });
    expect(seatUtilization(0, 0)).toMatchObject({ status: 'zero' });
  });

  it('builds separate health categories with explicit sources and no score', () => {
    const categories = workspaceHealth({
      tenant: { status: 'active' },
      workspaceHost: 'acme.tenantos.local',
      stats: { totalUsers: 10, activeUsers: 7, pendingInvites: 2 },
      usage: { usedRequests: 95, includedRequests: 100, seatsUsed: 3, seatsIncluded: 4 },
      subscription: { planName: 'Growth', status: 'active', seats: 4 },
      source: 'DEMO',
    });
    const ids = categories.map((item) => item.id);
    expect(ids).toEqual(['workspace', 'members', 'seats', 'requests', 'subscription']);
    expect(categories.some((item) => /score/i.test(item.title))).toBe(false);
    expect(categories[0].source).toBe('LIVE');
    expect(categories[1].status).toBe('attention');
    expect(categories[1].detail).toContain('1 suspended');
    expect(categories[1].source).toBe('DERIVED');
    expect(categories[3].status).toBe('attention');
    expect(categories[3].statusLabel).toMatch(/Near the included request quota/);

    const missing = workspaceHealth({ tenant: null, stats: {}, usage: null, subscription: null });
    expect(missing.find((item) => item.id === 'workspace').status).toBe('unavailable');
    expect(missing.find((item) => item.id === 'members').status).toBe('unavailable');
    expect(missing.find((item) => item.id === 'seats').status).toBe('unavailable');
    expect(missing.find((item) => item.id === 'requests').status).toBe('unavailable');
    expect(missing.find((item) => item.id === 'subscription').status).toBe('unavailable');
  });

  it('derives explainable insights and labels unavailable comparisons', () => {
    const insights = deriveInsights({
      stats: { totalUsers: 4, activeUsers: 3, pendingInvites: 1 },
      usage: {
        usedRequests: 150,
        includedRequests: 100,
        seatsUsed: 20,
        seatsIncluded: 25,
        daily: days(14),
        endpoints: [
          { method: 'GET', path: '/users', requests: 10 },
          { method: 'POST', path: '/invitations', requests: 50 },
        ],
      },
    });
    const byId = Object.fromEntries(insights.map((item) => [item.id, item]));
    expect(byId['top-route'].value).toBe('POST /invitations');
    expect(byId.quota.value).toBe('100%');
    expect(byId.seats.value).toBe('5');
    expect(byId.members.detail).toBe('3 active · 1 invited');
    expect(byId['peak-day'].value).toBe('1,400');
    expect(byId['recent-change'].value).toMatch(/^\+/);
    for (const insight of insights) {
      expect(['DEMO', 'DERIVED']).toContain(insight.source);
      expect(insight.calculation).toBeTruthy();
      expect(insight.period).toBeTruthy();
    }

    const zeroBaseline = deriveInsights({
      usage: {
        daily: [
          { date: '2026-12-01', requests: 0 },
          { date: '2026-12-02', requests: 0 },
          { date: '2026-12-03', requests: 1 },
          { date: '2026-12-04', requests: 2 },
        ],
      },
    });
    expect(zeroBaseline.find((item) => item.id === 'recent-change').value).toBe('Unavailable');
    expect(zeroBaseline.some((item) => item.id === 'top-route')).toBe(false);
    const limited = deriveInsights({ usage: { daily: days(1), usedRequests: 10, includedRequests: 20 } });
    expect(limited.some((item) => item.id === 'recent-change')).toBe(false);
    const noData = deriveInsights({});
    expect(noData).toEqual([]);
  });
});

describe('Phase 4 dashboard preferences', () => {
  it('stores only allowlisted widget ids and blocks hiding required widgets', () => {
    const normalized = normalizePreferences({
      version: 1,
      columns: { main: ['evil', 'activity', 'activity', 42], side: ['insights', 'workspace-card'] },
      hidden: ['stats', 'setup', 'unknown', 'setup'],
    });
    expect(normalized.columns.main).toContain('activity');
    expect(normalized.columns.main).not.toContain('evil');
    expect(normalized.columns.side).not.toContain('insights');
    expect(normalized.columns.main.filter((id) => id === 'activity')).toHaveLength(1);
    expect(normalized.columns.side[0]).toBe('workspace-card');
    expect(normalized.hidden).toEqual(['setup']);
    expect(normalized.hidden).not.toContain('stats');
    expect(normalizePreferences({ version: 99 }).version).toBe(1);
    expect(normalizePreferences('broken')).toEqual(defaultPreferences());
    expect(normalizePreferences(null).columns.main).toContain('usage-trend');
  });

  it('recovers from corrupted storage and isolates tenant and account keys', () => {
    const memory = new Map();
    const storage = {
      getItem: (key) => (memory.has(key) ? memory.get(key) : null),
      setItem: (key, value) => memory.set(key, value),
      removeItem: (key) => memory.delete(key),
    };
    savePreferences({
      tenantSlug: 'acme',
      userKey: 'user-1',
      storage,
      preferences: { ...defaultPreferences(), hidden: ['insights'] },
    });
    const loaded = loadPreferences({ tenantSlug: 'acme', userKey: 'user-1', storage });
    expect(loaded.preferences.hidden).toEqual(['insights']);
    expect(loaded.available).toBe(true);
    expect(loadPreferences({ tenantSlug: 'globex', userKey: 'user-1', storage }).preferences.hidden).toEqual([]);
    expect(loadPreferences({ tenantSlug: 'acme', userKey: 'user-2', storage }).preferences.hidden).toEqual([]);
    expect(preferenceKey('acme', 'user-1')).not.toBe(preferenceKey('acme', 'user-2'));

    memory.set(preferenceKey('acme', 'user-1'), '{not json');
    const recovered = loadPreferences({ tenantSlug: 'acme', userKey: 'user-1', storage });
    expect(recovered.preferences).toEqual(defaultPreferences());
    expect(recovered.recovered).toBe(true);

    expect(loadPreferences({ tenantSlug: 'acme', userKey: 'x', storage: null }).available).toBe(false);
    expect(savePreferences({ tenantSlug: 'acme', userKey: 'x', preferences: defaultPreferences(), storage: null })).toBe(false);
    expect(clearPreferences({ tenantSlug: 'acme', userKey: 'user-1', storage })).toBe(true);
    expect(memory.has(preferenceKey('acme', 'user-1'))).toBe(false);
  });

  it('moves, hides and filters widgets by permission', () => {
    const start = defaultPreferences();
    const moved = moveWidget(start, 'activity', 'up');
    const main = moved.columns.main;
    expect(main.indexOf('activity')).toBe(main.indexOf('insights') - 1);
    expect(moveWidget(start, 'stats', 'down')).toEqual(start);
    expect(moveWidget(start, 'usage-trend', 'up')).toEqual(start);
    expect(moveWidget(start, 'quick-actions', 'down')).toEqual(start);

    const hidden = toggleWidget(start, 'setup', false);
    expect(hidden.hidden).toEqual(['setup']);
    expect(toggleWidget(hidden, 'setup', true).hidden).toEqual([]);
    expect(toggleWidget(start, 'stats', false).hidden).toEqual([]);
    expect(toggleWidget(start, 'made-up', false).hidden).toEqual([]);

    const allowed = visibleWidgets({ ...start, hidden: ['setup'] }, 'side', (permission) => permission === 'billing.read');
    expect(allowed.map((widget) => widget.id)).not.toContain('setup');
    const mainAllowed = visibleWidgets(start, 'main', () => false);
    expect(mainAllowed.map((widget) => widget.id)).not.toContain('usage-trend');
    expect(DASHBOARD_WIDGETS.find((widget) => widget.id === 'stats').required).toBe(true);
  });
});

describe('Phase 4 CSV helpers', () => {
  it('escapes commas, quotes and line breaks and blocks formula injection', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-cmd')).toBe("'-cmd");
    expect(csvCell('@import')).toBe("'@import");
    expect(csvCell('\t=1')).toBe("'\t=1");
    expect(csvCell('"=1')).toBe('\"\"\"=1\"');
    expect(csvCell(42)).toBe('42');
    expect(csvCell(null)).toBe('');
  });

  it('builds CSV rows with headers and safe filenames', () => {
    const csv = toCsv(
      [{ date: '2026-12-01', requests: 5 }, { date: '=2+2', requests: 6 }],
      [{ key: 'date', label: 'Date' }, { key: 'requests', label: 'Requests' }]
    );
    expect(csv).toBe("Date,Requests\r\n2026-12-01,5\r\n'=2+2,6\r\n");
    expect(sanitizeFilename('../../etc/passwd')).toBe('etc-passwd');
    expect(sanitizeFilename('Résumé report 2026')).toBe('Resume-report-2026');
    expect(sanitizeFilename('   ')).toBe('tenantos-report');
    expect(sanitizeFilename('a'.repeat(200))).toHaveLength(80);
  });
});
