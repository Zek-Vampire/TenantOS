/**
 * HTTP client for the TenantOS API.
 *
 * - The backend resolves the tenant from the Host header. The slug is also
 *   sent as X-Tenant-Slug.
 * - Adds the bearer token for the current tenant slug.
 * - Parses the { success: false, error: { code, message, details } } envelope.
 * - With VITE_USE_MOCKS=true, a mock answer is used when one exists. With a
 *   real server, a 404/501 or a network error also falls back to the mock
 *   (Week 2-4 routes that are not live yet).
 */
import { ApiError, normalizeError } from './apiError.js';
import { MOCK_MISS, runMock } from './mock/mockHandlers.js';
import { tokenStore } from './tokenStore.js';

const DEFAULT_API_BASE_URL = 'http://api.tenantos.local:5000/api/v1';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || DEFAULT_API_BASE_URL).replace(/\/$/, '');
export const USE_MOCKS = String(import.meta.env.VITE_USE_MOCKS ?? 'false').toLowerCase() === 'true';

const REQUEST_TIMEOUT_MS = 12_000;

/** ?tenant=<slug> lets the app run on preview hosts without wildcard DNS. */
function currentSlug(slug) {
  return slug || new URLSearchParams(window.location.search).get('tenant');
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

/** Accepts both envelopes the backend may use: { success, data } and { data, error }. */
function unwrap(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  if ('error' in payload && 'data' in payload) return payload.data;
  if (payload.success === true && 'data' in payload) return payload.data;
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
 * @param {{body?: any, query?: object, tenantSlug?: string}} [options]
 */
async function request(method, path, { body, query, tenantSlug } = {}) {
  const slug = currentSlug(tenantSlug);

  if (!slug && !USE_MOCKS) {
    throw new ApiError({
      status: 400,
      code: 'TENANT_NOT_RESOLVED',
      message: 'This address is not a workspace. Open <workspace>.tenantos.local.',
    });
  }

  const tryMock = () => runMock({ method, path, body, query, tenantSlug: slug || 'demo' });

  if (USE_MOCKS) {
    const mocked = await tryMock();
    if (mocked !== MOCK_MISS) return mocked;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const token = tokenStore.get(slug);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${withQuery(path, query)}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(slug ? { 'X-Tenant-Slug': slug } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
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

  if (response.ok) return unwrap(payload);

  if (response.status === 404 || response.status === 501) {
    const fallback = await tryMock();
    if (fallback !== MOCK_MISS) return fallback;
  }

  const error = normalizeError(payload, response.status);
  if (error.isUnauthorized) {
    tokenStore.clear(slug);
    window.dispatchEvent(new CustomEvent('tenantos:unauthorized', { detail: { tenantSlug: slug } }));
  }
  throw error;
}

export const api = {
  get: (path, options) => request('GET', path, options),
  post: (path, body, options) => request('POST', path, { ...options, body }),
  put: (path, body, options) => request('PUT', path, { ...options, body }),
  patch: (path, body, options) => request('PATCH', path, { ...options, body }),
  delete: (path, options) => request('DELETE', path, options),
};
