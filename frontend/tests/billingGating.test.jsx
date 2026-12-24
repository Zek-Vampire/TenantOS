import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ can: vi.fn(), isAuthenticated: true, isLoading: false }));

vi.mock('../src/contexts/AuthContext.jsx', () => ({
  useAuthContext: () => auth,
}));

vi.mock('../src/hooks/useTenant.js', () => ({
  useTenant: () => ({ slug: 'acme', baseDomain: 'tenantos.local' }),
}));

const service = vi.hoisted(() => ({
  getSubscription: vi.fn(),
  getUsageMetrics: vi.fn(),
}));

vi.mock('../src/features/billing/services/billing.service.js', () => ({
  billingService: service,
}));

import ProtectedRoute from '../src/components/ProtectedRoute.jsx';
import BillingPage from '../src/features/billing/pages/BillingPage.jsx';

const SUBSCRIPTION = {
  tier: 'growth',
  planName: 'Growth',
  status: 'active',
  priceCents: 14_900,
  currency: 'USD',
  interval: 'month',
  seats: 25,
  renewsOn: '2027-01-01',
  paymentMethod: { brand: 'Visa', last4: '4242' },
};

const USAGE = {
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  includedRequests: 250_000,
  usedRequests: 142_308,
  seatsUsed: 4,
  seatsIncluded: 25,
  daily: [{ date: '2026-12-01', requests: 5120 }],
  endpoints: [{ method: 'GET', path: '/api/v1/users', requests: 52_480 }],
  syncStatus: 'synced',
  lastSyncedAt: '2026-12-12T09:45:00.000Z',
};

function renderGated(permission) {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ProtectedRoute permission={permission}>
        <BillingPage />
      </ProtectedRoute>
    </MemoryRouter>
  );
}

describe('BillingPage permission gating', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.isAuthenticated = true;
    auth.isLoading = false;
    service.getSubscription.mockResolvedValue(SUBSCRIPTION);
    service.getUsageMetrics.mockResolvedValue(USAGE);
  });

  it('denies the page without billing.read and never loads data', () => {
    auth.can.mockReturnValue(false);

    renderGated('billing.read');

    expect(screen.getByRole('alert').textContent).toContain('You do not have access to this page');
    expect(screen.getByRole('alert').textContent).toContain('billing.read');
    expect(service.getSubscription).not.toHaveBeenCalled();
    expect(service.getUsageMetrics).not.toHaveBeenCalled();
  });

  it('renders the subscription and metered usage with billing.read', async () => {
    auth.can.mockReturnValue(true);

    renderGated('billing.read');

    await waitFor(() => expect(screen.getByText('Growth')).toBeTruthy());
    expect(service.getSubscription).toHaveBeenCalledWith('acme', expect.anything());
    expect(service.getUsageMetrics).toHaveBeenCalledWith('acme', expect.anything());
    expect(screen.getByText(/142,308 \/ 250,000 requests/)).toBeTruthy();
    expect(screen.getByText('Synced')).toBeTruthy();
    expect(screen.getByText(/Visa ending 4242/)).toBeTruthy();
    expect(screen.queryByText(/over the quota/)).toBeNull();
  });

  it('keeps the plan visible on usage failure and offers retry', async () => {
    auth.can.mockReturnValue(true);
    service.getUsageMetrics.mockRejectedValueOnce(new Error('offline'));
    renderGated('billing.read');
    expect(await screen.findByText('Growth')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Usage unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Synced')).toBeTruthy();
  });

  it.each([0, null, -1, Infinity])('avoids invalid quota for %s', async limit => {
    auth.can.mockReturnValue(true);
    service.getUsageMetrics.mockResolvedValue({usedRequests:0, includedRequests:limit, daily:[null]});
    renderGated('billing.read');
    expect(await screen.findByText(/0 requests. Quota unavailable/)).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('respects a server denial even when subscription data is available', async () => {
    auth.can.mockReturnValue(true);
    service.getUsageMetrics.mockRejectedValueOnce({ status: 403, message: 'Access denied' });
    renderGated('billing.read');
    expect(await screen.findByText('Access denied')).toBeTruthy();
    expect(screen.queryByText('Growth')).toBeNull();
  });

  it('shows overage when used requests pass the quota', async () => {
    auth.can.mockReturnValue(true);
    service.getUsageMetrics.mockResolvedValue({
      ...USAGE,
      usedRequests: 302_000,
      includedRequests: 250_000,
    });

    renderGated('billing.read');

    await waitFor(() => expect(screen.getByText(/52,000 requests over the quota/)).toBeTruthy());
    expect(screen.getByText('100% of the included quota used')).toBeTruthy();
  });
});
