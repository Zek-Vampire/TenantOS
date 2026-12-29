import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  login: vi.fn(),
  me: vi.fn(),
  logout: vi.fn(),
  isOperationLive: vi.fn(),
  restoreDemoSession: vi.fn(),
  cancelRefresh: vi.fn(),
}));

vi.mock('../src/features/auth/services/auth.service.js', () => ({
  authService: mocks,
}));

const tenantState = vi.hoisted(() => ({
  slug: 'acme',
  baseDomain: 'tenantos.local',
  status: 'ready',
}));

vi.mock('../src/contexts/TenantContext.jsx', () => ({
  useTenantContext: () => tenantState,
}));

import { AuthProvider, useAuthContext } from '../src/contexts/AuthContext.jsx';
import QuickJump from '../src/components/QuickJump.jsx';
import WorkspaceLauncherPage from '../src/features/workspaces/pages/WorkspaceLauncherPage.jsx';
import { orderMembers } from '../src/features/users/orderMembers.js';
import { demoAccountStore, tokenStore } from '../src/services/tokenStore.js';

const USER = {
  id: 'usr-acme',
  name: 'Ada Okafor',
  email: 'ada@acme.tenantos.local',
  role: 'Admin',
  permissions: ['users.read'],
};

class FakeChannel {
  static instances = [];
  constructor(name) {
    this.name = name;
    this.onmessage = null;
    this.closed = false;
    this.sent = [];
    FakeChannel.instances.push(this);
  }
  postMessage(data) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
}

let auth;
function Probe() {
  auth = useAuthContext();
  return <span data-testid="state">{auth.isAuthenticated ? 'authenticated' : 'anonymous'}</span>;
}

describe('Phase 3.5 regression fixes', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    tokenStore.clearAll();
    FakeChannel.instances = [];
    mocks.restoreDemoSession.mockReturnValue(null);
    mocks.isOperationLive.mockReturnValue(true);
    mocks.logout.mockResolvedValue({ loggedOut: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    tokenStore.clearAll();
  });

  it('does not let a delayed logout message clear a session started after it was sent', async () => {
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    demoAccountStore.set('acme', USER.email);
    mocks.restoreDemoSession.mockReturnValue(USER);
    render(
      <AuthProvider useMocks>
        <Probe />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));
    const generation = tokenStore.getGeneration('acme');
    const startedAt = tokenStore.sessionStartedAt('acme');
    expect(Number.isFinite(startedAt)).toBe(true);
    const channel = FakeChannel.instances.at(-1);

    act(() => {
      channel.onmessage({ data: {
        type: 'logout', tenantSlug: 'acme', sessionGeneration: generation + 1,
        tabId: 'old-tab', at: startedAt - 1,
      } });
    });
    expect(screen.getByTestId('state').textContent).toBe('authenticated');

    act(() => {
      channel.onmessage({ data: {
        type: 'logout', tenantSlug: 'acme', sessionGeneration: generation + 1,
        tabId: 'bad-tab', at: 'not-a-time',
      } });
    });
    expect(screen.getByTestId('state').textContent).toBe('authenticated');

    act(() => {
      channel.onmessage({ data: {
        type: 'logout', tenantSlug: 'acme', sessionGeneration: generation,
        tabId: 'current-tab-peer', at: Date.now(),
      } });
    });
    expect(screen.getByTestId('state').textContent).toBe('anonymous');
  });

  it('accepts a logout from a peer tab whose local generation counter is lower', async () => {
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    demoAccountStore.set('acme', USER.email);
    mocks.restoreDemoSession.mockReturnValue(USER);
    render(
      <AuthProvider useMocks>
        <Probe />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));
    const generation = tokenStore.getGeneration('acme');
    expect(generation).toBeGreaterThan(0);
    const channel = FakeChannel.instances.at(-1);

    act(() => {
      channel.onmessage({ data: {
        type: 'logout', tenantSlug: 'acme', sessionGeneration: generation - 1,
        tabId: 'cold-restored-tab', at: Date.now(),
      } });
    });
    expect(screen.getByTestId('state').textContent).toBe('anonymous');
  });

  it('matches accented command labels without typing the accent', () => {
    if (typeof HTMLDialogElement !== 'undefined') {
      HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
      HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
    }
    const run = vi.fn();
    render(
      <QuickJump
        commands={[{
          id: 'action:accent', label: 'Ouvrir Élodie settings', group: 'Appearance',
          keywords: 'réglage', run,
        }]}
        onSelect={(selected) => selected.run()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Find a page' }));
    const input = screen.getByRole('combobox', { name: 'Search pages and actions' });
    fireEvent.change(input, { target: { value: 'elodie' } });
    expect(screen.getByRole('option', { name: /Élodie/ })).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('drops invalid stored launcher entries and keeps only safe slugs', () => {
    localStorage.setItem('tenantos.workspaceRecent', JSON.stringify([
      '../evil.example', 'acme', 'wwww', 'admin', 'globex', 'bad/slug',
    ]));
    localStorage.setItem('tenantos.workspaceFavorites', JSON.stringify(['https://evil.example', 'acme']));
    render(<WorkspaceLauncherPage />);
    expect(screen.getByRole('heading', { name: 'Recent' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Favorites' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Acme' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Globex' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /evil/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /bad/i })).toBeNull();
  });

  it('tracks a session start time across rotation but resets it for a new session', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-26T10:00:00Z'));
      tokenStore.set('acme', 'first', 60);
      const firstStart = tokenStore.sessionStartedAt('acme');
      vi.setSystemTime(new Date('2026-12-26T10:00:05Z'));
      const generation = tokenStore.getGeneration('acme');
      expect(tokenStore.rotate('acme', generation, { accessToken: 'rotated', expiresIn: 60 })).toBe(true);
      expect(tokenStore.sessionStartedAt('acme')).toBe(firstStart);
      vi.setSystemTime(new Date('2026-12-26T10:00:10Z'));
      tokenStore.clear('acme');
      expect(tokenStore.sessionStartedAt('acme')).toBeNull();
      tokenStore.beginSession('acme');
      expect(tokenStore.sessionStartedAt('acme')).toBe(Date.now());
    } finally {
      vi.useRealTimers();
    }
  });

  it('sorts invalid last-active timestamps with missing values and keeps duplicates stable', () => {
    const rows = [
      { id: 'a', name: 'Amir', lastActiveAt: 'not-a-date' },
      { id: 'b', name: 'Amir', lastActiveAt: '2026-12-10T10:00:00Z' },
      { id: 'c', name: 'Amir', lastActiveAt: null },
    ];
    expect(orderMembers(rows, 'ascending', 'lastActiveAt').map((row) => row.id)).toEqual(['b', 'a', 'c']);
    expect(orderMembers(rows, 'descending', 'lastActiveAt').map((row) => row.id)).toEqual(['b', 'a', 'c']);
  });
});
