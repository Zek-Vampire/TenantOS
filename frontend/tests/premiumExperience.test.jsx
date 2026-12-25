import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SetupChecklist from '../src/features/dashboard/components/SetupChecklist.jsx';
import QuickJump from '../src/components/QuickJump.jsx';
import StatsCards from '../src/features/dashboard/components/StatsCards.jsx';

const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true };

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('premium dashboard experience', () => {
  it('tracks checklist progress in the browser and hides it when dismissed', () => {
    const task = {
      id: 'invite', label: 'Invite a teammate', description: 'Add people.', to: '/users',
    };
    const view = render(
      <MemoryRouter future={routerFuture}>
        <SetupChecklist slug="acme" tasks={[task]} />
      </MemoryRouter>
    );
    expect(screen.getByText('0 of 1 done')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mark Invite a teammate done' }));
    expect(screen.getByText('1 of 1 done')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Invite a teammate' }).getAttribute('href')).toBe('/users');

    fireEvent.click(screen.getByRole('button', { name: 'Hide checklist' }));
    expect(screen.queryByText('Workspace launch checklist')).toBeNull();

    view.unmount();
    render(
      <MemoryRouter future={routerFuture}>
        <SetupChecklist slug="acme" tasks={[task]} />
      </MemoryRouter>
    );
    expect(screen.queryByText('Workspace launch checklist')).toBeNull();
  });

  it('shows final accessible metric values without count-up in reduced motion', () => {
    render(
      <StatsCards
        stats={{
          activeUsers: 1234, pendingInvites: 1, totalUsers: 1235,
          totalRoles: 4, customRoles: 1, enabledFlags: 2, totalFlags: 4,
        }}
        usage={{ usedRequests: 500, includedRequests: 1000 }}
      />
    );
    const values = [...document.querySelectorAll('.stat__value .sr-only')].map((node) => node.textContent);
    expect(values).toEqual(['1,234', '4', '2 / 4', '500']);
  });

  it('filters command palette actions and selects the active result', () => {
    if (typeof HTMLDialogElement !== 'undefined') {
      HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
      HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
    }
    const run = vi.fn();
    const command = {
      id: 'action:theme', label: 'Switch to dark theme', group: 'Appearance',
      keywords: 'appearance colour display', icon: 'moon', run,
    };
    render(
      <QuickJump
        commands={[
          { id: '/users', label: 'Users', group: 'Pages', keywords: 'team', icon: 'users' },
          command,
        ]}
        onSelect={(selected) => selected.run?.()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Find a page' }));
    const input = screen.getByRole('combobox', { name: 'Search pages and actions' });
    fireEvent.change(input, { target: { value: 'dark' } });
    expect(screen.queryByRole('option', { name: /Users/ })).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(run).toHaveBeenCalledTimes(1);
    expect(document.querySelector('dialog').hasAttribute('open')).toBe(false);
  });
});
