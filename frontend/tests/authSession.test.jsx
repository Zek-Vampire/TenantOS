import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ login: vi.fn(), me: vi.fn(), logout: vi.fn() }));

vi.mock('../src/features/auth/services/auth.service.js', () => ({
  authService: { login: mocks.login, me: mocks.me, logout: mocks.logout },
}));

vi.mock('../src/contexts/TenantContext.jsx', () => ({
  useTenantContext: () => ({ slug: 'acme', baseDomain: 'tenantos.local' }),
}));

import { AuthProvider, useAuthContext } from '../src/contexts/AuthContext.jsx';
import { refreshTokenStore, tokenStore, userStore } from '../src/services/tokenStore.js';

const ADA = {
  id: 'usr-ada',
  email: 'ada@acme.tenantos.local',
  role: 'Admin',
  permissions: ['users.read', 'billing.read'],
};

let auth;

function Probe() {
  auth = useAuthContext();
  return (
    <div>
      <span data-testid="state">
        {auth.isLoading ? 'loading' : auth.isAuthenticated ? 'authenticated' : 'anonymous'}
      </span>
      <span data-testid="role">{auth.user?.role || 'none'}</span>
      <span data-testid="billing">{String(auth.can('billing.read'))}</span>
    </div>
  );
}

function renderAuth() {
  return render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
}

describe('AuthContext JWT session lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mocks.logout.mockResolvedValue({ ok: true });
  });

  it('starts anonymous when the tenant has no token', () => {
    tokenStore.set('globex', 'globex-token');

    renderAuth();

    expect(screen.getByTestId('state').textContent).toBe('anonymous');
    expect(mocks.me).not.toHaveBeenCalled();
  });

  it('restores a stored token through GET /auth/me', async () => {
    tokenStore.set('acme', 'jwt-acme-1');
    mocks.me.mockResolvedValue({ user: ADA });

    renderAuth();

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));
    expect(mocks.me).toHaveBeenCalledWith('acme');
    expect(screen.getByTestId('role').textContent).toBe('Admin');
    expect(screen.getByTestId('billing').textContent).toBe('true');
    expect(tokenStore.get('acme')).toBe('jwt-acme-1');
    expect(userStore.get('acme').email).toBe(ADA.email);
  });

  it('drops an expired token when /auth/me answers 401', async () => {
    tokenStore.set('acme', 'expired');
    refreshTokenStore.set('acme', 'refresh-expired');
    userStore.set('acme', ADA);
    mocks.me.mockRejectedValue(Object.assign(new Error('expired'), { status: 401 }));

    renderAuth();

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));
    expect(tokenStore.get('acme')).toBeNull();
    expect(refreshTokenStore.get('acme')).toBeNull();
    expect(userStore.get('acme')).toBeNull();
  });

  it('stores the access and refresh token on login, then clears both on logout', async () => {
    mocks.me.mockResolvedValue({ user: ADA });
    mocks.login.mockResolvedValue({
      accessToken: 'jwt-acme-2',
      refreshToken: 'refresh-acme-2',
      user: ADA,
    });

    renderAuth();
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('anonymous'));

    await act(async () => {
      await auth.login({ email: ADA.email, password: 'secret' });
    });

    expect(mocks.login).toHaveBeenCalledWith({
      email: ADA.email,
      password: 'secret',
      tenantSlug: 'acme',
    });
    expect(tokenStore.get('acme')).toBe('jwt-acme-2');
    expect(refreshTokenStore.get('acme')).toBe('refresh-acme-2');
    expect(screen.getByTestId('state').textContent).toBe('authenticated');

    await act(async () => {
      await auth.logout();
    });

    expect(mocks.logout).toHaveBeenCalledWith('acme');
    expect(tokenStore.get('acme')).toBeNull();
    expect(refreshTokenStore.get('acme')).toBeNull();
    expect(userStore.get('acme')).toBeNull();
    expect(screen.getByTestId('state').textContent).toBe('anonymous');
  });

  it('keeps each tenant session separate and signs out on a 401 event', async () => {
    tokenStore.set('acme', 'jwt-acme');
    tokenStore.set('globex', 'jwt-globex');
    mocks.me.mockResolvedValue({ user: ADA });

    renderAuth();
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));

    act(() => {
      window.dispatchEvent(new CustomEvent('tenantos:unauthorized', { detail: { tenantSlug: 'acme' } }));
    });

    expect(screen.getByTestId('state').textContent).toBe('anonymous');
    expect(tokenStore.get('globex')).toBe('jwt-globex');
    expect(userStore.get('globex')).toBeNull();
  });
});
