import { StrictMode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  login: vi.fn(),
  me: vi.fn(),
  logout: vi.fn(),
  isOperationLive: vi.fn(),
  restoreDemoSession: vi.fn(),
}));

vi.mock('../src/features/auth/services/auth.service.js', () => ({
  authService: {
    refresh: mocks.refresh,
    login: mocks.login,
    me: mocks.me,
    logout: mocks.logout,
    isOperationLive: mocks.isOperationLive,
    restoreDemoSession: mocks.restoreDemoSession,
  },
}));

const tenantState = vi.hoisted(() => ({
  slug: 'acme',
  baseDomain: 'tenantos.local',
  status: 'ready',
}));

vi.mock('../src/contexts/TenantContext.jsx', () => ({
  useTenantContext: () => tenantState,
}));

import { AuthProvider, hasPermission, useAuthContext } from '../src/contexts/AuthContext.jsx';
import { apiSources, createApiClient } from '../src/services/apiClient.js';
import {
  suppressRestore,
  clearSession,
  demoAccountStore,
  tokenStore,
} from '../src/services/tokenStore.js';

const ADA = {
  id: 'usr-ada',
  name: 'Ada Okafor',
  email: 'ada@acme.tenantos.local',
  role: 'Admin',
  permissions: ['users.read', 'billing.read'],
};

const MINIMAL_USER = {
  id: 'usr-min',
  email: 'min@acme.tenantos.local',
  role: 'Admin',
};

const GLOBEX_USER = {
  id: 'usr-globex',
  name: 'Grace Hopper',
  email: 'grace@globex.tenantos.local',
  role: 'Viewer',
  permissions: ['users.read'],
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let auth;

function Probe() {
  auth = useAuthContext();
  return (
    <div>
      <span data-testid="state">
        {auth.isLoading ? 'loading' : auth.isAuthenticated ? 'authenticated' : 'anonymous'}
      </span>
      <span data-testid="slug">{auth.user?.email || 'none'}</span>
      <span data-testid="role">{auth.user?.role || 'none'}</span>
      <span data-testid="billing">{String(auth.can('billing.read'))}</span>
    </div>
  );
}

function renderAuth({ demo = false, strict = false } = {}) {
  const tree = (
    <AuthProvider useMocks={demo}>
      <Probe />
    </AuthProvider>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

let failureHandler;
vi.mock('../src/services/apiClient.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    setAuthFailureHandler(handler) {
      const unregister = actual.setAuthFailureHandler(handler);
      failureHandler = handler;
      return () => {
        unregister();
        if (failureHandler === handler) failureHandler = null;
      };
    },
  };
});

function unauthorized(detail) {
  act(() => { failureHandler?.(detail); });
}

describe('AuthContext Phase 3A session lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    tokenStore.clearAll();
    apiSources.clear();
    vi.clearAllMocks();
    suppressRestore('acme', false);
    suppressRestore('globex', false);
    mocks.refresh.mockRejectedValue({ status: 401 });
    tenantState.slug = 'acme';
    tenantState.status = 'ready';
    mocks.isOperationLive.mockReturnValue(false);
    mocks.restoreDemoSession.mockReturnValue(null);
    mocks.logout.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    tokenStore.clearAll();
    apiSources.clear();
  });

  function enableRestore() {
    mocks.isOperationLive.mockReturnValue(true);
    mocks.refresh.mockImplementationOnce(async slug => {
      tokenStore.rotate(slug, tokenStore.getGeneration(slug), {accessToken:'fresh', expiresIn:60});
    });
  }

  it('restores once in StrictMode and waits for profile verification', async () => {
    enableRestore();
    const profile = deferred();
    mocks.me.mockReturnValueOnce(profile.promise);
    renderAuth({strict:true});
    await waitFor(() => expect(mocks.me).toHaveBeenCalledTimes(1));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(auth.isLoading).toBe(true);
    expect(auth.user).toBeFalsy();
    await act(async () => profile.resolve({user:MINIMAL_USER}));
    expect(auth.isAuthenticated).toBe(true);
  });

  it.each(['loading','suspended','invalid'])('skips cookie restoration while tenant is %s', async status => {
    tenantState.status = status;
    mocks.isOperationLive.mockReturnValue(true);
    renderAuth();
    await act(async () => {});
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('drops a replacement when the profile service fails', async () => {
    enableRestore();
    mocks.me.mockRejectedValueOnce({status:503});
    renderAuth();
    await waitFor(() => expect(auth.isLoading).toBe(false));
    expect(auth.isAuthenticated).toBe(false);
    expect(tokenStore.get('acme')).toBeFalsy();
  });

  it('ignores old workspace restoration after a switch', async () => {
    const old = deferred();
    mocks.isOperationLive.mockReturnValue(true);
    mocks.refresh.mockReturnValueOnce(old.promise);
    const view = renderAuth();
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    tenantState.slug = 'globex';
    view.rerender(<AuthProvider useMocks={false}><Probe /></AuthProvider>);
    await act(async () => old.resolve());
    expect(mocks.me).not.toHaveBeenCalled();
    expect(auth.isAuthenticated).toBe(false);
  });

  it.each(['success','failure','new login'])('removes access immediately during logout with %s', async scenario => {
    enableRestore();
    mocks.me.mockResolvedValueOnce({user:MINIMAL_USER});
    const view = renderAuth();
    await waitFor(() => expect(auth.isAuthenticated).toBe(true));
    const server = deferred();
    mocks.logout.mockReturnValueOnce(server.promise);
    act(() => { auth.logout(); auth.logout(); });
    expect(mocks.logout).toHaveBeenCalledTimes(1);
    expect(auth.isAuthenticated).toBe(false);
    expect(tokenStore.get('acme')).toBeFalsy();
    if (scenario === 'new login') {
      mocks.login.mockResolvedValueOnce({user:MINIMAL_USER,accessToken:'new',expiresIn:60});
      await act(async () => { await auth.login({email:MINIMAL_USER.email}); });
    }
    await act(async () => {
      if (scenario === 'failure') server.reject({status:503});
      else server.resolve({loggedOut:true});
    });
    if (scenario === 'new login') {
      expect(tokenStore.get('acme')).toBe('new');
      expect(auth.isAuthenticated).toBe(true);
      return;
    }
    expect(auth.authNotice).toContain(scenario === 'failure' ? 'locally' : 'on the server');
    view.unmount();
    renderAuth();
    await act(async () => {});
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it('starts anonymous in live mode without an eligible session', async () => {
    renderAuth();

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));
    expect(mocks.me).not.toHaveBeenCalled();
    expect(mocks.restoreDemoSession).not.toHaveBeenCalled();
  });

  it('signs out once on concurrent client 401s with the real handler under StrictMode', async () => {
    tokenStore.set('acme', 'current');
    mocks.isOperationLive.mockReturnValue(true);
    mocks.me.mockResolvedValue({ user: MINIMAL_USER });
    renderAuth({ strict: true });
    await waitFor(() => expect(auth.isAuthenticated).toBe(true));
    expect(mocks.me).toHaveBeenCalledTimes(1);
    const generation = tokenStore.getGeneration('acme');
    const client = createApiClient({
      useMocks: false,
      liveAuth: true, baseUrlTemplate: 'https://{tenant}.tenantos.local/api/v1',
      fetchImpl: async () => new Response('{}', { status: 401 }),
    });
    await act(async () => {
      const requests = [1, 2].map(() => client.get('/auth/me', { tenantSlug: 'acme' }));
      for (const result of await Promise.allSettled(requests)) {
        expect(result.reason.status).toBe(401);
      }
    });
    expect(auth.isAuthenticated).toBe(false);
    expect(tokenStore.get('acme')).toBeNull();
    expect(tokenStore.getGeneration('acme')).toBe(generation + 1);
  });

  it.each([200, 401])('ignores an old %i response after reusing the same token', async (status) => {
    const pending = deferred();
    tokenStore.set('acme', 'same');
    const client = createApiClient({
      useMocks: false,
      liveAuth: true, baseUrlTemplate: 'https://{tenant}.tenantos.local/api/v1',
      fetchImpl: () => pending.promise,
    });
    const request = client.get('/auth/me', { tenantSlug: 'acme' });
    const generation = tokenStore.set('acme', 'same');
    pending.resolve(new Response('{}', { status }));
    await expect(request).rejects.toMatchObject(status === 200 ? { code: 'CANCELLED' } : { status });
    expect(tokenStore.getGeneration('acme')).toBe(generation);
    expect(tokenStore.get('acme')).toBe('same');
  });

  it.each(['timeout', 'visibilitychange', 'focus', 'pageshow'])('expires the current generation on %s', async event => {
    vi.useFakeTimers();
    try {
      renderAuth();
      mocks.login.mockResolvedValueOnce({user:MINIMAL_USER, accessToken:'first', expiresIn:2});
      await act(async () => { await auth.login({email:MINIMAL_USER.email}); });
      mocks.login.mockResolvedValueOnce({user:MINIMAL_USER, accessToken:'next', expiresIn:7});
      await act(async () => { await auth.login({email:MINIMAL_USER.email}); });
      act(() => vi.advanceTimersByTime(2000));
      expect(tokenStore.get('acme')).toBe('next');
      expect(auth.isAuthenticated).toBe(true);
      if (event === 'timeout') {
        act(() => vi.advanceTimersByTime(5000));
      } else {
        vi.setSystemTime(Date.now() + 6000);
        expect(tokenStore.get('acme')).toBeNull();
        act(() => { (event === 'visibilitychange' ? document : window).dispatchEvent(new Event(event)); });
      }
      expect(auth.expired).toBe(true);
      expect(auth.user).toBeNull();
      expect(tokenStore.deadline('acme')).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('cancels expiry on local logout without a server request', async () => {
    vi.useFakeTimers();
    try {
      renderAuth();
      mocks.login.mockResolvedValueOnce({user:MINIMAL_USER, accessToken:'short', expiresIn:3});
      await act(async () => { await auth.login({email:MINIMAL_USER.email}); });
      await act(async () => { await auth.logout(); });
      act(() => vi.advanceTimersByTime(4000));
      expect(auth.expired).toBe(false);
      expect(tokenStore.deadline('acme')).toBeNull();
      expect(mocks.logout).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('keeps the newest login when a previous attempt resolves last', async () => {
    const older = deferred();
    mocks.login.mockReturnValueOnce(older.promise).mockResolvedValueOnce({ user: MINIMAL_USER });
    renderAuth({ demo: true });
    await act(async () => {
      const first = auth.login({ email: ADA.email });
      await auth.login({ email: MINIMAL_USER.email });
      older.resolve({ user: ADA });
      expect(await first).toBeNull();
    });
    expect(auth.user).toEqual(MINIMAL_USER);
    expect(demoAccountStore.get('acme')).toBe(MINIMAL_USER.email);
  });

  it('discards a late restore after logout even when server logout fails', async () => {
    const pending = deferred();
    mocks.isOperationLive.mockReturnValue(true);
    mocks.me.mockReturnValueOnce(pending.promise);
    mocks.logout.mockRejectedValueOnce(new Error('offline'));
    tokenStore.set('acme', 'current');
    renderAuth();
    expect(auth.isLoading).toBe(true);
    await act(async () => {
      await auth.logout();
      pending.resolve({ user: ADA });
    });
    expect(auth.isAuthenticated).toBe(false);
    expect(tokenStore.get('acme')).toBeNull();
  });

  it('rejects malformed identities without creating a demo session', async () => {
    mocks.login.mockResolvedValueOnce({ user: { role: 'Admin' } });
    renderAuth({ demo: true });
    await act(async () => {
      await expect(auth.login({ email: ADA.email })).rejects.toMatchObject({
        code: 'INVALID_AUTH_RESPONSE',
      });
    });
    expect(demoAccountStore.get('acme')).toBeNull();
  });

  it('blocks login until the workspace is verified', async () => {
    tenantState.status = 'loading';
    renderAuth({ demo: true });
    await act(async () => {
      await expect(auth.login({ email: ADA.email })).rejects.toMatchObject({
        code: 'TENANT_NOT_RESOLVED',
      });
    });
    expect(mocks.login).not.toHaveBeenCalled();
  });

  it('returns anonymous on live reload, clears old credentials and never trusts cached profiles', async () => {
    tokenStore.set('acme', 'jwt-acme');
    demoAccountStore.set('acme', ADA.email);
    localStorage.setItem('tenantos.token.acme', 'legacy-access');
    localStorage.setItem('tenantos.refresh.acme', 'legacy-refresh');
    localStorage.setItem('tenantos.user.acme', JSON.stringify(ADA));
    localStorage.setItem('tenantos.theme', 'dark');
    mocks.isOperationLive.mockReturnValue(false);

    renderAuth();

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));
    expect(mocks.me).not.toHaveBeenCalled();
    expect(tokenStore.get('acme')).toBeNull();
    expect(demoAccountStore.get('acme')).toBeNull();
    expect(localStorage.getItem('tenantos.token.acme')).toBeNull();
    expect(localStorage.getItem('tenantos.refresh.acme')).toBeNull();
    expect(localStorage.getItem('tenantos.user.acme')).toBeNull();
    expect(localStorage.getItem('tenantos.theme')).toBe('dark');
  });

  it('restores an eligible live session through GET /auth/me with a minimal public user', async () => {
    tokenStore.set('acme', 'jwt-live-approved');
    mocks.isOperationLive.mockImplementation((operation) => operation === 'me');
    mocks.me.mockResolvedValue({ user: MINIMAL_USER });

    renderAuth();

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));
    expect(mocks.me).toHaveBeenCalledWith('acme', { signal: expect.any(AbortSignal) });
    expect(screen.getByTestId('role').textContent).toBe('Admin');
    // No permissions in the public user: never grant admin implicitly.
    expect(screen.getByTestId('billing').textContent).toBe('false');
    expect(hasPermission(MINIMAL_USER, 'billing.read')).toBe(false);
    expect(hasPermission(MINIMAL_USER, undefined)).toBe(true);
  });

  it('drops an expired live token when /auth/me answers 401', async () => {
    tokenStore.set('acme', 'expired-token');
    mocks.isOperationLive.mockImplementation((operation) => operation === 'me');
    mocks.me.mockRejectedValue(
      Object.assign(new Error('expired'), { status: 401, code: 'UNAUTHORIZED' })
    );

    renderAuth();

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));
    expect(tokenStore.get('acme')).toBeNull();
  });

  it('does not clear the token on an ordinary 403 during restore', async () => {
    tokenStore.set('acme', 'forbidden-token');
    mocks.isOperationLive.mockImplementation((operation) => operation === 'me');
    mocks.me.mockRejectedValue(
      Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' })
    );

    renderAuth();

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));
    expect(tokenStore.get('acme')).toBe('forbidden-token');
  });

  it('restores demo sessions from the demo account reference without calling /auth/me', async () => {
    demoAccountStore.set('acme', ADA.email);
    mocks.restoreDemoSession.mockReturnValue(ADA);

    renderAuth({ demo: true });

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));
    expect(mocks.restoreDemoSession).toHaveBeenCalledWith('acme', ADA.email);
    expect(mocks.me).not.toHaveBeenCalled();
    expect(screen.getByTestId('billing').textContent).toBe('true');
    expect(tokenStore.get('acme')).toBeNull();
  });

  it('waits for tenant verification before restoring a demo session', async () => {
    demoAccountStore.set('acme', ADA.email);
    mocks.restoreDemoSession.mockReturnValue(ADA);
    tenantState.status = 'loading';

    const { rerender } = renderAuth({ demo: true });

    expect(screen.getByTestId('state').textContent).toBe('loading');
    expect(mocks.restoreDemoSession).not.toHaveBeenCalled();

    tenantState.status = 'ready';
    rerender(
      <AuthProvider useMocks>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));
    expect(mocks.restoreDemoSession).toHaveBeenCalledTimes(1);
  });

  it('clears a missing demo account and stays anonymous', async () => {
    demoAccountStore.set('acme', 'ghost@acme.tenantos.local');
    mocks.restoreDemoSession.mockReturnValue(null);

    renderAuth({ demo: true });

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));
    expect(mocks.restoreDemoSession).toHaveBeenCalledWith('acme', 'ghost@acme.tenantos.local');
    expect(demoAccountStore.get('acme')).toBeNull();
  });

  it('does not use an Acme demo reference to restore Globex', async () => {
    demoAccountStore.set('acme', ADA.email);
    tenantState.slug = 'globex';
    mocks.restoreDemoSession.mockReturnValue(null);

    renderAuth({ demo: true });

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));
    expect(mocks.restoreDemoSession).not.toHaveBeenCalled();
    expect(demoAccountStore.get('acme')).toBe(ADA.email);
  });

  it('restores demo sessions per tenant across Acme to Globex to Acme transitions', async () => {
    demoAccountStore.set('acme', ADA.email);
    demoAccountStore.set('globex', GLOBEX_USER.email);
    mocks.restoreDemoSession.mockImplementation((slug, email) => {
      if (slug === 'acme' && email === ADA.email) return ADA;
      if (slug === 'globex' && email === GLOBEX_USER.email) return GLOBEX_USER;
      return null;
    });

    const { rerender } = renderAuth({ demo: true });
    await waitFor(() => expect(screen.getByTestId('role').textContent).toBe('Admin'));

    tenantState.slug = 'globex';
    rerender(
      <AuthProvider useMocks>
        <Probe />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByTestId('role').textContent).toBe('Viewer'));

    tenantState.slug = 'acme';
    rerender(
      <AuthProvider useMocks>
        <Probe />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByTestId('role').textContent).toBe('Admin'));
  });

  it('persists only the demo email on demo login, never tokens or profiles', async () => {
    mocks.login.mockResolvedValue({ user: ADA });
    renderAuth({ demo: true });
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));

    let result;
    await act(async () => {
      result = await auth.login({ email: ADA.email, password: 'secret' });
    });

    expect(result).toEqual(ADA);
    expect(mocks.login).toHaveBeenCalledWith(
      expect.objectContaining({
        email: ADA.email,
        password: 'secret',
        tenantSlug: 'acme',
        signal: expect.any(AbortSignal),
      })
    );
    expect(demoAccountStore.get('acme')).toBe(ADA.email);
    expect(tokenStore.get('acme')).toBeNull();
    expect(localStorage.getItem('tenantos.token.acme')).toBeNull();
    expect(localStorage.getItem('tenantos.user.acme')).toBeNull();
    expect(localStorage.getItem('tenantos.refresh.acme')).toBeNull();
    expect(screen.getByTestId('state').textContent).toBe('authenticated');
  });

  it('keeps a failed login as a login error without changing the active session', async () => {
    demoAccountStore.set('acme', ADA.email);
    mocks.restoreDemoSession.mockReturnValue(ADA);
    renderAuth({ demo: true });
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));

    mocks.login.mockRejectedValue(
      Object.assign(new Error('Wrong email or password.'), {
        status: 401,
        code: 'INVALID_CREDENTIALS',
      })
    );

    await act(async () => {
      await expect(auth.login({ email: ADA.email, password: 'bad' })).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
    });

    expect(screen.getByTestId('state').textContent).toBe('authenticated');
    expect(demoAccountStore.get('acme')).toBe(ADA.email);
    expect(mocks.logout).not.toHaveBeenCalled();

    mocks.login.mockRejectedValue(
      Object.assign(new Error('Failed to fetch'), { status: 0, code: 'NETWORK_ERROR' })
    );
    await act(async () => {
      await expect(auth.login({ email: ADA.email, password: 'secret' })).rejects.toMatchObject({
        code: 'NETWORK_ERROR',
      });
    });
    expect(screen.getByTestId('state').textContent).toBe('authenticated');
    expect(demoAccountStore.get('acme')).toBe(ADA.email);
  });

  it('clears the local session immediately on demo logout and calls mock logout', async () => {
    demoAccountStore.set('acme', ADA.email);
    demoAccountStore.set('globex', GLOBEX_USER.email);
    mocks.restoreDemoSession.mockReturnValue(ADA);
    const clearTenantSpy = vi.spyOn(apiSources, 'clearTenant');

    renderAuth({ demo: true });
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));

    await act(async () => {
      await auth.logout();
    });

    expect(screen.getByTestId('state').textContent).toBe('anonymous');
    expect(demoAccountStore.get('acme')).toBeNull();
    expect(demoAccountStore.get('globex')).toBe(GLOBEX_USER.email);
    expect(tokenStore.get('acme')).toBeNull();
    expect(clearTenantSpy).toHaveBeenCalledWith('acme');
    expect(mocks.logout).toHaveBeenCalledWith('acme');
  });

  it('handles logout during a pending login without restoring the late response', async () => {
    const pending = deferred();
    mocks.login.mockReturnValue(pending.promise);
    renderAuth({ demo: true });
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));

    let loginPromise;
    act(() => {
      loginPromise = auth.login({ email: ADA.email, password: 'secret' });
    });
    await act(async () => {
      await auth.logout();
    });
    await act(async () => {
      pending.resolve({ user: ADA });
      expect(await loginPromise).toBeNull();
    });

    expect(screen.getByTestId('state').textContent).toBe('anonymous');
    expect(demoAccountStore.get('acme')).toBeNull();
    expect(tokenStore.get('acme')).toBeNull();
  });

  it('ignores a late login response after switching workspace', async () => {
    const pending = deferred();
    mocks.login.mockReturnValue(pending.promise);
    const { rerender } = renderAuth({ demo: true });
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));

    let loginPromise;
    act(() => {
      loginPromise = auth.login({ email: ADA.email, password: 'secret' });
    });

    tenantState.slug = 'globex';
    rerender(
      <AuthProvider useMocks>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      pending.resolve({ user: ADA });
      expect(await loginPromise).toBeNull();
    });

    expect(screen.getByTestId('state').textContent).toBe('anonymous');
    expect(demoAccountStore.get('acme')).toBeNull();
    expect(demoAccountStore.get('globex')).toBeNull();
  });

  it('handles a matching unauthorized event once and clears only that tenant', async () => {
    demoAccountStore.set('acme', ADA.email);
    demoAccountStore.set('globex', GLOBEX_USER.email);
    mocks.restoreDemoSession.mockImplementation((slug) => (slug === 'acme' ? ADA : null));
    const clearTenantSpy = vi.spyOn(apiSources, 'clearTenant');

    renderAuth({ demo: true });
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));
    const generation = tokenStore.getGeneration('acme');

    unauthorized({ tenantSlug: 'acme', sessionGeneration: generation });
    unauthorized({ tenantSlug: 'acme', sessionGeneration: generation });

    expect(screen.getByTestId('state').textContent).toBe('anonymous');
    expect(clearTenantSpy).toHaveBeenCalledTimes(1);
    expect(clearTenantSpy).toHaveBeenCalledWith('acme');
    expect(demoAccountStore.get('acme')).toBeNull();
    expect(demoAccountStore.get('globex')).toBe(GLOBEX_USER.email);
    expect(tokenStore.getGeneration('acme')).toBe(generation + 1);
    expect(mocks.logout).not.toHaveBeenCalled();
  });

  it('ignores an unauthorized event from another tenant or an old session generation', async () => {
    mocks.login.mockResolvedValue({ user: ADA });
    renderAuth({ demo: true });
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));

    await act(async () => {
      await auth.login({ email: ADA.email, password: 'secret' });
    });
    const oldGeneration = tokenStore.getGeneration('acme');

    await act(async () => {
      await auth.logout();
    });
    await act(async () => {
      await auth.login({ email: ADA.email, password: 'secret' });
    });
    const currentGeneration = tokenStore.getGeneration('acme');
    expect(currentGeneration).toBeGreaterThan(oldGeneration);

    unauthorized({ tenantSlug: 'globex', sessionGeneration: currentGeneration });
    expect(screen.getByTestId('state').textContent).toBe('authenticated');

    unauthorized({ tenantSlug: 'acme', sessionGeneration: oldGeneration });
    expect(screen.getByTestId('state').textContent).toBe('authenticated');
    expect(demoAccountStore.get('acme')).toBe(ADA.email);

    unauthorized({ tenantSlug: 'acme', sessionGeneration: currentGeneration });
    expect(screen.getByTestId('state').textContent).toBe('anonymous');
  });

  it('does not restore from a cached profile alone and exposes no extra permission for minimal users', async () => {
    localStorage.setItem(
      'tenantos.user.acme',
      JSON.stringify({ ...MINIMAL_USER, permissions: ['billing.read'] })
    );
    mocks.isOperationLive.mockReturnValue(true);
    mocks.me.mockResolvedValue({ user: MINIMAL_USER });

    renderAuth();

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));
    expect(mocks.me).not.toHaveBeenCalled();
    expect(screen.getByTestId('billing').textContent).toBe('false');
    expect(localStorage.getItem('tenantos.user.acme')).toBeNull();
  });

  it('cleans up its auth failure handler on unmount', async () => {
    mocks.restoreDemoSession.mockReturnValue(ADA);
    demoAccountStore.set('acme', ADA.email);
    const { unmount } = renderAuth({ demo: true });
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));

    unmount();
    const generation = tokenStore.getGeneration('acme');
    unauthorized({ tenantSlug: 'acme', sessionGeneration: generation });

    // No mounted provider handled the event, so the demo reference is untouched.
    expect(demoAccountStore.get('acme')).toBe(ADA.email);
  });
});

describe('public user compatibility', () => {
  it('rejects permissions supplied as a string', () => {
    expect(hasPermission({ permissions: 'billing.read.all' }, 'billing.read')).toBe(false);
  });
  it('never grants permissions from a role string alone', () => {
    expect(hasPermission({ id: 'u1', email: 'a@b.c', role: 'Admin' }, 'billing.read')).toBe(false);
    expect(hasPermission({ id: 'u1', email: 'a@b.c', role: 'Admin' }, 'users.remove')).toBe(false);
    expect(hasPermission(null, 'users.read')).toBe(false);
    expect(clearSession('acme')).toBeGreaterThanOrEqual(0);
  });
});
