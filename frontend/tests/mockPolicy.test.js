import { describe, expect, it, vi } from 'vitest';
import {
  apiSources,
  createApiClient,
  createApiSources,
  resolveMockMode,
} from '../src/services/apiClient.js';
import { endpoints } from '../src/services/endpoints.js';
import { ApiError } from '../src/services/apiError.js';
import { MOCK_MISS } from '../src/services/mock/mockHandlers.js';

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

function fakeTokenStore() {
  return { get: vi.fn(() => null), clear: vi.fn() };
}

function mockClient(overrides = {}) {
  const mockRunner = overrides.mockRunner ?? vi.fn();
  const fetchImpl = overrides.fetchImpl ?? vi.fn();
  const sources = overrides.sources ?? createApiSources();
  const client = createApiClient({
    useMocks: overrides.useMocks ?? true,
    mockRunner,
    fetchImpl,
    sources,
    tokenStore: overrides.tokenStore ?? fakeTokenStore(),
    ...(overrides.timeoutMs ? { timeoutMs: overrides.timeoutMs } : {}),
    ...(overrides.isLiveEndpoint ? { isLiveEndpoint: overrides.isLiveEndpoint } : {}),
  });
  return { client, mockRunner, fetchImpl, sources };
}

describe('explicit mock and live policy', () => {
  it('runs explicit mockOnly requests without network access', async () => {
    const identity = { slug: 'acme', name: 'Acme Technologies', status: 'active' };
    const { client, mockRunner, fetchImpl, sources } = mockClient({
      mockRunner: vi.fn(() => identity),
    });

    const result = await client.get(endpoints.tenant.identity, {
      tenantSlug: 'acme',
      raw: true,
      mockOnly: true,
    });

    expect(result).toEqual({ status: 200, payload: { success: true, data: identity } });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(mockRunner).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'GET', path: '/tenant', tenantSlug: 'acme' })
    );
    expect(sources.getSnapshot()).toEqual([
      expect.objectContaining({ tenantSlug: 'acme', path: '/tenant', source: 'mock' }),
    ]);
  });

  it('runs demo mock requests without network access', async () => {
    const { client, fetchImpl, sources } = mockClient({
      mockRunner: vi.fn(() => ({ items: [], total: 0 })),
    });

    const result = await client.get(endpoints.users.list, { tenantSlug: 'globex' });

    expect(result).toEqual({ items: [], total: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(sources.getSnapshot()[0]).toMatchObject({ tenantSlug: 'globex', source: 'mock' });
  });

  it('rejects a pending operation in live mode instead of using mocks', async () => {
    const { client, mockRunner, fetchImpl } = mockClient({
      useMocks: false,
      mockRunner: vi.fn(() => ({ items: [] })),
      fetchImpl: vi.fn().mockResolvedValue(
        jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } }, 404)
      ),
    });

    await expect(client.get(endpoints.users.list, { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(mockRunner).not.toHaveBeenCalled();
  });

  it('allows a missing-route fallback for an eligible GET route in demo mode', async () => {
    const { client, mockRunner, fetchImpl, sources } = mockClient({
      mockRunner: vi.fn(() => ({ status: 'ok' })),
      fetchImpl: vi.fn().mockResolvedValue(
        jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } }, 404)
      ),
    });

    const result = await client.get(endpoints.health, { tenantSlug: 'acme' });

    expect(result).toEqual({ status: 'ok' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(mockRunner).toHaveBeenCalledTimes(1);
    expect(sources.getSnapshot()[0]).toMatchObject({ path: '/health', source: 'mock' });
  });

  it('disables fallback when mocks are off or in production without demo tools', async () => {
    const live = mockClient({
      useMocks: false,
      mockRunner: vi.fn(() => ({ status: 'ok' })),
      fetchImpl: vi.fn().mockResolvedValue(
        jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } }, 404)
      ),
    });

    await expect(live.client.get(endpoints.health, { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(live.mockRunner).not.toHaveBeenCalled();
    expect(resolveMockMode({ envUseMocks: true, production: true, demoTools: false })).toBe(false);
  });

  it('reports a missing mock handler without network access in mockOnly mode', async () => {
    const { client, mockRunner, fetchImpl } = mockClient({
      mockRunner: vi.fn(() => MOCK_MISS),
    });

    await expect(
      client.get(endpoints.tenant.identity, { tenantSlug: 'acme', mockOnly: true })
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'Mock route not found.', source: 'mock' });
    expect(mockRunner).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('keeps a demo invalid-login failure as a failure', async () => {
    const mockRunner = vi.fn(() => {
      throw new ApiError({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Wrong email or password.',
      });
    });
    const { client, fetchImpl } = mockClient({ mockRunner });

    await expect(
      client.post(endpoints.auth.login, { email: 'ada@acme.local', password: 'bad' }, { tenantSlug: 'acme' })
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401, source: 'mock' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('keeps demo auth on the mock path even when a live auth route exists', async () => {
    const authDemo = mockClient({
      useMocks: true,
      isLiveEndpoint: (method, path) => method === 'POST' && path === '/auth/login',
      mockRunner: vi.fn(() => ({ token: 'fake', user: { id: 'u1' } })),
      fetchImpl: vi.fn(),
    });

    const result = await authDemo.client.post(
      endpoints.auth.login,
      { email: 'a@b.c', password: 'x' },
      { tenantSlug: 'acme' }
    );
    expect(result).toEqual({ token: 'fake', user: { id: 'u1' } });
    expect(authDemo.mockRunner).toHaveBeenCalledTimes(1);
    expect(authDemo.fetchImpl).not.toHaveBeenCalled();
  });

  it('does not fall back to mocks after live tenant or business failures', async () => {
    const cases = [
      [401, 'UNAUTHORIZED', 'Session expired'],
      [403, 'FORBIDDEN', 'No access'],
      [403, 'TENANT_INACTIVE', 'Tenant is not active'],
      [404, 'TENANT_NOT_FOUND', 'Tenant not found'],
      [409, 'USER_EXISTS', 'Already exists'],
      [400, 'VALIDATION_ERROR', 'Bad input'],
    ];
    for (const [status, code, message] of cases) {
      const { client, mockRunner } = mockClient({
        mockRunner: vi.fn(() => ({ status: 'ok' })),
        fetchImpl: vi.fn().mockResolvedValue(
          jsonResponse({ success: false, error: { code, message } }, status)
        ),
      });
      await expect(client.get(endpoints.health, { tenantSlug: 'acme' })).rejects.toMatchObject({
        code,
        status,
      });
      expect(mockRunner).not.toHaveBeenCalled();
    }
  });

  it('does not fall back after a live network failure or timeout', async () => {
    const offline = mockClient({
      mockRunner: vi.fn(() => ({ status: 'ok' })),
      fetchImpl: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    });
    await expect(offline.client.get(endpoints.health, { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
    expect(offline.mockRunner).not.toHaveBeenCalled();

    const timeout = mockClient({
      mockRunner: vi.fn(() => ({ status: 'ok' })),
      timeoutMs: 10,
      fetchImpl: (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () =>
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
          );
        }),
    });
    await expect(timeout.client.get(endpoints.health, { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'TIMEOUT',
      retryable: true,
    });
    expect(timeout.mockRunner).not.toHaveBeenCalled();
  });

  it('never turns a failed live mutation into mock success', async () => {
    const { client, mockRunner } = mockClient({
      isLiveEndpoint: (method, path) => method === 'POST' && path === '/rbac/users/invitations',
      mockRunner: vi.fn(() => ({ user: { id: 'fake' } })),
      fetchImpl: vi.fn().mockResolvedValue(
        jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } }, 404)
      ),
    });

    await expect(
      client.post(endpoints.users.invite, { email: 'new@acme.local', roleKey: 'viewer' }, { tenantSlug: 'acme' })
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(mockRunner).not.toHaveBeenCalled();
  });
});

describe('tenant-scoped API source tracking', () => {
  it('keeps records per tenant, ignores failures and clears on context change', async () => {
    const sources = createApiSources();
    const mockRunner = vi.fn(({ method, path, tenantSlug }) => {
      if (method === 'GET' && path === '/tenant') {
        return tenantSlug === 'acme'
          ? { slug: 'acme', name: 'Acme', status: 'active' }
          : { slug: 'globex', name: 'Globex', status: 'active' };
      }
      if (method === 'GET' && path === '/rbac/memberships') return { items: [] };
      return MOCK_MISS;
    });
    const client = createApiClient({
      useMocks: true,
      mockRunner,
      sources,
      tokenStore: fakeTokenStore(),
      fetchImpl: vi.fn().mockResolvedValue(
        jsonResponse({ success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Down' } }, 503)
      ),
    });

    await client.get(endpoints.tenant.identity, { tenantSlug: 'acme', mockOnly: true });
    await client.get(endpoints.tenant.identity, { tenantSlug: 'globex', mockOnly: true });
    await client.get(endpoints.users.list, { tenantSlug: 'globex' });

    const snapshot = sources.getSnapshot();
    expect(snapshot.filter((entry) => entry.tenantSlug === 'acme')).toHaveLength(1);
    expect(snapshot.filter((entry) => entry.tenantSlug === 'globex')).toHaveLength(2);
    expect(snapshot.every((entry) => entry.source === 'mock')).toBe(true);

    sources.clearTenant('acme');
    expect(sources.getSnapshot().some((entry) => entry.tenantSlug === 'acme')).toBe(false);
    expect(sources.getSnapshot().filter((entry) => entry.tenantSlug === 'globex')).toHaveLength(2);

    // A failed live request is not recorded as a successful source.
    await expect(
      createApiClient({
        useMocks: false,
        sources,
        tokenStore: fakeTokenStore(),
        fetchImpl: vi.fn().mockResolvedValue(
          jsonResponse({ success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Down' } }, 503)
        ),
      }).get(endpoints.health, { tenantSlug: 'globex' })
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(sources.getSnapshot().filter((entry) => entry.tenantSlug === 'globex')).toHaveLength(2);
  });

  it('default apiSources exposes tenant clearing for app-level resets', () => {
    expect(typeof apiSources.subscribe).toBe('function');
    expect(typeof apiSources.clearTenant).toBe('function');
    expect(Array.isArray(apiSources.getSnapshot())).toBe(true);
  });
});
