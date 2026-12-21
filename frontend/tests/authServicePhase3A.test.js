import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_UNAVAILABLE_MESSAGE,
  authService as defaultAuthService,
  createAuthService,
  isAuthOperationLive,
} from '../src/features/auth/services/auth.service.js';
import { createApiClient, createApiSources } from '../src/services/apiClient.js';
import { endpoints, getOperationStatus } from '../src/services/endpoints.js';
import { MOCK_MISS, runMock } from '../src/services/mock/mockHandlers.js';
import { displayName, displayRole, userInitials } from '../src/utils/publicUser.js';

describe('Phase 3A auth service boundaries', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('distinguishes implemented operations from default-disabled live transport', () => {
    expect(getOperationStatus('POST', '/auth/login')).toBe('live');
    expect(getOperationStatus('GET', '/auth/me')).toBe('live');
    expect(getOperationStatus('POST', '/auth/logout')).toBe('live');
    expect(getOperationStatus('POST', '/auth/refresh')).toBe('live');
    for (const operation of ['login', 'me', 'logout', 'refresh']) {
      expect(isAuthOperationLive(operation)).toBe(true);
      expect(defaultAuthService.isOperationLive(operation, 'acme')).toBe(false);
    }
  });

  it('never sends a missing demo auth operation to the network', async () => {
    const fetchImpl = vi.fn();
    const client = createApiClient({ useMocks: true, fetchImpl, mockRunner: () => MOCK_MISS });
    await expect(client.get('/auth/me', { tenantSlug: 'acme' })).rejects.toMatchObject({
      source: 'mock', code: 'NOT_FOUND',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('blocks pending live auth operations before any network call', async () => {
    const client = { get: vi.fn(), post: vi.fn() };
    const service = createAuthService({ client, useMocks: false });

    for (const operation of ['login', 'me', 'logout', 'refresh']) {
      expect(service.isOperationLive(operation)).toBe(false);
    }
    const expected = {
      code: 'AUTH_UNAVAILABLE',
      status: 501,
      retryable: false,
      source: 'live',
      message: AUTH_UNAVAILABLE_MESSAGE,
    };
    await expect(
      service.login({ email: 'ada@acme.tenantos.local', password: 'secret', tenantSlug: 'acme' })
    ).rejects.toMatchObject(expected);
    await expect(service.me('acme')).rejects.toMatchObject(expected);
    await expect(service.logout('acme')).rejects.toMatchObject(expected);
    expect(client.get).not.toHaveBeenCalled();
    expect(client.post).not.toHaveBeenCalled();

    const resolver = vi.fn(() => ({ id: 'u1' }));
    const liveWithResolver = createAuthService({ client, useMocks: false, resolveDemoAccount: resolver });
    expect(liveWithResolver.restoreDemoSession('acme', 'admin@acme.tenantos.local')).toBeNull();
    expect(resolver).not.toHaveBeenCalled();
  });

  it('uses relatives demo mockOnly adapters and strips demo tokens', async () => {
    const client = {
      get: vi.fn(),
      post: vi.fn(async (path) => {
        if (path === endpoints.auth.login) {
          return { token: 'mock.acme.token', user: { id: 'u1', email: 'a@b.c', role: 'Admin' } };
        }
        return { ok: true };
      }),
    };
    const service = createAuthService({ client, useMocks: true });

    const result = await service.login({
      email: 'a@b.c',
      password: 'secret',
      tenantSlug: 'acme',
    });
    expect(result).toEqual({ user: { id: 'u1', email: 'a@b.c', role: 'Admin' } });
    expect(result.token).toBeUndefined();
    expect(client.post).toHaveBeenCalledWith(
      endpoints.auth.login,
      { email: 'a@b.c', password: 'secret' },
      { tenantSlug: 'acme', mockOnly: true, signal: undefined }
    );

    await service.logout('acme');
    expect(client.post).toHaveBeenLastCalledWith(endpoints.auth.logout, undefined, {
      tenantSlug: 'acme',
      mockOnly: true,
      signal: undefined,
    });

    await expect(service.me('acme')).rejects.toMatchObject({ code: 'AUTH_UNAVAILABLE' });
    expect(client.get).not.toHaveBeenCalled();
  });

  it('resolves real demo accounts against the current tenant mock database only', () => {
    const service = createAuthService({
      client: createApiClient({ useMocks: true, mockRunner: runMock, sources: createApiSources() }),
      useMocks: true,
    });

    const acmeAdmin = service.restoreDemoSession('acme', 'admin@acme.tenantos.local');
    expect(acmeAdmin).toMatchObject({
      email: 'admin@acme.tenantos.local',
      role: 'Admin',
    });
    expect(acmeAdmin.permissions).toContain('billing.read');

    expect(service.restoreDemoSession('globex', 'admin@acme.tenantos.local')).toBeNull();
    expect(service.restoreDemoSession('acme', 'admin@globex.tenantos.local')).toBeNull();
    expect(service.restoreDemoSession('acme', 'missing@acme.tenantos.local')).toBeNull();
    expect(service.restoreDemoSession('acme', '{"role":"Admin"}')).toBeNull();

    const globexViewer = service.restoreDemoSession('globex', 'viewer@globex.tenantos.local');
    expect(globexViewer).toMatchObject({ email: 'viewer@globex.tenantos.local', role: 'Viewer' });
    expect(globexViewer.permissions).not.toContain('billing.read');
  });

  it('runs explicit demo login through the mock command and never the network', async () => {
    const fetchImpl = vi.fn();
    const client = createApiClient({
      useMocks: true,
      mockRunner: runMock,
      sources: createApiSources(),
      fetchImpl,
    });
    const service = createAuthService({ client, useMocks: true });

    const result = await service.login({
      email: 'admin@acme.tenantos.local',
      password: 'demo-password',
      tenantSlug: 'acme',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.token).toBeUndefined();
    expect(result.user.email).toBe('admin@acme.tenantos.local');
    expect(result.user.role).toBe('Admin');

    const restored = service.restoreDemoSession('acme', result.user.email);
    expect(restored.email).toBe('admin@acme.tenantos.local');
  });

  it('never sends demo credentials to a live auth route even when mocks are on', async () => {
    const fetchImpl = vi.fn();
    const mockRunner = vi.fn(() => ({ token: 'mock', user: { id: 'u1' } }));
    const client = createApiClient({
      useMocks: true,
      mockRunner,
      fetchImpl,
      sources: createApiSources(),
      isLiveEndpoint: (method, path) => method === 'POST' && path === '/auth/login',
    });
    const service = createAuthService({ client, useMocks: true });

    await service.login({ email: 'ada@acme.tenantos.local', password: 'secret', tenantSlug: 'acme' });
    expect(mockRunner).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('returns a safe pending error from a default live service without network', async () => {
    await expect(
      defaultAuthService.login({ email: 'a@b.c', password: 'x', tenantSlug: 'acme' })
    ).rejects.toMatchObject({ code: 'AUTH_UNAVAILABLE' });
  });
});

describe('public user display helpers', () => {
  it('handles a minimal public user with no name, permissions or avatar', () => {
    const user = { id: 'u1', email: 'ada@acme.tenantos.local', role: 'Admin' };
    expect(displayName(user)).toBe('ada');
    expect(displayRole(user)).toBe('Admin');
    expect(userInitials(user)).toBe('A');
  });

  it('derives initials from a name and falls back for missing fields', () => {
    expect(displayName({ id: 'u1', email: 'x@y.z', role: 'Viewer', name: ' Ada  Okafor ' })).toBe(
      'Ada  Okafor'
    );
    expect(userInitials({ name: 'Ada Okafor' })).toBe('AO');
    expect(displayName({})).toBe('Signed-in user');
    expect(displayRole({})).toBe('Member');
    expect(userInitials({})).toBe('U');
    expect(userInitials({ email: 'grace.hopper@globex.tenantos.local' })).toBe('GH');
    expect(displayRole({ role: null })).toBe('Member');
  });
});
