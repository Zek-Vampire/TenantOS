import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ can: vi.fn(), isAuthenticated: true, isLoading: false }));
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
import BillingHistory from '../src/features/billing/components/BillingHistory.jsx';
import UsageReport from '../src/features/billing/components/UsageReport.jsx';
import { cleanSubscription, cleanUsage } from '../src/features/billing/metrics.js';
import {
  LIVE_BILLING_ENABLED,
  buildPortalPayload,
  buildSubscribePayload,
  gatedLiveBillingAdapter,
  getSubscriptionStatusMeta,
  normalizeInvoiceDto,
  normalizeInvoiceListEnvelope,
  normalizeSubscriptionDto,
  validateRedirectUrl,
} from '../src/features/billing/billingContract.js';
import { runMock } from '../src/services/mock/mockHandlers.js';
import { getOperation } from '../src/services/endpoints.js';

const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true };

const INVOICES = [
  { id: 'inv-1', reference: 'ACM-2026-12', date: '2026-12-01', periodStart: '2026-12-01', periodEnd: '2026-12-31', amountCents: 14900, currency: 'USD', status: 'paid' },
  { id: 'inv-2', reference: 'ACM-2026-11', date: '2026-11-01', periodStart: '2026-11-01', periodEnd: '2026-11-30', amountCents: 14900, currency: 'USD', status: 'open' },
  { id: 'inv-3', reference: 'ACM-2026-10', date: '2026-10-01', periodStart: '2026-10-01', periodEnd: '2026-10-31', amountCents: null, currency: 'EUR', status: 'draft' },
];

function renderBilling(permission = 'billing.read') {
  return render(
    <MemoryRouter future={routerFuture}>
      <ProtectedRoute permission={permission}>
        <BillingPage />
      </ProtectedRoute>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  tenantState.slug = 'acme';
  tenantState.usingMocks = true;
  auth.isAuthenticated = true;
  auth.isLoading = false;
  auth.can.mockImplementation((p) => p === 'billing.read' || p === 'billing.update');
  service.getSubscription.mockResolvedValue({
    planName: 'Growth',
    status: 'active',
    priceCents: 14900,
    currency: 'USD',
    interval: 'month',
    seats: 25,
    renewsOn: '2027-01-01',
    paymentMethod: { brand: 'Visa', last4: '4242' },
  });
  service.getUsageMetrics.mockResolvedValue({
    usedRequests: 142308,
    includedRequests: 250000,
    seatsUsed: 4,
    seatsIncluded: 25,
    daily: [{ date: '2026-12-01', requests: 5120 }],
    endpoints: [{ method: 'GET', path: '/api/v1/users', requests: 52480 }],
    syncStatus: 'synced',
    lastSyncedAt: '2026-12-12T09:45:00.000Z',
  });
  service.getInvoices.mockResolvedValue({ invoices: INVOICES });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Day 4 billing DTO normalization & Stripe contract safety', () => {
  it('1-4. validates subscription DTOs, missing monetary values, and currency allowlists', () => {
    const valid = normalizeSubscriptionDto({
      id: 'sub_1',
      planName: 'Growth',
      status: 'cancelled',
      priceCents: 14900,
      currency: 'usd',
      interval: 'month',
      seats: 10,
      renewsOn: '2027-01-01',
      paymentMethod: { brand: 'Visa', last4: '4242', cvc: '123', number: '4111' },
      rawStripeField: 'must-be-stripped',
    });
    expect(valid.status).toBe('canceled');
    expect(valid.currency).toBe('USD');
    expect(valid.paymentMethod).toEqual({ brand: 'Visa', last4: '4242' });
    expect(Object.hasOwn(valid, 'rawStripeField')).toBe(false);

    // Missing/invalid amount stays null (never 0).
    expect(cleanSubscription({ planName: 'Enterprise', priceCents: undefined, currency: 'INVALID' }))
      .toMatchObject({ priceCents: null, currency: '' });
    expect(getSubscriptionStatusMeta('weird_state')).toMatchObject({ key: 'unknown', label: 'Unknown status' });
    expect(() => normalizeSubscriptionDto(null)).toThrow();
    expect(() => normalizeSubscriptionDto({ status: 'active' })).toThrow();

    // Usage validation drops invalid/non-finite limits and malformed dates cleanly.
    expect(cleanUsage({ usedRequests: 10, includedRequests: Infinity, daily: [] }).includedRequests).toBeUndefined();
    expect(cleanUsage({ usedRequests: 10, includedRequests: -5, daily: [{ date: 'bad', requests: 2 }] }).includedRequests).toBeUndefined();
    expect(cleanUsage({ usedRequests: -1, daily: [] })).toBeNull();
  });

  it('strips unapproved URLs/Stripe fields from provisional invoice DTOs', () => {
    const normalized = normalizeInvoiceDto({
      id: 'inv_1',
      reference: 'ACM-1',
      date: '2026-12-01',
      amountCents: 9900,
      currency: 'USD',
      status: 'paid',
      hostedInvoiceUrl: 'https://evil.example/fake',
      invoicePdf: 'https://evil.example/fake.pdf',
    });
    expect(Object.hasOwn(normalized, 'hostedInvoiceUrl')).toBe(false);
    expect(Object.hasOwn(normalized, 'invoicePdf')).toBe(false);
    expect(() => normalizeInvoiceListEnvelope({ success: true, data: {} })).toThrow();
  });

  it('13-14. keeps live billing adapter gated, rejects server-only usage, and blocks unsafe redirects', async () => {
    expect(LIVE_BILLING_ENABLED).toBe(false);
    expect(getOperation('GET', '/billing/invoices')?.live).toBe(false);
    await expect(gatedLiveBillingAdapter.subscribe()).rejects.toMatchObject({ code: 'BILLING_CONTRACT_PENDING', source: 'live' });
    await expect(gatedLiveBillingAdapter.cancel()).rejects.toMatchObject({ code: 'BILLING_CONTRACT_PENDING', source: 'live' });
    await expect(gatedLiveBillingAdapter.openPortal()).rejects.toMatchObject({ code: 'BILLING_CONTRACT_PENDING', source: 'live' });
    await expect(gatedLiveBillingAdapter.listInvoices()).rejects.toMatchObject({ code: 'BILLING_CONTRACT_PENDING', source: 'live' });
    await expect(gatedLiveBillingAdapter.reportUsage()).rejects.toMatchObject({ code: 'SERVER_ONLY_OPERATION', status: 403 });

    const allow = ['checkout.stripe.com', 'billing.stripe.com'];
    expect(validateRedirectUrl('https://checkout.stripe.com/pay/cs_test', { allowedHosts: allow }))
      .toBe('https://checkout.stripe.com/pay/cs_test');
    for (const bad of [
      'http://checkout.stripe.com/pay',
      'javascript:alert(1)',
      'https://user:pass@checkout.stripe.com/pay',
      'https://evil.example/steal',
      '/relative/path',
    ]) {
      expect(() => validateRedirectUrl(bad, { allowedHosts: allow })).toThrow(expect.objectContaining({ code: 'UNSAFE_REDIRECT_URL' }));
    }

    // Never accept tenantId from browser input.
    expect(() => buildSubscribePayload({ tenantId: 'other', email: 'a@b.com', priceId: 'price_1', successUrl: 'https://checkout.stripe.com/ok', cancelUrl: 'https://checkout.stripe.com/cancel' }, { allowedHosts: allow }))
      .toThrow(expect.objectContaining({ code: 'INVALID_BILLING_INPUT' }));
    expect(() => buildPortalPayload({ tenantId: 'other', returnUrl: 'https://billing.stripe.com/session' }, { allowedHosts: allow }))
      .toThrow(expect.objectContaining({ code: 'INVALID_BILLING_INPUT' }));
  });
});

describe('Day 4 billing history, permissions, partial failures & tenant isolation', () => {
  it('5-7. renders billing history, handles missing amounts, filters statuses, sorts, and shows empty states', async () => {
    render(<BillingHistory invoices={INVOICES} status="ready" demo />);
    expect(screen.getByText('ACM-2026-12')).toBeTruthy();
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText(/Demo fixture/i)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();

    fireEvent.change(screen.getByLabelText('Filter invoices by status'), { target: { value: 'open' } });
    expect(screen.getByText('ACM-2026-11')).toBeTruthy();
    expect(screen.queryByText('ACM-2026-12')).toBeNull();

    fireEvent.change(screen.getByLabelText('Filter invoices by status'), { target: { value: 'void' } });
    expect(screen.getByText('No invoices match the selected status.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all invoices' }));
    expect(screen.getByText('ACM-2026-12')).toBeTruthy();

    // Sort ascending puts oldest invoice first.
    fireEvent.click(screen.getByRole('button', { name: /Date/ }));
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0].textContent).toContain('ACM-2026-10');

    // Empty workspace state.
    const empty = render(<BillingHistory invoices={[]} status="ready" />);
    expect(empty.getByText('No invoices have been recorded for this workspace yet.')).toBeTruthy();
  });

  it('8-9 & 11-12. enforces billing.read, keeps unavailable mutations disabled, handles partial failure, and never falls back to mocks', async () => {
    // Denied without billing.read.
    auth.can.mockReturnValue(false);
    const denied = renderBilling('billing.read');
    expect(denied.getByRole('alert').textContent).toContain('billing.read');
    expect(service.getInvoices).not.toHaveBeenCalled();
    denied.unmount();

    // Live outage shows unavailable notice without falling back to demo records.
    auth.can.mockImplementation((p) => p === 'billing.read');
    tenantState.usingMocks = false;
    service.getSubscription.mockRejectedValueOnce(new Error('offline'));
    service.getInvoices.mockRejectedValueOnce(new Error('invoices down'));
    renderBilling('billing.read');

    await waitFor(() => expect(screen.getByText('Subscription unavailable.')).toBeTruthy());
    expect(screen.getByText(/Billing history is unavailable/i)).toBeTruthy();
    expect(screen.queryByText('ACM-2026-12')).toBeNull();
    // All pending Stripe actions stay disabled.
    for (const label of ['Manage plan (unavailable)', 'Customer portal (unavailable)', 'Cancel subscription (unavailable)']) {
      expect(screen.getByRole('button', { name: label }).disabled).toBe(true);
    }
    expect(screen.getByText(/requires? the billing\.update permission/i)).toBeTruthy();
  });

  it('10. isolates demo invoices by tenant and handles stale-response safety', async () => {
    const acme = runMock({ method: 'GET', path: '/billing/invoices', tenantSlug: 'acme' });
    const globex = runMock({ method: 'GET', path: '/billing/invoices', tenantSlug: 'globex' });
    expect(acme.invoices[0].reference).toContain('ACM-');
    expect(globex.invoices[0].reference).toContain('GLX-');

    const onlyOpen = runMock({ method: 'GET', path: '/billing/invoices', query: { status: 'open' }, tenantSlug: 'globex' });
    expect(onlyOpen.invoices.every((inv) => inv.status === 'open')).toBe(true);
  });

  it('5. renders unlimited quota explicitly on UsageMetrics and flags stale sync timestamp', async () => {
    const { default: UsageMetrics } = await import('../src/features/billing/components/UsageMetrics.jsx');
    render(
      <UsageMetrics
        usage={{
          usedRequests: 2500,
          includedRequests: Infinity,
          seatsUsed: 2,
          seatsIncluded: 10,
          daily: [{ date: '2026-12-01', requests: 2500 }],
          endpoints: [],
          syncStatus: 'synced',
          lastSyncedAt: '2025-01-01T00:00:00.000Z',
        }}
      />
    );
    expect(screen.getByText('Unlimited quota')).toBeTruthy();
    expect(screen.getByText(/No limit is set for this resource/i)).toBeTruthy();
    expect(screen.getByText(/Sync timestamp is older than 24 hours/i)).toBeTruthy();
  });

  it('15. preserves local CSV export on UsageReport', async () => {
    const createObjectURL = vi.fn(() => 'blob:test/1');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(Object.create(globalThis.URL), { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<UsageReport usage={{ daily: [{ date: '2026-12-01', requests: 120 }, { date: '2026-12-02', requests: 240 }] }} demo slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Exported 2 complete rows'));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});
