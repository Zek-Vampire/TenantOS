/**
 * HTTP client for the TenantOS API.
 *
 * - Sends the tenant on the Host header (browser default) and, for convenience,
 *   an X-Tenant-Slug header. The backend resolves the tenant from the hostname.
 * - Attaches the bearer token for the current tenant slug.
 * - Parses the { success: false, error: { code, message, details } } envelope.
 * - Falls back to mocks when VITE_USE_MOCKS=true, or when a real request
 *   returns 404 / network error and a mock exists (Week 2-4 routes).
 */
import { ApiError, normalizeError } from './apiError.js';
import { MOCK_MISS, hasMock, runMock } from './mock/mockHandlers.js';
import { tokenStore } from './tokenStore.js';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://api.tenantos.local:5000/api/v1').replace(/\/$/, '');
export const USE_MOCKS = String(import.meta.env.VITE_USE_MOCKS ?? 'false').toLowerCase() === 'true';

const REQUEST_TIMEOUT_MS = 12_000;

function currentSlug(fallback) {
  if (fallback) return fallback;
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('tenant');
}

function withQuery(path, query) {
  if (!query) return path;
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.append(key, String(value));
  });
  const qs = params.toString();
  return qs ? `${path}${path.includes('?') ? '&' : '?'}${qs}` : path;
}

function unwrap(payload) {
  if (payload && typeof payload === 'object' && payload.success === true && 'data' in payload) {
    return payload.data;
  }
  return payload;
}

async function readBody(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * @param {'GET'|'POST'|'PUT'|'PATCH'|'DELETE'} method
 * @param {string} path - path after the API base, e.g. '/users'
 * @param {{body?: any, query?: object, tenantSlug?: string, headers?: object, signal?: AbortSignal, allowMock?: boolean}} [options]
 */
export async function apiRequest(method, path, options = {}) {
  const { body, query, headers = {}, signal, allowMock = true } = options;
  const methodUpper = method.toUpperCase();
  const slug = currentSlug(options.tenantSlug);
  const cleanPath = withQuery(path, query);

  if (!slug && methodUpper !== 'POST' && !path.startsWith('/auth')) {
    // The host does not map to a tenant. Mocks still work so the app is usable
    // on platform preview hosts via ?tenant=<slug>.
    if (!USE_MOCKS) {
      throw new ApiError({
        status: 400,
        code: 'TENANT_NOT_RESOLVED',
        message: 'This address is not a workspace. Open <workspace>.tenantos.local.',
      });
    }
  }

  const mockSession = options.session || (slug ? { email: options.email } : null);
  const tryMock = async () => {
    if (!allowMock) return MOCK_MISS;
    const mockSlug = slug || 'demo';
    return runMock({
      method: methodUpper,
      path,
      body,
      query,
      tenantSlug: mockSlug,
      session: mockSession,
    });
  };

  if (USE_MOCKS && allowMock) {
    const mocked = await tryMock();
    if (mocked !== MOCK_MISS) return mocked;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });

  const token = tokenStore.get(slug);
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${cleanPath}`, {
      method: methodUpper,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(slug ? { 'X-Tenant-Slug': slug } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'include',
      signal: controller.signal,
    });
  } catch (error) {
    const fallback = await tryMock();
    if (fallback !== MOCK_MISS) return fallback;
    if (error?.name === 'AbortError') {
      throw new ApiError({ status: 0, code: 'TIMEOUT', message: 'The server took too long to answer.' });
    }
    throw normalizeError(null, 0);
  } finally {
    clearTimeout(timeout);
  }

  const payload = await readBody(response);

  if (response.ok) {
    return unwrap(payload);
  }

  if ((response.status === 404 || response.status === 501) && allowMock) {
    const fallback = await tryMock();
    if (fallback !== MOCK_MISS) return fallback;
  }

  const error = normalizeError(payload, response.status);
  if (error.isUnauthorized && typeof window !== 'undefined') {
    tokenStore.clear(slug);
    window.dispatchEvent(new CustomEvent('tenantos:unauthorized', { detail: { tenantSlug: slug } }));
  }
  throw error;
}

export const api = {
  get: (path, options) => apiRequest('GET', path, options),
  post: (path, body, options) => apiRequest('POST', path, { ...options, body }),
  put: (path, body, options) => apiRequest('PUT', path, { ...options, body }),
  patch: (path, body, options) => apiRequest('PATCH', path, { ...options, body }),
  delete: (path, options) => apiRequest('DELETE', path, options),
};

export { MOCK_MISS, hasMock };
