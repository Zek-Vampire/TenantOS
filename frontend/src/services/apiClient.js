/**
 * HTTP client for the TenantOS API with per-endpoint hybrid routing.
 *
 * - The API is called on the tenant hostname. The backend resolves the tenant
 *   from the Host header; X-Tenant-Slug is only a request hint.
 * - Live backend routes always go to the API first.
 * - Pending routes use the local mock first when VITE_USE_MOCKS=true.
 * - A live route that answers 404 NOT_FOUND or 501 (route missing) falls back
 *   to a mock only when VITE_USE_MOCKS=true. Domain errors such as
 *   404 TENANT_NOT_FOUND, 403 TENANT_INACTIVE or connection failures in live
 *   mode are never replaced by a mock.
 * - Copies of tenant identity (tenantId, databaseName) are stripped from every
 *   outgoing payload. The backend derives the tenant from the Host header.
 * - Records whether each path answered live or from a mock, for the UI badge.
 */
import { ApiError, normalizeError } from './apiError.js';
import { MOCK_MISS, runMock } from './mock/mockHandlers.js';
import { tokenStore } from './tokenStore.js';
import { isLiveEndpoint } from './endpoints.js';
import { BASE_DOMAIN, DEV_HOST_FALLBACK_ENABLED } from '../utils/hostname.js';

// {tenant} is replaced with the resolved slug, so the Host header matches.
const DEFAULT_API_BASE_URL = `http://{tenant}.${BASE_DOMAIN}:5000/api/v1`;

export const API_BASE_URL_TEMPLATE = (
  import.meta.env.VITE_API_BASE_URL || DEFAULT_API_BASE_URL
).replace(/\/$/, '');
export const USE_MOCKS = String(import.meta.env.VITE_USE_MOCKS ?? 'false').toLowerCase() === 'true';

/** Builds the API origin for this tenant. Supports an explicit non-template URL too. */
export function getApiBaseUrl(slug) {
  if (API_BASE_URL_TEMPLATE.includes('{tenant}')) {
    return API_BASE_URL_TEMPLATE.replaceAll('{tenant}', slug || '');
  }
  return API_BASE_URL_TEMPLATE;
}

// Local mock mode should not wait long for an absent Express server.
const REQUEST_TIMEOUT_MS = USE_MOCKS ? 3_000 : 12_000;

const SENSITIVE_KEYS = new Set([
  'tenantId',
  'tenant_id',
  'tenantid',
  'databaseName',
  'database_name',
  'databasename',
  'dbName',
  'db_name',
]);

/**
 * Deep copy of a request payload with tenant identity fields removed.
 * These values are server-owned and must never travel from the browser.
 */
export function sanitizePayload(value) {
  if (Array.isArray(value)) return value.map(sanitizePayload);
  if (!value || typeof value !== 'object') return value;
  return Object.entries(value).reduce((acc, [key, entry]) => {
    if (SENSITIVE_KEYS.has(key)) return acc;
    acc[key] = sanitizePayload(entry);
    return acc;
  }, {});
}

/* ---------- Source tracking (live vs mocked) ---------- */

const listeners = new Set();
const sources = new Map();
let snapshot = [];

function emit() {
  snapshot = Array.from(sources.values());
  listeners.forEach((listener) => listener());
}

function recordSource(method, path, source) {
  const key = `${method} ${String(path).split('?')[0]}`;
  sources.set(key, { method, path, source, at: Date.now() });
  emit();
}

export const apiSources = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot() {
    return snapshot;
  },
};

/** ?tenant=<slug> lets the app run on preview hosts without wildcard DNS. */
function currentSlug(slug) {
  return slug || null;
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
      message: `This address is not a workspace. Open <workspace>.${
        DEV_HOST_FALLBACK_ENABLED ? 'localhost' : BASE_DOMAIN
      }.`,
    });
  }

  const live = isLiveEndpoint(method, path);
  const tryMock = () => runMock({ method, path, body, query, tenantSlug: slug || 'demo' });
  const cleanBody = body === undefined ? undefined : sanitizePayload(body);

  // Pending routes prefer the mock. Live routes always try the server first.
  if (USE_MOCKS && !live) {
    const mocked = await tryMock();
    if (mocked !== MOCK_MISS) {
      recordSource(method, path, 'mock');
      return mocked;
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const token = tokenStore.get(slug);

  let response;
  try {
    response = await fetch(`${getApiBaseUrl(slug)}${withQuery(path, query)}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(cleanBody ? { 'Content-Type': 'application/json' } : {}),
        ...(slug ? { 'X-Tenant-Slug': slug } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: cleanBody ? JSON.stringify(cleanBody) : undefined,
      credentials: 'include',
      signal: controller.signal,
    });
  } catch (error) {
    if (USE_MOCKS) {
      const fallback = await tryMock();
      if (fallback !== MOCK_MISS) {
        recordSource(method, path, 'mock');
        return fallback;
      }
    }
    if (error?.name === 'AbortError') {
      throw new ApiError({ status: 0, code: 'TIMEOUT', message: 'The server took too long to answer.' });
    }
    throw normalizeError(null, 0);
  } finally {
    clearTimeout(timeout);
  }

  const payload = await readBody(response);

  if (response.ok) {
    recordSource(method, path, 'live');
    return unwrap(payload);
  }

  const error = normalizeError(payload, response.status);

  // Only a missing route may use a pending mock. Domain errors stay real.
  const routeMissing =
    response.status === 501 || (response.status === 404 && error.code === 'NOT_FOUND');
  // A dev proxy with no API process answers 500/502/503/504. Mock mode treats
  // that like a connection failure, which is the same as an unreachable API.
  const mockTransportFailure =
    USE_MOCKS && [500, 502, 503, 504].includes(response.status);
  if (USE_MOCKS && (routeMissing || mockTransportFailure)) {
    const fallback = await tryMock();
    if (fallback !== MOCK_MISS) {
      recordSource(method, path, 'mock');
      return fallback;
    }
  }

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
