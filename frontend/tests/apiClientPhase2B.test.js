import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  API_BASE_URL_TEMPLATE,
  USE_MOCKS,
  api,
  apiSources,
  buildApiBaseUrl,
  createApiClient,
  getApiBaseUrl,
  resolveMockMode,
  sanitizePayload,
  setAuthFailureHandler,
  unwrapResponse,
  withQuery,
} from '../src/services/apiClient.js';
import {
  endpoints,
  getOperation,
  getOperationStatus,
  isLiveEndpoint,
  isMockFallbackEligible,
  isMockSupported,
} from '../src/services/endpoints.js';
import { ApiError, cancelledError, normalizeError } from '../src/services/apiError.js';
import { tokenStore } from '../src/services/tokenStore.js';

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

function liveAuthClient(extra = {}) {
  return createApiClient({
    liveAuth: true, baseUrlTemplate: 'https://{tenant}.tenantos.local/api/v1',
    useMocks: false,
    isLiveEndpoint: (method, path) =>
      path.startsWith('/auth/') &&
      ((method === 'POST' && path === '/auth/login') ||
        (method === 'GET' && path === '/auth/me') ||
        (method === 'POST' && path === '/auth/logout')),
    ...extra,
  });
}

function textResponse(text, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  };
}

function hangingResponse() {
  return (_url, options) =>
    new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () =>
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
      );
    });
}

describe('apiClient Phase 2B requests', () => {
  beforeEach(() => {
    localStorage.clear();
    apiSources.clear();
    tokenStore.clearAll();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    apiSources.clear();
    tokenStore.clearAll();
  });

  it('does not enable mocks in production without the explicit preview flag', () => {
    expect(resolveMockMode({ envUseMocks: true, production: false })).toBe(true);
    expect(resolveMockMode({ envUseMocks: true, production: true, demoTools: false })).toBe(false);
    expect(resolveMockMode({ envUseMocks: true, production: true, demoTools: true })).toBe(true);
    expect(resolveMockMode({ envUseMocks: false, production: false, demoTools: true })).toBe(false);
    expect(USE_MOCKS).toBe(false);
  });

  it('performs a live GET on the tenant-specific URL with auth and no tenant header', async () => {
    tokenStore.set('acme', 'token-live-1');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: { status: 'ok' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await api.get('/health', { tenantSlug: 'acme' });

    expect(result).toEqual({ status: 'ok' });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('http://acme.tenantos.local:5000/api/v1/health');
    expect(options.method).toBe('GET');
    expect(options.credentials).toBe('omit');
    expect(options.headers.Accept).toBe('application/json');
    expect(options.headers.Authorization).toBe('Bearer token-live-1');
    expect(options.headers['X-Tenant-Slug']).toBeUndefined();
    expect(options.headers.Host).toBeUndefined();
  });

  it('serializes a JSON mutation and strips server-owned identity fields', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ success: true, data: { token: 'issued', user: { id: 'u1' } } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await liveAuthClient().post(
      endpoints.auth.login,
      {
        email: 'ada@acme.local',
        password: 'secret',
        tenantId: 'ten_acme',
        databaseName: 'tenant_acme',
        tenantSlug: 'acme',
      },
      { tenantSlug: 'acme' }
    );

    expect(result).toEqual({ token: 'issued', user: { id: 'u1' } });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://acme.tenantos.local/api/v1/auth/login');
    expect(options.method).toBe('POST');
    expect(options.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(options.body)).toEqual({ email: 'ada@acme.local', password: 'secret' });
  });

  it('builds the correct API origin for each tenant', () => {
    expect(API_BASE_URL_TEMPLATE).toBe('http://{tenant}.tenantos.local:5000/api/v1');
    expect(getApiBaseUrl('acme')).toBe('http://acme.tenantos.local:5000/api/v1');
    expect(getApiBaseUrl('globex')).toBe('http://globex.tenantos.local:5000/api/v1');
  });

  it('rejects invalid or reserved tenant slugs before any request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    for (const slug of ['Bad_Slug', 'www', '-acme', 'a.b', '']) {
      await expect(api.get('/health', { tenantSlug: slug })).rejects.toMatchObject({
        code: 'INVALID_TENANT_SLUG',
      });
    }
    expect(() => getApiBaseUrl('Bad_Slug')).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_SLUG' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects untrusted origins, credentials and unsafe paths', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const untrusted = createApiClient({
      useMocks: false,
      baseUrlTemplate: 'https://evil.example/api/v1',
    });

    await expect(untrusted.get('/health', { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'UNTRUSTED_API_ORIGIN',
    });
    expect(() => buildApiBaseUrl('acme', '//evil.example/api/v1')).toThrowError(
      expect.objectContaining({ code: 'INVALID_API_CONFIGURATION' })
    );
    expect(() => buildApiBaseUrl('acme', 'https://user:pass@acme.tenantos.local/api/v1')).toThrowError(
      expect.objectContaining({ code: 'INVALID_API_CONFIGURATION' })
    );
    await expect(api.get('https://evil.example/steal', { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'INVALID_REQUEST_PATH',
    });
    await expect(api.get('//evil.example/steal', { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'INVALID_REQUEST_PATH',
    });
    await expect(api.get('/api/v1/tenant', { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'INVALID_REQUEST_PATH',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serializes query parameters safely', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: { items: [] } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.get(endpoints.users.list, {
      tenantSlug: 'acme',
      query: { search: 'ada lovelace', status: 'active', skip: undefined, empty: '', tags: ['a', 'b'] },
    });

    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://acme.tenantos.local:5000/api/v1/rbac/memberships?search=ada+lovelace&status=active&tags=a&tags=b'
    );
    expect(withQuery('/users', { a: 1, b: null })).toBe('/users?a=1');
  });

  it('encodes dynamic path segments', async () => {
    expect(endpoints.users.detail('a/b c')).toBe('/rbac/memberships/a%2Fb%20c');
    expect(endpoints.roles.detail('role?x=1')).toBe('/rbac/roles/role%3Fx%3D1');
    expect(endpoints.tenant.featureFlag('flag/key')).toBe('/tenant/feature-flags/flag%2Fkey');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.delete(endpoints.users.detail('user/1'), { tenantSlug: 'acme' });
    expect(fetchMock.mock.calls[0][0]).toBe('http://acme.tenantos.local:5000/api/v1/rbac/memberships/user%2F1');
  });

  it('unwraps confirmed envelopes and accepts distinct health and empty responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ success: true, data: { items: [1] } }))
        .mockResolvedValueOnce(jsonResponse({ status: 'ok', uptime: 42 }))
        .mockResolvedValueOnce(textResponse('', 204))
        .mockResolvedValueOnce(textResponse('null', 200))
    );

    await expect(api.get('/users', { tenantSlug: 'acme' })).resolves.toEqual({ items: [1] });
    await expect(api.get('/health', { tenantSlug: 'acme' })).resolves.toEqual({
      status: 'ok',
      uptime: 42,
    });
    await expect(api.get('/users', { tenantSlug: 'acme' })).resolves.toBeNull();
    await expect(api.get('/users', { tenantSlug: 'acme' })).resolves.toBeNull();
    expect(unwrapResponse({ error: null, data: { ok: true } })).toEqual({ ok: true });
  });

  it('rejects malformed JSON and semantic HTTP 200 failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(textResponse('{not json', 200))
        .mockResolvedValueOnce(
          jsonResponse(
            { success: false, error: { code: 'USER_EXISTS', message: 'That email is already in use.' } },
            200
          )
        )
    );

    await expect(api.get('/users', { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      status: 200,
      retryable: false,
    });
    await expect(api.get('/users', { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'USER_EXISTS',
      message: 'That email is already in use.',
    });
  });

  it('normalizes errors with safe messages, domain codes and retry flags', async () => {
    const htmlError = createApiClient({ useMocks: false });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(textResponse('<html>stack trace</html>', 502)));

    await expect(htmlError.get('/health', { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'BAD_GATEWAY',
      retryable: true,
    });
    try {
      await htmlError.get('/health', { tenantSlug: 'acme' });
    } catch (error) {
      expect(error.message).not.toContain('<');
      expect(error.message).not.toContain('stack');
    }

    const tenantMissing = normalizeError(
      { success: false, error: { code: 'TENANT_NOT_FOUND', message: 'Tenant not found' }, requestId: 'req-1' },
      404
    );
    expect(tenantMissing).toMatchObject({
      status: 404,
      code: 'TENANT_NOT_FOUND',
      message: 'Tenant not found',
      requestId: 'req-1',
      retryable: false,
    });
    const routeMissing = normalizeError({ error: { code: 'NOT_FOUND', message: 'Route not found' } }, 404);
    expect(routeMissing.code).toBe('NOT_FOUND');
    const inactive = normalizeError({ error: { code: 'TENANT_INACTIVE', message: 'Tenant is not active' } }, 403);
    const forbidden = normalizeError({ error: { code: 'FORBIDDEN', message: 'No access' } }, 403);
    expect(inactive.code).toBe('TENANT_INACTIVE');
    expect(forbidden.code).toBe('FORBIDDEN');
    expect(normalizeError(null, 429)).toMatchObject({ code: 'RATE_LIMITED', retryable: true });
    expect(normalizeError(null, 503)).toMatchObject({ code: 'SERVICE_UNAVAILABLE', retryable: true });
    expect(normalizeError(null, 504)).toMatchObject({ code: 'GATEWAY_TIMEOUT', retryable: true });
    expect(normalizeError(null, 500)).toMatchObject({ code: 'INTERNAL_ERROR', retryable: true });
    expect(normalizeError(null, 422)).toMatchObject({ code: 'VALIDATION_ERROR', retryable: false });
    expect(normalizeError(null, 400)).toMatchObject({ code: 'VALIDATION_ERROR', retryable: false });
    expect(
      normalizeError(
        { error: { code: 'INTERNAL_ERROR', message: 'Error: boom\n    at handler (/app/server.js:10:5)' } },
        500
      ).message
    ).toBe('The server could not finish the request.');
    expect(
      normalizeError({ error: { message: 'Bearer abc.def.ghi leaked' } }, 401).message
    ).toBe('Your session ended. Sign in again.');
  });

  it('reports a timeout and cleans up the timer', async () => {
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const client = createApiClient({ useMocks: false, timeoutMs: 10, fetchImpl: hangingResponse() });

    await expect(client.get('/health', { tenantSlug: 'acme' })).rejects.toMatchObject({
      code: 'TIMEOUT',
      status: 0,
      retryable: true,
      cancelled: false,
    });
    expect(clearSpy).toHaveBeenCalled();
  });

  it('supports manual cancellation and distinguishes it from timeout', async () => {
    const client = createApiClient({ useMocks: false, timeoutMs: 5_000, fetchImpl: hangingResponse() });
    const controller = new AbortController();
    const pending = client.get('/health', { tenantSlug: 'acme', signal: controller.signal });
    controller.abort();

    await expect(pending).rejects.toMatchObject({
      code: 'CANCELLED',
      cancelled: true,
      retryable: false,
      status: 0,
    });

    const preAborted = new AbortController();
    preAborted.abort();
    const fetchMock = vi.fn();
    const client2 = createApiClient({ useMocks: false, fetchImpl: fetchMock });
    await expect(
      client2.get('/health', { tenantSlug: 'acme', signal: preAborted.signal })
    ).rejects.toMatchObject({ code: 'CANCELLED', cancelled: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cancelledError('live').isCancelled).toBe(true);
  });

  it('keeps a failed login as a login failure without clearing or notifying', async () => {
    const handler = vi.fn();
    const unregister = setAuthFailureHandler(handler);
    tokenStore.set('acme', 'existing-login-token');
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Wrong email or password.' } },
          401
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      liveAuthClient().post(
        endpoints.auth.login,
        { email: 'ada@acme.local', password: 'wrong' },
        { tenantSlug: 'acme' }
      )
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });

    expect(tokenStore.get('acme')).toBe('existing-login-token');
    expect(handler).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    unregister();
  });

  it('treats a session 401 as an unauthorized failure, clears the token and avoids duplicates', async () => {
    const handler = vi.fn();
    const unregister = setAuthFailureHandler(handler);
    tokenStore.set('acme', 'session-token-unique-1');
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ success: false, error: { code: 'UNAUTHORIZED', message: 'Session expired' } }, 401)
      );
    vi.stubGlobal('fetch', fetchMock);

    const client = liveAuthClient();
    const results = await Promise.allSettled([
      client.get(endpoints.auth.me, { tenantSlug: 'acme' }),
      client.get(endpoints.auth.me, { tenantSlug: 'acme' }),
    ]);

    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(results[0].reason.code).toBe('UNAUTHORIZED');
    expect(tokenStore.get('acme')).toBeNull();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ tenantSlug: 'acme', code: 'UNAUTHORIZED', status: 401 })
    );
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/auth/refresh'))).toBe(false);
    unregister();
  });

  it('does not sign out on a 403 forbidden response', async () => {
    const handler = vi.fn();
    const unregister = setAuthFailureHandler(handler);
    tokenStore.set('acme', 'forbidden-token-unique-2');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ success: false, error: { code: 'FORBIDDEN', message: 'No access' } }, 403)
      )
    );

    await expect(
      liveAuthClient().get(endpoints.auth.me, { tenantSlug: 'acme' })
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
    expect(tokenStore.get('acme')).toBe('forbidden-token-unique-2');
    expect(handler).not.toHaveBeenCalled();
    unregister();
  });

  it('ignores a stale unauthorized response from another tenant session', async () => {
    const handler = vi.fn();
    const unregister = setAuthFailureHandler(handler);
    tokenStore.set('acme', 'acme-token-unique-3');
    tokenStore.set('globex', 'globex-token-unique-3');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ success: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401)
      )
    );

    await expect(
      liveAuthClient().get(endpoints.auth.me, { tenantSlug: 'acme' })
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    expect(tokenStore.get('globex')).toBe('globex-token-unique-3');
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ tenantSlug: 'acme' }));
    unregister();
  });

  it('blocks unconfigured and pending live auth routes before network with a safe pending state', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const calls = [
      () => api.post(endpoints.auth.login, { email: 'ada@acme.local', password: 'x' }, { tenantSlug: 'acme' }),
      () => api.get(endpoints.auth.me, { tenantSlug: 'acme' }),
      () => api.post(endpoints.auth.logout, undefined, { tenantSlug: 'acme' }),
      () => api.post(endpoints.auth.refresh, undefined, { tenantSlug: 'acme' }),
    ];

    for (const call of calls) {
      await expect(call()).rejects.toMatchObject({
        status: 501,
        code: 'AUTH_UNAVAILABLE',
        retryable: false,
        source: 'live',
        message: 'Authentication is not available for this environment yet.',
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sanitizes tenant metadata and database fields at every depth', () => {
    expect(
      sanitizePayload({
        keep: 'ok',
        tenantSlug: 'acme',
        database: 'tenant_acme',
        connectionString: 'mongodb://secret',
        nested: { db_name: 'x', mongoUri: 'y', list: [{ tenantId: 'z', ok: true }] },
      })
    ).toEqual({ keep: 'ok', nested: { list: [{ ok: true }] } });
  });
});

describe('endpoint capability registry', () => {
  it('tracks availability by HTTP method and path', () => {
    expect(getOperation('GET', '/tenant')).toMatchObject({ id: 'tenant.identity', live: true });
    expect(getOperation('POST', '/tenant')).toBeNull();
    expect(getOperationStatus('GET', '/health')).toBe('live');
    expect(getOperationStatus('GET', '/tenant')).toBe('live');
    expect(getOperationStatus('GET', '/rbac/memberships')).toBe('demo');
    expect(getOperationStatus('POST', '/users/invitations')).toBe('demo');
    expect(getOperationStatus('GET', '/auth/me')).toBe('live');
    expect(getOperationStatus('GET', '/unknown/route')).toBe('pending');
    expect(isLiveEndpoint('GET', '/health')).toBe(true);
    expect(isLiveEndpoint('POST', '/health')).toBe(false);
    expect(isMockSupported('GET', '/rbac/memberships')).toBe(true);
    expect(isMockSupported('DELETE', '/rbac/memberships/123')).toBe(true);
    expect(isMockSupported('GET', '/auth/me')).toBe(false);
  });

  it('allows mock fallback only for eligible non-sensitive GET routes', () => {
    expect(isMockFallbackEligible({ method: 'GET', path: '/health', status: 404, code: 'NOT_FOUND' })).toBe(true);
    expect(isMockFallbackEligible({ method: 'GET', path: '/health', status: 501, code: 'NOT_FOUND' })).toBe(true);
    expect(isMockFallbackEligible({ method: 'GET', path: '/health', status: 404, code: 'TENANT_NOT_FOUND' })).toBe(false);
    expect(isMockFallbackEligible({ method: 'GET', path: '/health', status: 403, code: 'FORBIDDEN' })).toBe(false);
    expect(isMockFallbackEligible({ method: 'POST', path: '/users/invitations', status: 404, code: 'NOT_FOUND' })).toBe(false);
    expect(isMockFallbackEligible({ method: 'GET', path: '/tenant', status: 404, code: 'NOT_FOUND' })).toBe(false);
    expect(isMockFallbackEligible({ method: 'GET', path: '/auth/me', status: 404, code: 'NOT_FOUND' })).toBe(false);
    expect(isMockFallbackEligible({ method: 'DELETE', path: '/users/1', status: 404, code: 'NOT_FOUND' })).toBe(false);
  });
});
