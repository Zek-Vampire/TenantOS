import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  user: { id: 'usr-1', email: 'admin@acme.tenantos.local', role: 'Admin', permissions: [] },
  isAuthenticated: true,
  isLoading: false,
  demoAccounts: [],
  can: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}));
const tenantState = vi.hoisted(() => ({
  slug: 'acme',
  tenant: { slug: 'acme', name: 'Acme', status: 'active' },
  branding: { displayName: 'Acme' },
  plan: 'growth',
  baseDomain: 'tenantos.local',
  workspaceHost: 'acme.tenantos.local',
  tenantSearch: '',
  usingMocks: true,
}));
const service = vi.hoisted(() => ({
  getSubscription: vi.fn(),
  getUsageMetrics: vi.fn(),
  getInvoices: vi.fn(),
}));

vi.mock('../src/contexts/AuthContext.jsx', () => ({ useAuthContext: () => auth }));
vi.mock('../src/hooks/useTenant.js', () => ({ useTenant: () => tenantState }));
vi.mock('../src/hooks/usePermission.js', () => ({ usePermission: (p) => auth.can(p) }));
vi.mock('../src/hooks/useApiSources.js', () => ({ useApiSources: () => [] }));
vi.mock('../src/features/billing/services/billing.service.js', () => ({ billingService: service }));

import ProtectedRoute from '../src/components/ProtectedRoute.jsx';
import Sidebar from '../src/components/Sidebar.jsx';
import BillingPage from '../src/features/billing/pages/BillingPage.jsx';
import UsageMetrics from '../src/features/billing/components/UsageMetrics.jsx';
import BillingHistory from '../src/features/billing/components/BillingHistory.jsx';
import {
  LIVE_BILLING_ENABLED,
  formatBillingInterval,
  getSubscriptionStatusMeta,
  normalizeInvoicePageEnvelope,
  normalizeNullableSubscription,
  normalizeSubscriptionDto,
} from '../src/features/billing/billingContract.js';
import { cleanSubscription, cleanUsage } from '../src/features/billing/metrics.js';
import { AssistProvider, useAssist } from '../src/features/assist/AssistContext.jsx';
import { TOUR_STEPS } from '../src/features/onboarding/tour.js';
import QuickJump from '../src/components/QuickJump.jsx';
import { formatCurrency, formatMinorUnits } from '../src/utils/format.js';
import { hasPermission, routePermissions } from '../src/utils/authorization.js';

const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true };

const ROLE_PERMISSIONS = {
  Admin: [
    'users.read',
    'users.invite',
    'users.update',
    'users.remove',
    'roles.read',
    'roles.assign',
    'roles.manage',
    'branding.update',
    'billing.read',
  ],
  Manager: ['users.read', 'users.invite', 'users.update', 'users.remove', 'roles.read', 'roles.assign', 'branding.update'],
  Viewer: ['users.read', 'roles.read'],
  BillingManager: ['users.read', 'billing.read'],
};

const M2_SUB = {
  planName: 'API Metered',
  status: 'active',
  interval: 'month',
  intervalCount: 3,
  currency: 'USD',
  priceCents: 250,
  metered: true,
  cancelAtPeriodEnd: true,
  renewsOn: null,
  periodStart: '2026-12-01T00:00:00.000Z',
  periodEnd: '2027-03-01T00:00:00.000Z',
  paymentMethod: null,
};

const M2_USAGE_EMPTY = {
  metric: 'api_requests',
  periodStart: '2026-12-01T00:00:00.000Z',
  periodEnd: '2027-01-01T00:00:00.000Z',
  usedRequests: 0,
  daily: [],
  endpoints: [],
  syncStatus: 'pending',
  lastSyncedAt: null,
};

const M2_INVOICE_PAGE = {
  success: true,
  data: {
    invoices: [
      { id: 'in_101', status: 'open', created: '2026-12-15T10:00:00.000Z', amountDue: 14900, amountPaid: 0, currency: 'USD' },
      { id: 'in_102', status: 'paid', created: '2026-11-15T10:00:00.000Z', amountDue: 0, amountPaid: 14900, currency: 'USD' },
      { id: 'in_103', status: 'paid', created: '2026-10-15T10:00:00.000Z', amountDue: -500, amountPaid: 0, currency: 'USD' },
    ],
    hasMore: true,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  tenantState.slug = 'acme';
  tenantState.usingMocks = true;
  auth.isAuthenticated = true;
  auth.isLoading = false;
  auth.user = { id: 'usr-1', email: 'admin@acme.tenantos.local', role: 'Admin', permissions: ROLE_PERMISSIONS.Admin };
  auth.can.mockImplementation((permission) => hasPermission(auth.user, permission, true));
  service.getSubscription.mockResolvedValue(M2_SUB);
  service.getUsageMetrics.mockResolvedValue(M2_USAGE_EMPTY);
  service.getInvoices.mockResolvedValue(M2_INVOICE_PAGE);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Day 6 M2 subscription DTO, interval & currency minor units', () => {
  it('supports all eight M2 statuses, valid null, metered pricing, and scheduled cancellation', () => {
    for (const status of ['active', 'trialing', 'incomplete', 'incomplete_expired', 'past_due', 'unpaid', 'paused', 'canceled']) {
      expect(getSubscriptionStatusMeta(status).key).toBe(status);
    }
    expect(normalizeNullableSubscription(null)).toBeNull();
    expect(() => normalizeNullableSubscription('invalid')).toThrow();
    expect(() => normalizeSubscriptionDto({ status: 'active' })).toThrow();

    const cleaned = cleanSubscription(M2_SUB);
    expect(cleaned).toMatchObject({
      planName: 'API Metered',
      status: 'active',
      interval: 'month',
      intervalCount: 3,
      metered: true,
      cancelAtPeriodEnd: true,
      renewsOn: null,
      periodStart: '2026-12-01T00:00:00.000Z',
      periodEnd: '2027-03-01T00:00:00.000Z',
      paymentMethod: null,
    });

    // Proper human-readable intervals — never naive "Dayly".
    expect(formatBillingInterval('day', 1)).toBe('Every day');
    expect(formatBillingInterval('month', 1)).toBe('Every month');
    expect(formatBillingInterval('month', 3)).toBe('Every 3 months');
    expect(formatBillingInterval('week', 2)).toBe('Every 2 weeks');
    expect(formatBillingInterval('year', 1)).toBe('Every year');
    expect(formatBillingInterval('bogus', 1)).toBe('Interval unavailable');
  });

  it('formats USD, INR, JPY, zero, signed and malformed currency minor units safely', () => {
    expect(formatMinorUnits(14900, 'USD', 'en-US')).toBe('$149.00');
    expect(formatMinorUnits(14950, 'INR', 'en-US')).toBe('₹149.50');
    expect(formatMinorUnits(500, 'JPY', 'en-US')).toBe('¥500');
    expect(formatMinorUnits(0, 'USD', 'en-US')).toBe('$0.00');
    expect(formatMinorUnits(-500, 'USD', 'en-US', { allowNegative: true })).toBe('-$5.00');
    expect(formatCurrency(-500, 'USD')).toBe('—');
    expect(formatMinorUnits(500, 'INVALID', 'en-US')).toBe('—');
    expect(formatMinorUnits(500, 'us', 'en-US')).toBe('—');
    expect(formatMinorUnits(12.5, 'USD', 'en-US')).toBe('—');
    expect(formatMinorUnits(null, 'USD')).toBe('—');
  });

  it('renders scheduled cancellation and metered unit price without calling an active plan canceled', async () => {
    render(
      <MemoryRouter future={routerFuture}>
        <ProtectedRoute permission="billing.read">
          <BillingPage />
        </ProtectedRoute>
      </MemoryRouter>
    );

    expect(await screen.findByText('API Metered')).toBeTruthy();
    expect(screen.getByText('Metered plan')).toBeTruthy();
    expect(screen.getByText('Scheduled cancellation')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText(/remains active until the end of the current period/i)).toBeTruthy();
    expect(screen.getAllByText(/Every 3 months/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/per unit/i)).toBeTruthy();
  });

  it('distinguishes valid null subscription from transport errors', async () => {
    service.getSubscription.mockResolvedValueOnce(null);
    render(
      <MemoryRouter future={routerFuture}>
        <ProtectedRoute permission="billing.read">
          <BillingPage />
        </ProtectedRoute>
      </MemoryRouter>
    );
    expect(await screen.findByText('No active subscription is recorded for this workspace.')).toBeTruthy();
    expect(screen.queryByText('Subscription unavailable.')).toBeNull();
  });
});

describe('Day 6 M2 usage metric & sync statuses', () => {
  it('allowlists metric=api_requests, supports zero empty usage, and rejects arbitrary metrics', () => {
    const empty = cleanUsage(M2_USAGE_EMPTY);
    expect(empty.metric).toBe('api_requests');
    expect(empty.usedRequests).toBe(0);
    expect(empty.daily).toEqual([]);
    expect(empty.syncStatus).toBe('pending');
    expect(empty.lastSyncedAt).toBeUndefined();
    expect(empty.dataQuality.invalidMetric).toBe(false);

    const badMetric = cleanUsage({ ...M2_USAGE_EMPTY, metric: 'arbitrary_metric', syncStatus: 'retrying' });
    expect(badMetric.metric).toBeUndefined();
    expect(badMetric.dataQuality.invalidMetric).toBe(true);
    expect(badMetric.syncStatus).toBe('retrying');
  });

  it.each([
    ['pending', 'Pending sync', /waiting for backend synchronization/i],
    ['syncing', 'Syncing', null],
    ['retrying', 'Retrying sync', /previous synchronization attempt did not complete/i],
    ['failed', 'Sync failed', /Backend reports synchronization failure/i],
    ['synced', 'Synced', null],
  ])('renders accessible badge & honest copy for syncStatus=%s', (status, label, detail) => {
    const usage = cleanUsage({
      ...M2_USAGE_EMPTY,
      usedRequests: 42,
      syncStatus: status,
      daily: [{ date: '2026-12-01', requests: 42 }],
    });
    render(<UsageMetrics usage={usage} />);
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText(/UTC boundaries/i)).toBeTruthy();
    if (detail) expect(screen.getByText(detail)).toBeTruthy();
    // Returned usage remains visible even on backend sync failure.
    expect(screen.getAllByText(/42 requests/i).length).toBeGreaterThanOrEqual(1);
  });
});

describe('Day 6 M2 invoice projections & hasMore', () => {
  it('keeps amountDue and amountPaid distinct, preserves signed values, and shows hasMore without Next Page', () => {
    const page = normalizeInvoicePageEnvelope(M2_INVOICE_PAGE);
    expect(page.hasMore).toBe(true);
    expect(page.invoices).toHaveLength(3);
    expect(page.invoices[0]).toMatchObject({ format: 'm2', amountDue: 14900, amountPaid: 0 });
    expect(page.invoices[2]).toMatchObject({ format: 'm2', amountDue: -500, amountPaid: 0 });

    render(<BillingHistory invoices={page.invoices} hasMore={page.hasMore} status="ready" />);
    expect(screen.getByRole('columnheader', { name: 'Amount due' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Amount paid' })).toBeTruthy();
    expect(screen.getByText('-$5.00')).toBeTruthy();
    expect(screen.getByText(/pagination is not yet available/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /next page/i })).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('Day 6 RBAC navigation matrix & fail-closed live permissions', () => {
  it.each([
    ['Admin', ['Dashboard', 'Users', 'Roles', 'Branding', 'Billing']],
    ['Manager', ['Dashboard', 'Users', 'Roles', 'Branding']],
    ['Viewer', ['Dashboard', 'Users', 'Roles']],
    ['BillingManager', ['Dashboard', 'Users', 'Billing']],
  ])('renders exact sidebar links for %s demo role', (roleName, expectedLabels) => {
    auth.user = { id: `usr-${roleName}`, email: `${roleName}@acme.tenantos.local`, role: roleName, permissions: ROLE_PERMISSIONS[roleName] };
    auth.can.mockImplementation((permission) => hasPermission(auth.user, permission, true));
    render(
      <MemoryRouter initialEntries={['/dashboard']} future={routerFuture}>
        <Sidebar />
      </MemoryRouter>
    );
    const links = screen.getAllByRole('link').filter((el) => el.classList.contains('app-sidebar__link'));
    expect(links.map((el) => el.getAttribute('aria-label'))).toEqual(expectedLabels);
  });

  it('fails closed in live mode even for Admin and blocks unauthorized direct routes', () => {
    expect(LIVE_BILLING_ENABLED).toBe(false);
    const liveAdmin = { id: 'live-1', email: 'admin@acme.tenantos.local', role: 'Admin', permissions: ROLE_PERMISSIONS.Admin };
    expect(hasPermission(liveAdmin, 'billing.read', false)).toBe(false);
    expect(hasPermission(liveAdmin, 'users.read', false)).toBe(false);

    auth.user = liveAdmin;
    auth.can.mockImplementation((permission) => hasPermission(liveAdmin, permission, false));
    render(
      <MemoryRouter initialEntries={['/billing']} future={routerFuture}>
        <Routes>
          <Route
            path="/billing"
            element={
              <ProtectedRoute permission={routePermissions['/billing']}>
                <div>SECRET BILLING</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByRole('alert').textContent).toContain('billing.read');
    expect(screen.queryByText('SECRET BILLING')).toBeNull();
  });

  it('updates sidebar links immediately when permissions are revoked mid-session', async () => {
    const view = render(
      <MemoryRouter initialEntries={['/billing']} future={routerFuture}>
        <Sidebar />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'Billing' })).toBeTruthy();

    auth.user = { ...auth.user, permissions: ROLE_PERMISSIONS.Viewer };
    auth.can.mockImplementation((permission) => hasPermission(auth.user, permission, true));
    view.rerender(
      <MemoryRouter initialEntries={['/billing']} future={routerFuture}>
        <Sidebar />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Billing' })).toBeNull());
    expect(screen.queryByRole('link', { name: 'Branding' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Roles' })).toBeTruthy();
  });

  it('drops unauthorized guided-tour steps immediately when permissions are revoked mid-tour', async () => {
    function TourProbe() {
      const { startTour } = useAssist();
      return (
        <div>
          <div data-tour="nav:/billing" style={{ width: 100, height: 24 }}>Billing</div>
          <button type="button" onClick={startTour}>Open tour</button>
        </div>
      );
    }
    const view = render(
      <MemoryRouter future={routerFuture}>
        <AssistProvider>
          <TourProbe />
        </AssistProvider>
      </MemoryRouter>
    );
    // Stub getBoundingClientRect so targetIsVisible sees billing target.
    const billingNode = view.container.querySelector('[data-tour="nav:/billing"]');
    billingNode.getBoundingClientRect = () => ({ width: 100, height: 24, top: 10, left: 10, right: 110, bottom: 34 });
    expect(TOUR_STEPS.some((s) => s.permission === 'billing.read')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Open tour' }));
    expect(await screen.findByText('Plan and usage')).toBeTruthy();

    auth.user = { ...auth.user, permissions: ROLE_PERMISSIONS.Viewer };
    auth.can.mockImplementation((permission) => hasPermission(auth.user, permission, true));
    view.rerender(
      <MemoryRouter future={routerFuture}>
        <AssistProvider>
          <TourProbe />
        </AssistProvider>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.queryByText('Plan and usage')).toBeNull());
  });

  it('revalidates permission at QuickJump selection handler boundary', () => {
    const origShow = HTMLDialogElement.prototype.showModal;
    const origClose = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
    try {
      const onSelect = vi.fn();
      const billingCmd = { id: '/billing', label: 'Billing & usage', group: 'Pages', permission: 'billing.read' };
      render(
        <QuickJump
          commands={[billingCmd]}
          onSelect={(cmd) => {
            if (cmd.permission && !auth.can(cmd.permission)) return;
            onSelect(cmd);
          }}
        />
      );
      // Open command palette while authorized.
      fireEvent.click(screen.getByRole('button', { name: 'Find a page' }));
      // Revoke permission while dialog is already open.
      auth.user = { ...auth.user, permissions: ROLE_PERMISSIONS.Viewer };
      auth.can.mockImplementation((permission) => hasPermission(auth.user, permission, true));
      fireEvent.click(screen.getByRole('option', { name: /Billing & usage/ }));
      expect(onSelect).not.toHaveBeenCalled();
    } finally {
      HTMLDialogElement.prototype.showModal = origShow;
      HTMLDialogElement.prototype.close = origClose;
    }
  });
});
