import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tenant: {
    slug: 'acme',
    usingMocks: true,
    tenantSearch: '',
    baseDomain: 'tenantos.local',
    workspaceHost: 'acme.tenantos.local',
    status: 'ready',
    error: null,
    tenant: { name: 'Acme', status: 'active' },
    branding: {
      displayName: 'Acme',
      primaryColor: '#2563eb',
      secondaryColor: '#38bdf8',
      logoUrl: '',
    },
    reloadTenant: vi.fn(),
    updateBranding: vi.fn(),
  },
  auth: {
    user: {
      id: 'usr-1',
      name: 'Ada Okafor',
      email: 'ada@acme.tenantos.local',
      role: 'Admin',
      permissions: ['users.read', 'users.update', 'users.invite', 'roles.assign', 'billing.read'],
    },
    can: vi.fn(() => true),
  },
  permission: true,
  brandingService: {
    updateBranding: vi.fn(),
    getFeatureFlags: vi.fn(),
    toggleFeatureFlag: vi.fn(),
  },
  usersService: {
    getUsers: vi.fn(),
    updateMembership: vi.fn(),
    updateUserRole: vi.fn(),
    removeUser: vi.fn(),
    inviteUser: vi.fn(),
  },
  rolesService: {
    getRoles: vi.fn(),
    createRole: vi.fn(),
    updateRole: vi.fn(),
    deleteRole: vi.fn(),
  },
  assist: {
    startTour: vi.fn(),
    restartTour: vi.fn(),
    openHelp: vi.fn(),
    openPreferences: vi.fn(),
  },
}));

vi.mock('../src/hooks/useTenant.js', () => ({ useTenant: () => mocks.tenant }));
vi.mock('../src/contexts/AuthContext.jsx', () => ({ useAuthContext: () => mocks.auth }));
vi.mock('../src/hooks/usePermission.js', () => ({ usePermission: () => mocks.permission }));
vi.mock('../src/features/branding/services/branding.service.js', () => ({
  brandingService: mocks.brandingService,
}));
vi.mock('../src/features/users/services/users.service.js', () => ({
  usersService: mocks.usersService,
}));
vi.mock('../src/features/roles/services/roles.service.js', () => ({
  rolesService: mocks.rolesService,
}));
vi.mock('../src/features/assist/AssistContext.jsx', () => ({
  useAssist: () => mocks.assist,
}));

import { NotificationProvider, useNotifications } from '../src/features/notifications/NotificationContext.jsx';
import NotificationCentre from '../src/features/notifications/NotificationCentre.jsx';
import GuidedTour from '../src/features/onboarding/GuidedTour.jsx';
import SetupChecklist from '../src/features/dashboard/components/SetupChecklist.jsx';
import BrandingSettingsPage from '../src/features/branding/pages/BrandingSettingsPage.jsx';
import HelpCentre from '../src/features/help/HelpCentre.jsx';
import {
  PreferencesProvider,
  usePreferences,
} from '../src/features/preferences/PreferencesContext.jsx';
import PreferencesCentre from '../src/features/preferences/PreferencesCentre.jsx';
import { ThemeProvider } from '../src/contexts/ThemeContext.jsx';
import UsersPage from '../src/features/users/pages/UsersPage.jsx';

const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true };

function polyfillDialog() {
  const proto = typeof HTMLDialogElement !== 'undefined' ? HTMLDialogElement.prototype : HTMLElement.prototype;
  if (proto) {
    proto.showModal = function showModal() {
      this.setAttribute('open', '');
    };
    proto.close = function close() {
      this.removeAttribute('open');
    };
  }
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  polyfillDialog();
  mocks.tenant.slug = 'acme';
  mocks.tenant.usingMocks = true;
  mocks.auth.can.mockReturnValue(true);
  mocks.permission = true;
  mocks.brandingService.getFeatureFlags.mockResolvedValue({ items: [] });
  mocks.assist.startTour.mockReset();
  mocks.assist.restartTour.mockReset();
});

afterEach(() => {
  document.querySelectorAll('[data-tour]').forEach((node) => node.remove());
  delete document.documentElement.dataset.density;
  delete document.documentElement.dataset.motion;
  vi.restoreAllMocks();
});

function publishButton() {
  return screen.getByRole('button', { name: 'publish test' });
}

function NoticePublisher() {
  const inbox = useNotifications();
  function publish(id = 'test:one', title = 'One notice', body = 'Body text') {
    inbox.publish({
      id,
      title,
      body,
      tone: 'info',
      source: 'setup',
      label: 'Derived · demo data',
      action: { to: '/billing', label: 'Open billing', permission: 'billing.read' },
    });
  }
  return (
    <>
      <button type="button" onClick={() => publish()}>
        publish test
      </button>
      <span data-testid="unread-count">{inbox.unreadCount}</span>
      <NotificationCentre />
    </>
  );
}

function renderInbox() {
  return render(
    <MemoryRouter future={routerFuture}>
      <NotificationProvider>
        <NoticePublisher />
      </NotificationProvider>
    </MemoryRouter>
  );
}

describe('Phase 5 notification centre', () => {
  it('deduplicates notices, filters unread state, marks read and dismisses', () => {
    renderInbox();
    fireEvent.click(publishButton());
    fireEvent.click(publishButton());
    expect(screen.getByTestId('unread-count').textContent).toBe('1');
    const trigger = screen.getByRole('button', { name: 'Notifications, 1 unread' });
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Notifications' });
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('1 unread');
    expect(screen.getAllByRole('heading', { name: 'One notice' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Open billing/ }).getAttribute('href')).toBe('/billing');

    fireEvent.click(screen.getByRole('button', { name: 'Mark One notice as read' }));
    expect(screen.getByTestId('unread-count').textContent).toBe('0');
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
    expect(screen.getByText(/No unread/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Unread \(0\)/ }));
    expect(screen.getByText('No unread notifications')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all notifications' }));
    expect(screen.getByText('One notice')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss One notice' }));
    expect(screen.getByText('No notifications')).toBeTruthy();
    expect(screen.queryByText('One notice')).toBeNull();
  });

  it('persists only ids, restores focus on Escape and scopes storage', () => {
    const { unmount } = renderInbox();
    const trigger = screen.getByRole('button', { name: 'Notifications' });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Close notifications' }));
    expect(document.activeElement).toBe(trigger);

    // Publish while closed, then mark read through the panel.
    fireEvent.click(publishButton());
    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark One notice as read' }));

    const key = Object.keys(localStorage).find((item) =>
      item.startsWith('tenantos.notices.v1.demo.acme.')
    );
    expect(key).toBe('tenantos.notices.v1.demo.acme.usr-1');
    const stored = localStorage.getItem(key);
    expect(JSON.parse(stored).read).toContain('test:one');
    expect(stored).not.toContain('One notice');
    expect(stored).not.toContain('Body text');
    expect(stored).not.toContain('billing');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull();
    expect(document.activeElement).toBe(trigger);

    unmount();
    mocks.tenant.slug = 'globex';
    renderInbox();
    expect(screen.getByTestId('unread-count').textContent).toBe('0');
    const globexTrigger = screen.getByRole('button', { name: 'Notifications' });
    globexTrigger.focus();
    fireEvent.click(globexTrigger);
    expect(screen.getByText('No notifications')).toBeTruthy();
    expect(localStorage.getItem('tenantos.notices.v1.demo.globex.usr-1')).toBeNull();
  });

  it('shows an honest offline notice and restores online state from browser events', async () => {
    let online = false;
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
    try {
      renderInbox();
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeTruthy()
      );
      fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));
      expect(screen.getAllByText('You are offline').length).toBeGreaterThan(0);
      expect(localStorage.length).toBe(0);

      online = true;
      await act(async () => {
        window.dispatchEvent(new Event('online'));
      });
      await waitFor(() => expect(screen.getAllByText('Connection restored').length).toBeGreaterThan(0));
      expect(screen.queryByText('You are offline')).toBeNull();
      expect(screen.getAllByText('This browser').length).toBeGreaterThan(0);
    } finally {
      delete window.navigator.onLine;
    }
  });
});

describe('Phase 5 guided tour', () => {
  const rect = {
    width: 120,
    height: 32,
    top: 100,
    left: 20,
    bottom: 132,
    right: 140,
    x: 20,
    y: 100,
    toJSON: () => {},
  };

  function target(name) {
    const node = document.createElement('div');
    node.setAttribute('data-tour', name);
    document.body.appendChild(node);
    return node;
  }

  it('navigates steps with buttons and keyboard, then finishes', async () => {
    target('first');
    target('second');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect);
    const onFinish = vi.fn();
    const onStep = vi.fn();
    const steps = [
      { id: 'one', title: 'First step', body: 'Body one', target: '[data-tour="first"]' },
      { id: 'two', title: 'Second step', body: 'Body two', target: '[data-tour="second"]' },
    ];
    render(<GuidedTour steps={steps} onStep={onStep} onFinish={onFinish} />);
    await waitFor(() => expect(screen.getByText('Step 1 of 2')).toBeTruthy());
    expect(screen.getByRole('heading', { name: 'First step' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe('First step'));
    expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(true);
    expect(onStep).toHaveBeenCalledWith(0);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByRole('heading', { name: 'First step' })).toBeTruthy();

    fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: 'Second step' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(onFinish).toHaveBeenCalledWith('completed');
  });

  it('skips missing targets safely and explains empty tours', async () => {
    target('second');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect);
    const onFinish = vi.fn();
    const steps = [
      { id: 'gone', title: 'Missing step', body: 'Missing', target: '[data-tour="missing"]' },
      { id: 'two', title: 'Visible step', body: 'Visible', target: '[data-tour="second"]' },
    ];
    render(<GuidedTour steps={steps} onFinish={onFinish} />);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Visible step' })).toBeTruthy());
    expect(screen.queryByText('Missing step')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onFinish).toHaveBeenCalledWith('dismissed');

    render(<GuidedTour steps={[]} onFinish={onFinish} />);
    expect(screen.getByRole('heading', { name: 'Guided tour unavailable' })).toBeTruthy();
  });
});

describe('Phase 5 onboarding progress', () => {
  it('migrates legacy checklist progress into scoped storage and starts the tour', () => {
    localStorage.setItem(
      'tenantos.onboarding.acme',
      JSON.stringify({ done: { invite: true }, dismissed: false })
    );
    const tasks = [
      { id: 'invite', label: 'Invite a teammate', description: 'Add people.', to: '/users' },
    ];
    const { unmount } = render(
      <MemoryRouter future={routerFuture}>
        <SetupChecklist slug="acme" tasks={tasks} mode="demo" userKey="usr-1" />
      </MemoryRouter>
    );
    expect(screen.getByText('1 of 1 done')).toBeTruthy();
    expect(localStorage.getItem('tenantos.onboarding.v1.demo.acme.usr-1')).toContain('"invite":true');
    expect(localStorage.getItem('tenantos.onboarding.acme')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start guided tour' }));
    expect(mocks.assist.startTour).toHaveBeenCalledTimes(1);
    unmount();

    const isolated = render(
      <MemoryRouter future={routerFuture}>
        <SetupChecklist slug="acme" tasks={tasks} mode="live" userKey="usr-1" />
      </MemoryRouter>
    );
    expect(screen.getByText('0 of 1 done')).toBeTruthy();
    isolated.unmount();
  });
});

describe('Phase 5 brand studio', () => {
  it('switches preview context, size and theme without saving or mutating the tenant', async () => {
    render(<BrandingSettingsPage />);
    await screen.findByLabelText('Workspace name');
    expect(screen.getByLabelText('Brand preview')).toBeTruthy();
    expect(screen.getByText('Contrast feedback')).toBeTruthy();
    expect(screen.getByText('Button text on primary')).toBeTruthy();
    expect(screen.getAllByText(/Meets 4\.5:1|Below 4\.5:1/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Sign-in' }));
    const signin = screen.getByLabelText('Sign-in preview');
    expect(signin.getAttribute('data-preview-theme')).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: 'Mobile' }));
    expect(screen.getByRole('button', { name: 'Mobile' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(screen.getByLabelText('Sign-in preview').getAttribute('data-preview-theme')).toBe('dark');
    expect(screen.getByText('Sign in to Acme')).toBeTruthy();
    expect(mocks.brandingService.updateBranding).not.toHaveBeenCalled();
    expect(mocks.tenant.updateBranding).not.toHaveBeenCalled();
  });

  it('validates colour reset, unsaved changes, discard confirmation and navigation warning', async () => {
    render(<BrandingSettingsPage />);
    const name = await screen.findByLabelText('Workspace name');
    const primary = screen.getByLabelText('Primary color hex');
    fireEvent.change(primary, { target: { value: '#112233' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset primary color to default' }));
    expect(primary.value).toBe('#2563eb');

    fireEvent.change(name, { target: { value: 'Draft name' } });
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Discard unsaved changes' }));
    expect(screen.getByRole('heading', { name: 'Discard unsaved branding changes?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(name.value).toBe('Acme'));
    expect(mocks.brandingService.updateBranding).not.toHaveBeenCalled();
  });

  it('falls back to the workspace initial when a logo image fails to load', async () => {
    render(<BrandingSettingsPage />);
    const logo = await screen.findByLabelText('Logo URL');
    fireEvent.change(logo, { target: { value: 'https://example.test/logo.png' } });
    const image = document.querySelector('.brand-preview img');
    expect(image).toBeTruthy();
    fireEvent.error(image);
    await waitFor(() => expect(document.querySelector('.brand-preview img')).toBeNull());
    expect(
      screen.getByText(/The logo image could not be loaded/)
    ).toBeTruthy();
  });
});

describe('Phase 5 help centre', () => {
  it('searches permitted local topics, lists shortcuts and restarts the tour', () => {
    mocks.auth.can.mockImplementation((permission) => permission !== 'billing.read');
    const onClose = vi.fn();
    render(
      <MemoryRouter future={routerFuture} initialEntries={['/billing']}>
        <HelpCentre onClose={onClose} />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { name: 'Help centre' })).toBeTruthy();
    const search = screen.getByLabelText('Search help topics');
    fireEvent.change(search, { target: { value: 'export' } });
    expect(screen.queryByText('Usage report and CSV export')).toBeNull();
    expect(screen.getByText(/No help topics match/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getAllByText('Keyboard shortcuts').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Search help topics'), { target: { value: 'demo' } });
    expect(screen.getByText('Demo and live mode')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Restart guided tour/ }));
    expect(mocks.assist.restartTour).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/No fake support/i)).toBeNull();
  });

  it('shows contextual help for the current page when permitted', () => {
    render(
      <MemoryRouter future={routerFuture} initialEntries={['/billing']}>
        <HelpCentre onClose={() => {}} />
      </MemoryRouter>
    );
    expect(screen.getByText('On this page')).toBeTruthy();
    expect(screen.getByText('Usage report and CSV export')).toBeTruthy();
  });
});

describe('Phase 5 preferences', () => {
  function PreferencesProbe() {
    const prefs = usePreferences();
    return (
      <>
        <button type="button" onClick={() => prefs.setSetting('density', 'compact')}>
          set compact
        </button>
        <button type="button" onClick={() => prefs.setSetting('motion', 'reduce')}>
          set reduce
        </button>
        <span data-testid="density">{prefs.settings.density}</span>
      </>
    );
  }

  it('applies scoped preferences to the document and cleans up on unmount', () => {
    const { unmount } = render(
      <PreferencesProvider>
        <PreferencesProbe />
      </PreferencesProvider>
    );
    expect(document.documentElement.dataset.density).toBe('comfortable');
    expect(document.documentElement.dataset.motion).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'set compact' }));
    fireEvent.click(screen.getByRole('button', { name: 'set reduce' }));
    expect(document.documentElement.dataset.density).toBe('compact');
    expect(document.documentElement.dataset.motion).toBe('reduce');
    expect(screen.getByTestId('density').textContent).toBe('compact');
    const key = 'tenantos.preferences.v1.demo.acme.usr-1';
    expect(JSON.parse(localStorage.getItem(key))).toEqual({
      version: 1,
      density: 'compact',
      motion: 'reduce',
    });

    unmount();
    expect(document.documentElement.dataset.density).toBeUndefined();
    expect(document.documentElement.dataset.motion).toBeUndefined();
  });

  it('offers real preference controls with individual resets', () => {
    localStorage.setItem(
      'tenantos.dashboard.v1.demo.acme.usr-1',
      JSON.stringify({ version: 1, columns: { main: [], side: [] }, hidden: [] })
    );
    const onClose = vi.fn();
    render(
      <ThemeProvider>
        <PreferencesProvider>
          <PreferencesCentre onClose={onClose} />
        </PreferencesProvider>
      </ThemeProvider>
    );
    expect(screen.getByRole('heading', { name: 'Preferences' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    expect(screen.getByRole('radio', { name: 'Compact' }).checked).toBe(true);
    expect(document.documentElement.dataset.density).toBe('compact');

    const motion = screen.getByRole('switch', { name: 'Reduce motion' });
    fireEvent.click(motion);
    expect(motion.checked).toBe(true);
    expect(document.documentElement.dataset.motion).toBe('reduce');

    fireEvent.click(screen.getByRole('button', { name: 'Reset dashboard layout' }));
    expect(localStorage.getItem('tenantos.dashboard.v1.demo.acme.usr-1')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/Dashboard layout reset/);

    fireEvent.click(screen.getByRole('button', { name: /Restart guided tour/ }));
    expect(mocks.assist.restartTour).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 5 bulk failure regression', () => {
  it('reports partial bulk results honestly and reloads the list', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mocks.tenant.slug = 'acme';
    mocks.tenant.usingMocks = true;
    mocks.permission = true;
    mocks.auth.user = {
      id: 'usr-admin',
      email: 'admin@acme.tenantos.local',
      role: 'Admin',
      permissions: ['users.read', 'users.update', 'users.remove', 'users.invite', 'roles.assign'],
    };
    const users = [
      { id: 'usr-admin', name: 'Ada Admin', email: 'admin@acme.tenantos.local', role: 'Admin', roleId: 'role-admin', status: 'active', lastActiveAt: '2026-12-10T10:00:00Z' },
      { id: 'usr-2', name: 'Ben Silva', email: 'ben@acme.tenantos.local', role: 'Viewer', roleId: 'role-viewer', status: 'active', lastActiveAt: '2026-12-09T10:00:00Z' },
      { id: 'usr-3', name: 'Cara Diaz', email: 'cara@acme.tenantos.local', role: 'Viewer', roleId: 'role-viewer', status: 'active', lastActiveAt: '2026-12-08T10:00:00Z' },
    ];
    mocks.usersService.getUsers.mockResolvedValue({ items: users, total: users.length });
    mocks.rolesService.getRoles.mockResolvedValue({ items: [{ id: 'role-admin', name: 'Admin', isSystem: true, permissions: [] }] });
    mocks.usersService.updateMembership
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new Error('Network down'));

    render(
      <MemoryRouter future={routerFuture}>
        <UsersPage filter="" onFilter={() => {}} />
      </MemoryRouter>
    );

    expect(await screen.findByText('ben@acme.tenantos.local')).toBeTruthy();
    expect(screen.getByText('cara@acme.tenantos.local')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select ben@acme.tenantos.local' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select cara@acme.tenantos.local' }));
    expect(screen.getByText('2 selected')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Suspend selected' }));
    await waitFor(() =>
      expect(screen.getByText(/Suspend results: 1 succeeded, 1 failed, 0 unconfirmed/)).toBeTruthy()
    );
    expect(screen.getByText(/Review the members and retry if needed/)).toBeTruthy();
    expect(screen.getByText('Network down')).toBeTruthy();
    expect(mocks.usersService.updateMembership).toHaveBeenCalledTimes(2);
    expect(mocks.usersService.updateMembership).toHaveBeenNthCalledWith(1, 'usr-2', 'suspended', 'acme');
    expect(mocks.usersService.updateMembership).toHaveBeenNthCalledWith(2, 'usr-3', 'suspended', 'acme');
    await waitFor(() => expect(mocks.usersService.getUsers.mock.calls.length).toBeGreaterThanOrEqual(1));
  });
});
