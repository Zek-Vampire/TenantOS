import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  can: vi.fn(),
  isAuthenticated: true,
  isLoading: false,
  user: { id: 'user-1', email: 'admin@acme.tenantos.local' },
}));
const tenantState = vi.hoisted(() => ({ slug: 'acme', usingMocks: true }));
const service = vi.hoisted(() => ({
  getSubscription: vi.fn(),
  getUsageMetrics: vi.fn(),
  getInvoices: vi.fn(),
}));

vi.mock('../src/contexts/AuthContext.jsx', () => ({ useAuthContext: () => auth }));
vi.mock('../src/hooks/useTenant.js', () => ({ useTenant: () => ({ ...tenantState, baseDomain: 'tenantos.local' }) }));
vi.mock('../src/features/billing/services/billing.service.js', () => ({ billingService: service }));

import ProtectedRoute from '../src/components/ProtectedRoute.jsx';
import BillingPage from '../src/features/billing/pages/BillingPage.jsx';
import UsageMetrics from '../src/features/billing/components/UsageMetrics.jsx';
import UsageReport from '../src/features/billing/components/UsageReport.jsx';
import { cleanSubscription, cleanUsage, optionalPanel } from '../src/features/billing/metrics.js';
import {
  LIVE_BILLING_ENABLED,
  gatedLiveBillingAdapter,
  normalizeInvoiceListEnvelope,
} from '../src/features/billing/billingContract.js';
import {
  analyzeDailyRecords,
  comparePeriods,
  summarizeUsage,
} from '../src/features/dashboard/analytics.js';
import { isValidCalendarDay, isValidIsoDate, safeSum } from '../src/utils/format.js';
import { getOperation } from '../src/services/endpoints.js';
import { tokenStore } from '../src/services/tokenStore.js';

const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true };

const SUB = {
  planName: 'Growth',
  status: 'active',
  priceCents: 14900,
  currency: 'USD',
  interval: 'month',
  seats: 25,
  renewsOn: '2027-01-01',
  paymentMethod: { brand: 'Visa', last4: '4242' },
};

const USAGE = {
  usedRequests: 142308,
  includedRequests: 250000,
  seatsUsed: 4,
  seatsIncluded: 25,
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  daily: [
    { date: '2026-12-03', requests: 200 },
    { date: '2026-12-01', requests: 0 },
    { date: '2026-12-02', requests: 100 },
  ],
  endpoints: [
    { method: 'get', path: '/api/v1/users', requests: 52480 },
    { method: 'POST', path: '/api/v1/roles', requests: 420 },
  ],
  syncStatus: 'synced',
  lastSyncedAt: '2026-12-12T09:45:00.000Z',
};

const INVOICES = [
  { id: 'inv-1', reference: 'ACM-2026-12', date: '2026-12-01', amountCents: 14900, currency: 'USD', status: 'paid' },
];

function renderBilling() {
  return render(
    <MemoryRouter future={routerFuture}>
      <ProtectedRoute permission="billing.read">
        <BillingPage />
      </ProtectedRoute>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  tenantState.slug = 'acme';
  tenantState.usingMocks = true;
  auth.user = { id: 'user-1', email: 'admin@acme.tenantos.local' };
  auth.isAuthenticated = true;
  auth.isLoading = false;
  auth.can.mockImplementation((permission) => permission === 'billing.read' || permission === 'billing.update');
  service.getSubscription.mockResolvedValue(SUB);
  service.getUsageMetrics.mockResolvedValue(USAGE);
  service.getInvoices.mockResolvedValue({ success: true, data: { invoices: INVOICES } });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Day 5 strict usage normalization & data quality', () => {
  it('enforces strict allowlist and rejects impossible dates and reversed periods', () => {
    expect(isValidCalendarDay('2026-02-28')).toBe(true);
    expect(isValidCalendarDay('2026-02-29')).toBe(false);
    expect(isValidCalendarDay('2026-02-31')).toBe(false);
    expect(isValidCalendarDay('2026-13-01')).toBe(false);
    expect(isValidIsoDate('2026-02-31T12:00:00.000Z')).toBe(false);
    expect(isValidIsoDate('2026-12-12T09:45:00.000Z')).toBe(true);

    const cleaned = cleanUsage({
      ...USAGE,
      periodStart: '2026-12-31',
      periodEnd: '2026-12-01',
      rawStripeObject: { secret: 'must-be-dropped' },
      syncStatus: 'totally_made_up',
      daily: [
        { date: '2026-02-31', requests: 50 },
        { date: '2026-12-03', requests: 200 },
        { date: '2026-12-01', requests: 0 },
        { date: '2026-12-02', requests: null },
      ],
    });

    expect(Object.hasOwn(cleaned, 'rawStripeObject')).toBe(false);
    expect(cleaned.periodStart).toBeUndefined();
    expect(cleaned.periodEnd).toBeUndefined();
    expect(cleaned.syncStatus).toBe('unknown');
    expect(cleaned.dataQuality.reversedPeriod).toBe(true);
    expect(cleaned.dataQuality.invalidSyncStatus).toBe(true);
    expect(cleaned.dataQuality.invalidDailyCount).toBe(1);
    // Unsorted records are sorted deterministically ascending; zero stays 0; missing stays null.
    expect(cleaned.daily.map((d) => [d.date, d.requests])).toEqual([
      ['2026-12-01', 0],
      ['2026-12-02', null],
      ['2026-12-03', 200],
    ]);
    // cleanSubscription also strips unknown fields via normalizeSubscriptionDto.
    const sub = cleanSubscription({ ...SUB, rawStripeSub: 'drop-me' });
    expect(Object.hasOwn(sub, 'rawStripeSub')).toBe(false);
  });

  it('distinguishes zero, missing, invalid, and unsupported unlimited quotas', () => {
    expect(cleanUsage({ usedRequests: 10, includedRequests: 0 }).includedRequests).toBe(0);
    expect(cleanUsage({ usedRequests: 10, includedRequests: undefined }).includedRequests).toBeUndefined();
    expect(cleanUsage({ usedRequests: 10, includedRequests: null }).includedRequests).toBeUndefined();
    expect(cleanUsage({ usedRequests: 10, includedRequests: -1 }).includedRequests).toBeUndefined();
    expect(cleanUsage({ usedRequests: 10, includedRequests: 12.5 }).includedRequests).toBeUndefined();
    expect(cleanUsage({ usedRequests: 10, includedRequests: '100' }).includedRequests).toBeUndefined();
    expect(cleanUsage({ usedRequests: 10, includedRequests: NaN }).includedRequests).toBeUndefined();
    expect(cleanUsage({ usedRequests: 10, includedRequests: Infinity }).includedRequests).toBeUndefined();
    expect(cleanUsage(null)).toBeNull();
    expect(cleanUsage([])).toBeNull();
  });

  it('handles duplicate daily dates and duplicate endpoints without silent summing', () => {
    const analysis = analyzeDailyRecords([
      { date: '2026-12-01', requests: 10 },
      { date: '2026-12-01', requests: 20 },
      { date: '2026-12-02', requests: 5 },
    ]);
    expect(analysis.duplicateDates).toEqual(['2026-12-01']);
    expect(analysis.records).toEqual([
      { date: '2026-12-01', requests: null, ambiguous: true, duplicateCount: 2 },
      { date: '2026-12-02', requests: 5 },
    ]);

    const cleaned = cleanUsage({
      usedRequests: 35,
      includedRequests: 100,
      daily: [
        { date: '2026-12-01', requests: 10 },
        { date: '2026-12-01', requests: 20 },
        { date: '2026-12-02', requests: 5 },
      ],
      endpoints: [
        { method: 'GET', path: '/api/v1/users', requests: 10 },
        { method: 'get', path: '/api/v1/users', requests: 25 },
      ],
    });
    expect(cleaned.dataQuality.duplicateDailyDates).toEqual(['2026-12-01']);
    expect(cleaned.dataQuality.duplicateEndpoints).toEqual(['GET /api/v1/users']);
    expect(cleaned.endpoints[0].requests).toBeNull();
    expect(cleaned.dataQuality.dailyTotal).toBe(5);
  });

  it('guards against unsafe integer arithmetic overflow', () => {
    expect(safeSum([Number.MAX_SAFE_INTEGER, 1])).toBeNull();
    const overflowUsage = {
      usedRequests: 10,
      includedRequests: 100,
      daily: [
        { date: '2026-12-01', requests: Number.MAX_SAFE_INTEGER },
        { date: '2026-12-02', requests: 1 },
      ],
    };
    const cleaned = cleanUsage(overflowUsage);
    expect(cleaned.dataQuality.dailyOverflow).toBe(true);
    expect(cleaned.dataQuality.dailyTotal).toBeNull();
    expect(summarizeUsage(overflowUsage).total).toBeNull();
    expect(comparePeriods([
      { date: '2026-12-01', requests: 10 },
      { date: '2026-12-02', requests: 20 },
      { date: '2026-12-03', requests: Number.MAX_SAFE_INTEGER },
      { date: '2026-12-04', requests: 1 },
    ], 2)).toMatchObject({ available: false, reason: 'Request totals exceed safe integer precision.' });
  });

  it('flags future sync timestamps and unknown sync statuses without false freshness claims', () => {
    const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const cleaned = cleanUsage({ ...USAGE, syncStatus: 'bogus', lastSyncedAt: future });
    render(<UsageMetrics usage={cleaned} demo />);
    expect(screen.getByText('Sync unknown')).toBeTruthy();
    expect(screen.getByText(/Sync timestamp is in the future/i)).toBeTruthy();
    expect(screen.getByText(/Unrecognized sync status normalized to unknown/i)).toBeTruthy();
    expect(screen.getByText(/demo fixture sync/i)).toBeTruthy();
  });
});

describe('Day 5 billing resource lifecycle, isolation & reporting', () => {
  it('supports independent panel retry without reloading unrelated panels', async () => {
    service.getUsageMetrics.mockRejectedValueOnce(new Error('usage outage'));
    renderBilling();

    expect(await screen.findByText('Growth')).toBeTruthy();
    expect(screen.getByText('ACM-2026-12')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Usage unavailable.');

    const subCallsBefore = service.getSubscription.mock.calls.length;
    const invCallsBefore = service.getInvoices.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Synced')).toBeTruthy();
    expect(service.getSubscription).toHaveBeenCalledTimes(subCallsBefore);
    expect(service.getInvoices).toHaveBeenCalledTimes(invCallsBefore);
    expect(service.getUsageMetrics).toHaveBeenCalledTimes(2);
  });

  it('keeps stale usage data visibly marked when a refresh fails', async () => {
    renderBilling();
    expect(await screen.findByText('Synced')).toBeTruthy();

    service.getUsageMetrics.mockRejectedValueOnce(new Error('temporary outage'));
    const usageCard = screen.getByText('Metered usage').closest('section');
    const refreshBtn = usageCard.querySelector('button');
    fireEvent.click(refreshBtn);

    expect(await screen.findByText(/Refresh failed — showing last returned data/i)).toBeTruthy();
    expect(screen.getByText(/142,308 \/ 250,000 requests/)).toBeTruthy();
  });

  it('surfaces malformed or duplicate invoice envelopes as explicit errors, never empty lists', async () => {
    expect(() =>
      normalizeInvoiceListEnvelope({
        success: true,
        data: { invoices: [{ id: 'dup', status: 'paid' }, { id: 'dup', status: 'open' }] },
      })
    ).toThrow();

    service.getInvoices.mockResolvedValueOnce({ success: true, data: {} });
    renderBilling();
    expect(await screen.findByText(/Billing history is unavailable/i)).toBeTruthy();
    expect(screen.queryByText(/No invoices have been recorded/i)).toBeNull();
  });

  it('clears all protected billing panels immediately on 401/403', async () => {
    renderBilling();
    expect(await screen.findByText('Growth')).toBeTruthy();
    expect(screen.getByText('Synced')).toBeTruthy();
    expect(screen.getByText('ACM-2026-12')).toBeTruthy();

    service.getUsageMetrics.mockRejectedValueOnce({ status: 403, message: 'Forbidden by server' });
    const usageCard = screen.getByText('Metered usage').closest('section');
    fireEvent.click(usageCard.querySelector('button'));

    expect(await screen.findByText('Forbidden by server')).toBeTruthy();
    expect(screen.queryByText('Growth')).toBeNull();
    expect(screen.queryByText('ACM-2026-12')).toBeNull();
    expect(screen.queryByText('Metered usage')).toBeNull();
  });

  it('discards delayed responses from a previous tenant, account, or demo/live mode', async () => {
    let resolveOld;
    service.getUsageMetrics.mockImplementationOnce(
      () => new Promise((resolve) => { resolveOld = resolve; })
    );
    const view = renderBilling();

    tenantState.slug = 'globex';
    auth.user = { id: 'user-2', email: 'admin@globex.tenantos.local' };
    tenantState.usingMocks = false;
    service.getUsageMetrics.mockResolvedValueOnce({
      ...USAGE,
      usedRequests: 999,
      includedRequests: 1000,
    });
    view.rerender(
      <MemoryRouter future={routerFuture}>
        <ProtectedRoute permission="billing.read">
          <BillingPage />
        </ProtectedRoute>
      </MemoryRouter>
    );

    expect(await screen.findByText(/999 \/ 1,000 requests/)).toBeTruthy();
    await act(async () => {
      resolveOld({ ...USAGE, usedRequests: 88888, includedRequests: 99999 });
      await Promise.resolve();
    });
    expect(screen.queryByText(/88,888/)).toBeNull();
    expect(screen.getByText(/999 \/ 1,000 requests/)).toBeTruthy();
  });

  it('clears retained billing data and discards late responses after logout and same-account re-login', async () => {
    tokenStore.beginSession('acme');
    let resolveStale;
    service.getUsageMetrics.mockResolvedValueOnce({ ...USAGE, usedRequests: 11111, includedRequests: 50000 });
    const view = renderBilling();
    expect(await screen.findByText(/11,111 \/ 50,000 requests/)).toBeTruthy();

    // Simulate logout -> same-account re-login where slug, userId and usingMocks are unchanged
    // but tokenStore's session generation increments.
    service.getUsageMetrics.mockImplementationOnce(
      () => new Promise((resolve) => { resolveStale = resolve; })
    );
    const usageCard = screen.getByText('Metered usage').closest('section');
    fireEvent.click(usageCard.querySelector('button'));

    tokenStore.clear('acme');
    tokenStore.beginSession('acme');
    service.getUsageMetrics.mockResolvedValueOnce({ ...USAGE, usedRequests: 22222, includedRequests: 50000 });
    view.rerender(
      <MemoryRouter future={routerFuture}>
        <ProtectedRoute permission="billing.read">
          <BillingPage />
        </ProtectedRoute>
      </MemoryRouter>
    );

    expect(await screen.findByText(/22,222 \/ 50,000 requests/)).toBeTruthy();
    await act(async () => {
      resolveStale({ ...USAGE, usedRequests: 77777, includedRequests: 99999 });
      await Promise.resolve();
    });
    expect(screen.queryByText(/77,777/)).toBeNull();
    expect(screen.queryByText(/11,111/)).toBeNull();
    expect(screen.getByText(/22,222 \/ 50,000 requests/)).toBeTruthy();
  });

  it('blocks reversed date ranges in UsageReport and exports blank for missing/ambiguous counts', async () => {
    let capturedCsv = '';
    const createObjectURL = vi.fn((blob) => {
      capturedCsv = blob;
      return 'blob:test/day5';
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(Object.create(globalThis.URL), { createObjectURL, revokeObjectURL }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <UsageReport
        usage={{
          daily: [
            { date: '2026-12-01', requests: 10 },
            { date: '2026-12-01', requests: 20 },
            { date: '2026-12-02', requests: 50 },
          ],
        }}
        demo
        slug="acme"
      />
    );

    expect(screen.getByText(/1 duplicate date was marked Unavailable/i)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-02' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-01' } });
    expect(screen.getByText(/start date is after the end date/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Export CSV/ }).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Clear range' }));
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }));
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    const text = await capturedCsv.text();
    expect(text).toBe('Date,Requests\r\n2026-12-01,\r\n2026-12-02,50\r\n');
  });

  it('keeps usage-reporting mutations and unapproved live billing routes disabled', async () => {
    expect(LIVE_BILLING_ENABLED).toBe(false);
    expect(Object.hasOwn(service, 'reportUsage')).toBe(false);
    expect(getOperation('GET', '/billing/subscription')?.live).toBe(false);
    expect(getOperation('GET', '/billing/usage')?.live).toBe(false);
    expect(getOperation('GET', '/billing/invoices')?.live).toBe(false);
    await expect(gatedLiveBillingAdapter.reportUsage()).rejects.toMatchObject({
      code: 'SERVER_ONLY_OPERATION',
      status: 403,
    });
    const abort = Object.assign(new Error('Cancelled'), { isCancelled: true, code: 'CANCELLED' });
    await expect(optionalPanel(Promise.reject(abort))).rejects.toBe(abort);
  });
});
