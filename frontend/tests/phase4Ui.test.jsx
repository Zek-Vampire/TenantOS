import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import UsageTrend from '../src/features/dashboard/components/UsageTrend.jsx';
import UsageReport from '../src/features/billing/components/UsageReport.jsx';
import StatsCards from '../src/features/dashboard/components/StatsCards.jsx';
import WorkspaceHealth from '../src/features/dashboard/components/WorkspaceHealth.jsx';
import DashboardLayoutEditor from '../src/features/dashboard/components/DashboardLayoutEditor.jsx';
import { defaultPreferences, moveWidget } from '../src/features/dashboard/preferences.js';

const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true };

const usage = (count = 10) => ({
  usedRequests: 1200,
  includedRequests: 5000,
  seatsUsed: 4,
  seatsIncluded: 25,
  daily: Array.from({ length: count }, (_, index) => ({
    date: `2026-12-${String(index + 1).padStart(2, '0')}`,
    requests: 100 + index * 10,
  })),
  endpoints: [{ method: 'GET', path: '/users', requests: 90 }],
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Phase 4 analytics components', () => {
  it('supports keyboard inspection and selection on the usage chart', () => {
    render(<UsageTrend usage={usage(10)} />);
    const chart = screen.getByRole('group', { name: /Daily usage chart/ });
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    expect(chart.querySelector('.sr-only').textContent).toContain('100 requests');
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    expect(chart.querySelector('.sr-only').textContent).toContain('110 requests');
    fireEvent.keyDown(chart, { key: 'Enter' });
    expect(chart.querySelector('.sr-only').textContent).toContain('selected');
    fireEvent.keyDown(chart, { key: 'End' });
    expect(chart.querySelector('.sr-only').textContent).toContain('190 requests');
    fireEvent.keyDown(chart, { key: 'Escape' });
    expect(chart.querySelector('.sr-only').textContent).toBe('');
    expect(chart.querySelectorAll('circle')).toHaveLength(10);
  });

  it('filters the chart by recorded range and reports comparison availability', () => {
    render(<UsageTrend usage={usage(14)} />);
    expect(screen.getByText(/Comparison unavailable/)).toBeTruthy();
    const select = screen.getByLabelText('Usage window');
    fireEvent.change(select, { target: { value: 'week' } });
    expect(screen.getAllByText(/Last 7 recorded dates/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Compared with the previous 7 recorded days/)).toBeTruthy();
    expect(document.querySelectorAll('.chart circle')).toHaveLength(7);

    fireEvent.change(select, { target: { value: 'custom' } });
    fireEvent.change(screen.getByLabelText('Chart start date'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Chart end date'), { target: { value: '2026-12-12' } });
    expect(document.querySelectorAll('.chart circle')).toHaveLength(3);
    expect(screen.getByText(/Custom range · 3 dates/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Chart start date'), { target: { value: '2026-12-12' } });
    fireEvent.change(screen.getByLabelText('Chart end date'), { target: { value: '2026-12-01' } });
    expect(document.querySelectorAll('.chart circle')).toHaveLength(0);
    expect(screen.getByText('No readings in this window.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all dates' }));
    expect(document.querySelectorAll('.chart circle')).toHaveLength(14);
  });

  it('shows unavailable states on stat cards without zero placeholders', () => {
    render(<StatsCards stats={{}} usage={null} />);
    const values = [...document.querySelectorAll('.stat__value .sr-only')].map((node) => node.textContent);
    expect(values).toEqual(['—', '—', '— / —', '—']);
    expect(screen.getAllByText('No data returned').length).toBeGreaterThan(0);
    expect(screen.getByText('Usage unavailable')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('gates workspace health actions by permission and labels data sources', () => {
    const props = {
      tenant: { status: 'active' },
      workspaceHost: 'acme.tenantos.local',
      slug: 'acme',
      stats: { totalUsers: 6, activeUsers: 4, pendingInvites: 1 },
      usage: { ...usage(2), usedRequests: 4800, seatsUsed: 24, seatsIncluded: 25 },
      subscription: { planName: 'Growth', status: 'active', seats: 25 },
    };
    const view = render(
      <MemoryRouter future={routerFuture}>
        <WorkspaceHealth {...props} can={() => false} />
      </MemoryRouter>
    );
    expect(screen.getByText('No overall score is calculated.', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getAllByText(/Demo data/).length).toBeGreaterThan(0);
    expect(screen.getByText('Live tenant record')).toBeTruthy();

    view.rerender(
      <MemoryRouter future={routerFuture}>
        <WorkspaceHealth {...props} can={(permission) => ['users.read', 'billing.read'].includes(permission)} />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: /Review occupied seats/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Review 1 pending invitation/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Inspect billing usage details/ })).toBeTruthy();
  });

  it('moves and hides widgets with keyboard-accessible controls', () => {
    const onChange = vi.fn();
    const prefs = defaultPreferences();
    const { rerender } = render(
      <DashboardLayoutEditor preferences={prefs} onChange={onChange} onReset={() => {}} onDone={() => {}} />
    );
    expect(screen.getByText(/Always shown: Key metrics/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Move Recent activity up' }));
    expect(onChange).toHaveBeenCalledWith(moveWidget(prefs, 'activity', 'up'));
    fireEvent.click(screen.getByRole('checkbox', { name: /API usage trend/ }));
    expect(onChange).toHaveBeenLastCalledWith({
      ...prefs,
      hidden: ['usage-trend'],
    });
    expect(screen.getByRole('button', { name: 'Move API usage trend up' }).disabled).toBe(true);
    const next = moveWidget(prefs, 'activity', 'up');
    rerender(
      <DashboardLayoutEditor preferences={next} onChange={onChange} onReset={() => {}} onDone={() => {}} />
    );
    expect(screen.getByRole('checkbox', { name: /Recent activity/ }).checked).toBe(true);
  });
});

describe('Phase 4 usage report', () => {
  it('filters, sorts, reports scope and exports a local CSV', async () => {
    const blobUrls = [];
    const createObjectURL = vi.fn(() => {
      const url = `blob:tenantos/${blobUrls.length}`;
      blobUrls.push(url);
      return url;
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(Object.create(globalThis.URL), { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<UsageReport usage={usage(5)} demo slug="acme" />);
    expect(screen.getByText(/Complete view: all 5 recorded days/)).toBeTruthy();
    expect(screen.getByText('Demo data')).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(6);

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-02' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-04' } });
    expect(screen.getByText(/Filtered view: 3 of 5 recorded days/)).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(4);

    fireEvent.click(screen.getByRole('button', { name: /Date/ }));
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0].textContent).toContain('Dec 4, 2026');

    fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Exported 3 filtered rows'));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toContain('Demonstration data only');

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-25' } });
    expect(screen.getByText('No usage records match this date range.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export CSV' }).disabled).toBe(true);
  });

  it('shows an empty report when no daily records exist', () => {
    render(<UsageReport usage={{ daily: [] }} />);
    expect(screen.getByText(/No daily records were returned/)).toBeTruthy();
  });
});
