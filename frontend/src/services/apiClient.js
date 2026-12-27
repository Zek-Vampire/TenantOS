/**
 * Centralized HTTP client for the TenantOS API.
 *
 * Mode rules:
 *  - LIVE: a request answered by the real backend.
 *  - DEMO: a request answered by an explicitly enabled local mock
 *    (VITE_USE_MOCKS=true, and in a production build only with
 *    VITE_ENABLE_DEMO_TOOLS=true, as used by the screenshot/preview build).
 *  - PENDING: an operation without a confirmed backend route or mock handler.
 *
 * Live routes always try the backend first, except an explicit `mockOnly` call
 * (used for isolated demo tenant verification). Pending routes prefer the mock
 * in demo mode. A missing-route response (404 NOT_FOUND or 501) may fall back
 * to a mock only for eligible non-sensitive GET operations in demo mode.
 * Auth, tenant verification, mutations, domain errors, timeouts and network
 * failures never become mock success.
 *
 * Tenant selection uses the Host header only. Requests are built from a
 * validated tenant slug and the configured, trusted API base template. The
 * frontend does not send X-Tenant-Slug or a Host override.
 */
import { ApiError, cancelledError, normalizeError } from './apiError.js';
import { MOCK_MISS, runMock } from './mock/mockHandlers.js';
import { refreshResponse } from '../features/auth/services/authContract.js';
import { tokenStore, restoreSuppressed } from './tokenStore.js';
import {
  endpoints,
  isAuthLoginPath,
  isAuthPath,
  isLiveEndpoint as defaultIsLiveEndpoint,
  isMockFallbackEligible,
} from './endpoints.js';
import {
  BASE_DOMAIN,
  DEV_HOST_FALLBACK_ENABLED,
  isReservedSlug,
  isValidSlug,
} from '../utils/hostname.js';

// {tenant} is replaced with the validated slug, so the Host header matches.
const DEFAULT_API_BASE_URL = `http://{tenant}.${BASE_DOMAIN}:5000/api/v1`;

export const API_BASE_URL_TEMPLATE = String(
  import.meta.env.VITE_API_BASE_URL || DEFAULT_API_BASE_URL
)
  .trim()
  .replace(/\/+$/, '');

/**
 * In a production build, demo mocks require the explicit local preview flag.
 * A stray VITE_USE_MOCKS=true can never silently enable demo mode in production.
 */
export function resolveMockMode({ envUseMocks = false, production = false, demoTools = false } = {}) {
  if (!envUseMocks) return false;
  if (production && !demoTools) return false;
  return true;
}

export const USE_MOCKS = resolveMockMode({
  envUseMocks: String(import.meta.env.VITE_USE_MOCKS ?? 'false').toLowerCase() === 'true',
  production: Boolean(import.meta.env.PROD),
  demoTools: String(import.meta.env.VITE_ENABLE_DEMO_TOOLS ?? 'false').toLowerCase() === 'true',
});

/* ---------- URL construction ---------- */

function invalidConfiguration(code, message) {
  return new ApiError({ status: 500, code, message });
}

export function validateTenantSlug(slug) {
  if (typeof slug !== 'string' || !isValidSlug(slug) || isReservedSlug(slug)) {
    throw new ApiError({
      status: 400,
      code: 'INVALID_TENANT_SLUG',
      message: 'This address is not a valid workspace.',
    });
  }
  return slug;
}

function isTrustedHostname(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (host === BASE_DOMAIN || host.endsWith(`.${BASE_DOMAIN}`)) return true;
  if (host === 'localhost' || host === '127.0.0.1') return true;
  return false;
}

/**
 * Builds a safe API base URL from the configured template.
 * Accepts a same-origin relative path (dev proxy, e.g. /api/v1) or an absolute
 * http(s) URL on a trusted workspace host. Rejects credentials, protocol-
 * relative URLs, non-http protocols, unexpected origins and invalid slugs.
 */
export function buildApiBaseUrl(slug, template = API_BASE_URL_TEMPLATE) {
  const raw = String(template || '')
    .trim()
    .replace(/\/+$/, '');
  if (!raw || /[\\\s]/.test(raw)) throw invalidConfiguration('INVALID_API_CONFIGURATION', 'The API address is not configured.');
  if (raw.startsWith('//') || raw.includes('\\') || /\s/.test(raw)) {
    throw invalidConfiguration('INVALID_API_CONFIGURATION', 'The API address is not valid.');
  }

  const hasTemplate = raw.includes('{tenant}');
  let resolved = raw;
  let safeSlug = null;
  if (hasTemplate) {
    safeSlug = validateTenantSlug(slug);
    resolved = raw.replaceAll('{tenant}', encodeURIComponent(safeSlug));
  }
  if (resolved.includes('{tenant}')) {
    throw invalidConfiguration('INVALID_API_CONFIGURATION', 'The API address is not valid.');
  }

  // Same-origin relative path for the local Vite proxy.
  if (resolved.startsWith('/')) {
    if (resolved.startsWith('//') || /[?#]/.test(resolved)) {
      throw invalidConfiguration('INVALID_API_CONFIGURATION', 'The API address is not valid.');
    }
    return resolved;
  }

  let url;
  try {
    url = new URL(resolved);
  } catch {
    throw invalidConfiguration('INVALID_API_CONFIGURATION', 'The API address is not valid.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw invalidConfiguration('INVALID_API_CONFIGURATION', 'The API address must use http or https.');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw invalidConfiguration('INVALID_API_CONFIGURATION', 'The API address is not valid.');
  }
  if (!isTrustedHostname(url.hostname)) {
    throw new ApiError({
      status: 400,
      code: 'UNTRUSTED_API_ORIGIN',
      message: 'The API origin is not a trusted workspace origin.',
    });
  }
  if (safeSlug && url.hostname.split('.')[0] !== safeSlug) {
    throw new ApiError({
      status: 400,
      code: 'UNTRUSTED_API_ORIGIN',
      message: 'The API origin does not match the workspace.',
    });
  }
  return resolved;
}

/** Builds the API base for this tenant from the configured template. */
export function getApiBaseUrl(slug) {
  return buildApiBaseUrl(slug, API_BASE_URL_TEMPLATE);
}

function validatePath(path, baseUrl) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
    throw new ApiError({
      status: 400,
      code: 'INVALID_REQUEST_PATH',
      message: 'The request path is not valid.',
    });
  }
  if (/[\s\\#]/.test(path) || path.includes('://')) {
    throw new ApiError({
      status: 400,
      code: 'INVALID_REQUEST_PATH',
      message: 'The request path is not valid.',
    });
  }
  const pathOnly = path.split('?')[0];
  let basePath = baseUrl;
  if (/^https?:\/\//i.test(baseUrl)) {
    try {
      basePath = new URL(baseUrl).pathname;
    } catch {
      basePath = '';
    }
  }
  const basePrefix = basePath.replace(/\/+$/, '');
  if (basePrefix.endsWith('/api/v1') && pathOnly.startsWith('/api/v1/')) {
    throw new ApiError({
      status: 400,
      code: 'INVALID_REQUEST_PATH',
      message: 'The request path repeats the API prefix.',
    });
  }
  return path;
}

/* ---------- Payload sanitization ---------- */

const SENSITIVE_KEYS = new Set([
  'tenantId',
  'tenant_id',
  'tenantid',
  'tenantSlug',
  'tenant_slug',
  'tenantslug',
  'internalTenantId',
  'internal_tenant_id',
  'databaseName',
  'database_name',
  'databasename',
  'dbName',
  'db_name',
  'dbname',
  'database',
  'databaseUri',
  'database_uri',
  'connectionString',
  'connection_string',
  'mongoUri',
  'mongo_uri',
]);

/**
 * Deep copy of a request payload with tenant identity and database metadata
 * removed. These values are server-owned and must never travel from the browser.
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

/* ---------- Tenant-scoped source tracking ---------- */

export function createApiSources() {
  const listeners = new Set();
  const entries = new Map();
  let snapshot = [];

  function emit() {
    snapshot = Array.from(entries.values());
    listeners.forEach((listener) => listener());
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return snapshot;
    },
    record(tenantSlug, method, path, source) {
      const slug = tenantSlug || 'demo';
      const clean = String(path).split('?')[0];
      const key = `${slug}|${method} ${clean}`;
      entries.set(key, { tenantSlug: slug, method, path: clean, source, at: Date.now() });
      emit();
    },
    clearTenant(tenantSlug) {
      const slug = tenantSlug || 'demo';
      let changed = false;
      for (const [key, entry] of entries) {
        if (entry.tenantSlug === slug) {
          entries.delete(key);
          changed = true;
        }
      }
      if (changed) emit();
    },
    clear() {
      if (entries.size) {
        entries.clear();
        emit();
      }
    },
  };
}

const defaultSources = createApiSources();

export const apiSources = {
  subscribe: defaultSources.subscribe,
  getSnapshot: defaultSources.getSnapshot,
  clearTenant: defaultSources.clearTenant,
  clear: defaultSources.clear,
};

/* ---------- Auth failure handler (Phase 3A/3B integration point) ---------- */

let authFailureHandler = null;
const lastUnauthorized = new Map();

/**
 * Registers one centralized handler for session 401 failures. The default
 * handler dispatches the `tenantos:unauthorized` browser event. Returns an
 * unregister function.
 */
export function setAuthFailureHandler(handler) {
  authFailureHandler = typeof handler === 'function' ? handler : null;
  return () => {
    if (authFailureHandler === handler) authFailureHandler = null;
  };
}

function notifyUnauthorized({ tenantSlug, sessionGeneration = null, error }) {
  const slug = tenantSlug || '';
  if (sessionGeneration !== null) {
    if (lastUnauthorized.get(slug) === sessionGeneration) return;
    lastUnauthorized.set(slug, sessionGeneration);
  }
  const detail = {
    tenantSlug: slug,
    code: error?.code || 'UNAUTHORIZED',
    status: error?.status ?? 401,
    sessionGeneration,
  };
  if (authFailureHandler) {
    authFailureHandler(detail);
    return;
  }
  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('tenantos:unauthorized', { detail }));
  }
}

/* ---------- Response helpers ---------- */

export function withQuery(path, query) {
  if (!query) return path;
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item !== undefined && item !== null && item !== '') params.append(key, String(item));
      });
      return;
    }
    params.append(key, String(value));
  });
  const qs = params.toString();
  if (!qs) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${qs}`;
}

/** Unwraps the confirmed `{ success: true, data }` envelope (and legacy `{ data, error }`). */
export function unwrapResponse(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  if ('error' in payload && 'data' in payload) return payload.data;
  if (payload.success === true && 'data' in payload) return payload.data;
  return payload;
}

async function readBody(response) {
  const text = await response.text();
  if (!text || !text.trim()) return { value: null, malformed: false };
  try {
    return { value: JSON.parse(text), malformed: false };
  } catch {
    return { value: null, malformed: true };
  }
}

/* ---------- Client factory ---------- */

export function createApiClient(options = {}) {
  const useMocks = options.useMocks ?? USE_MOCKS;
  const baseUrlTemplate = options.baseUrlTemplate ?? API_BASE_URL_TEMPLATE;
  const mockRunner = options.mockRunner ?? runMock;
  const liveEndpointMatcher = options.isLiveEndpoint ?? defaultIsLiveEndpoint;
  const sources = options.sources ?? defaultSources;
  const tokens = options.tokenStore ?? tokenStore;
  const fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
  const authOptIn = options.liveAuth ?? (import.meta.env.VITE_ENABLE_LIVE_AUTH === 'true' && !USE_MOCKS);
  const explicitBase = options.baseUrlTemplate ?? import.meta.env.VITE_API_BASE_URL;

  function canUseLiveAuth(slug) {
    if (authOptIn !== true || useMocks || !explicitBase?.trim() || !slug) return false;
    try {
      const base = buildApiBaseUrl(slug, baseUrlTemplate);
      if (base === '/api/v1') {
        const { hostname, protocol } = window.location;
        return (hostname === slug + '.' + BASE_DOMAIN && protocol === 'https:') ||
          (hostname === slug + '.localhost' && import.meta.env.DEV);
      }
      const url = new URL(base);
      return url.protocol === 'https:' && url.hostname === slug + '.' + BASE_DOMAIN &&
        url.pathname === '/api/v1';
    } catch {
      return false;
    }
  }

  // Only the verified provider may start a cookie-only cold restore.
  // Other callers must already belong to a refreshable session.
  const flights = new Map();

  function cancelRefresh(slug) {
    const flight = flights.get(slug);
    flights.delete(slug);
    flight?.controller.abort();
  }

  function refreshSession(slug, restoring = false) {
    if (!canUseLiveAuth(slug) || restoreSuppressed(slug) ||
        (!restoring && tokens.deadline(slug) === null)) {
      return Promise.reject(new ApiError({ status: 401, code: 'UNAUTHORIZED' }));
    }
    const generation = tokens.getGeneration(slug);
    const existing = flights.get(slug);
    if (existing?.generation === generation) return existing.promise;
    cancelRefresh(slug);
    const controller = new AbortController();
    const flight = { generation, controller };
    flights.set(slug, flight);
    async function performRefresh() {
      if (controller.signal.aborted) throw cancelledError('live');
      if (tokens.getGeneration(slug) !== generation) throw cancelledError('live');
      if (restoreSuppressed(slug)) {
        throw new ApiError({ status: 401, code: 'UNAUTHORIZED', source: 'live', retryable: false });
      }
      const response = await request('POST', endpoints.auth.refresh, {
        body: {}, raw: true, tenantSlug: slug, signal: controller.signal,
      });
      const replacement = refreshResponse(response);
      if (controller.signal.aborted || !tokens.rotate(slug, generation, replacement)) {
        throw cancelledError('live');
      }
      return replacement;
    }
    flight.promise = (async () => {
      // Cross-tab coordination is best-effort and same-origin only. Web Locks
      // serializes refresh attempts across tabs without transferring tokens;
      // each tab still makes its own approved request after it acquires the lock.
      if (typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function') {
        return navigator.locks.request(
          `tenantos:refresh:${slug}`,
          { signal: controller.signal },
          async () => {
            if (controller.signal.aborted) throw cancelledError('live');
            if (tokens.getGeneration(slug) !== generation) throw cancelledError('live');
            if (restoreSuppressed(slug)) {
              throw new ApiError({ status: 401, code: 'UNAUTHORIZED', source: 'live', retryable: false });
            }
            return performRefresh();
          }
        );
      }
      // Conservative fallback: no cross-tab coordination is available.
      if (controller.signal.aborted) throw cancelledError('live');
      if (tokens.getGeneration(slug) !== generation) throw cancelledError('live');
      if (restoreSuppressed(slug)) {
        throw new ApiError({ status: 401, code: 'UNAUTHORIZED', source: 'live', retryable: false });
      }
      return performRefresh();
    })().catch(error => {
      if (!restoring && !controller.signal.aborted && tokens.getGeneration(slug) === generation) {
        notifyUnauthorized({ tenantSlug: slug, sessionGeneration: generation, error });
        if (tokens.getGeneration(slug) === generation) tokens.clear(slug);
      }
      throw error;
    }).finally(() => {
      if (flights.get(slug) === flight) flights.delete(slug);
    });
    return flight.promise;
  }

  const mockTimeout = options.timeoutMs ?? (useMocks ? 3_000 : 12_000);

  async function tryMock(payload) {
    try {
      return await mockRunner(payload);
    } catch (error) {
      if (error instanceof ApiError && !error.source) error.source = 'mock';
      throw error;
    }
  }

  async function request(
    method,
    path,
    { body, query, tenantSlug, raw = false, mockOnly = false, signal, timeoutMs, allowRefresh = true } = {}
  ) {
    if (signal?.aborted) throw cancelledError(useMocks ? 'mock' : 'live');
    const hasSlug = tenantSlug !== undefined && tenantSlug !== null;
    const slug = hasSlug ? validateTenantSlug(tenantSlug) : null;

    if (!slug && !useMocks) {
      throw new ApiError({
        status: 400,
        code: 'TENANT_NOT_RESOLVED',
        message: `This address is not a workspace. Open <workspace>.${
          DEV_HOST_FALLBACK_ENABLED ? 'localhost' : BASE_DOMAIN
        }.`,
      });
    }

    const cleanPath = validatePath(path, baseUrlTemplate);
    const liveRoute = Boolean(liveEndpointMatcher(method, cleanPath));
    const mockSlug = slug || 'demo';
    const sourceSlug = slug || 'demo';
    const wrapMock = (mocked) =>
      raw ? { status: 200, payload: { success: true, data: mocked } } : mocked;
    const cleanBody = body === undefined ? undefined : sanitizePayload(body);

    // Explicit demo behavior is selected before any network call. Demo auth
    // operations never try the live API, even if a route becomes live later.
    if (mockOnly && !useMocks) {
      throw new ApiError({ status: 501, code: 'DEMO_ONLY', message: 'Available in demo mode only.' });
    }
    if (useMocks && (mockOnly || !liveRoute || isAuthPath(cleanPath))) {
      const mocked = await tryMock({
        method,
        path: cleanPath,
        body,
        query,
        tenantSlug: mockSlug,
      });
      if (signal?.aborted) throw cancelledError('mock');
      if (mocked !== MOCK_MISS) {
        sources.record(sourceSlug, method, cleanPath, 'mock');
        return wrapMock(mocked);
      }
      if (mockOnly || isAuthPath(cleanPath)) {
        throw new ApiError({
          status: 404,
          code: 'NOT_FOUND',
          message: 'Mock route not found.',
          source: 'mock',
        });
      }
    }

    // Pending authentication routes are never called speculatively in live
    // mode. They return a safe pending state before any network request.
    const authRequest = isAuthPath(cleanPath);
    const loginRequest = isAuthLoginPath(cleanPath);
    const authPath = cleanPath.split('?')[0].replace(/\/$/, '');
    const refreshRequest = authPath === endpoints.auth.refresh;
    const logoutRequest = authPath === endpoints.auth.logout;
    if (authRequest && (!liveRoute || !defaultIsLiveEndpoint(method, cleanPath) || !canUseLiveAuth(slug))) {
      throw new ApiError({
        status: 501,
        code: 'AUTH_UNAVAILABLE',
        message: 'Authentication is not available for this environment yet.',
        retryable: false,
        source: 'live',
      });
    }

    if (options.confirmedOnly && !liveRoute) {
      throw new ApiError({
        status: 501, code: 'INTEGRATION_PENDING', retryable: false,
        message: 'This feature is awaiting server integration.',
      });
    }

    const baseUrl = buildApiBaseUrl(slug, baseUrlTemplate);
    const url = `${baseUrl}${withQuery(cleanPath, query)}`;
    const token = tokens.get(slug);
    const profile = method === 'GET' && authPath === endpoints.auth.me;
    const renewable = profile && allowRefresh && tokens.deadline?.(slug) != null &&
      liveEndpointMatcher('POST', endpoints.auth.refresh);
    const revision = tokens.revision?.(slug);
    const generation = tokens.getGeneration?.(slug);

    async function renewAndRetry() {
      if (generation !== tokens.getGeneration(slug)) throw cancelledError('live');
      // Another caller may have completed the rotation while this GET was in flight.
      if (tokens.revision(slug) === revision) await refreshSession(slug);
      if (signal?.aborted || generation !== tokens.getGeneration(slug)) throw cancelledError('live');
      return request(method, cleanPath, { tenantSlug: slug, raw, query, signal, timeoutMs, allowRefresh: false });
    }

    if (renewable && !token) return renewAndRetry();
    if (authRequest && !loginRequest && !refreshRequest && !token) {
      throw new ApiError({ status: 401, code: 'UNAUTHORIZED', source: 'live', retryable: false });
    }
    const controller = new AbortController();
    let timedOut = false;
    let callerAborted = false;
    const limit = timeoutMs ?? mockTimeout;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, limit);

    const onCallerAbort = () => {
      callerAborted = true;
      controller.abort();
    };

    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        throw cancelledError('live');
      }
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }

    const requestGeneration = generation ?? null;
    let response;
    let parsed;
    try {
      response = await fetchImpl(url, {
        method,
        headers: {
          Accept: 'application/json',
          ...(cleanBody !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(token && !loginRequest && !refreshRequest ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: refreshRequest ? '{}' : logoutRequest ? undefined : loginRequest
          ? JSON.stringify({ email: body?.email, password: body?.password })
          : cleanBody !== undefined ? JSON.stringify(cleanBody) : undefined,
        credentials: loginRequest || refreshRequest || logoutRequest ? 'include' : 'omit',
        ...(authRequest ? { redirect: 'error', cache: 'no-store' } : {}),
        signal: controller.signal,
      });
      parsed = await readBody(response);
    } catch (error) {
      if (timedOut && !callerAborted) {
        throw new ApiError({
          status: 0,
          code: 'TIMEOUT',
          message: 'The server took too long to answer.',
          source: 'live',
        });
      }
      if (callerAborted || signal?.aborted || error?.name === 'AbortError') {
        throw cancelledError('live');
      }
      // Network failure: never replaced by mock data.
      throw normalizeError(null, 0, { source: 'live' });
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onCallerAbort);
    }

    if (callerAborted || signal?.aborted) throw cancelledError('live');
    const sessionChanged = () =>
      tokens.get(slug) !== token ||
      (requestGeneration !== null && tokens.getGeneration(slug) !== requestGeneration);

    // Auth errors can carry private diagnostics. Keep only a public code and HTTP status.
    function responseError(payload) {
      if (!authRequest) return normalizeError(payload, response.status, { source: 'live' });
      const code = payload?.error?.code;
      const publicCode = ['AUTH_INVALID_CREDENTIALS', 'INVALID_CREDENTIALS', 'UNAUTHORIZED',
        'AUTH_USER_INACTIVE', 'TENANT_INACTIVE', 'TENANT_NOT_FOUND', 'FORBIDDEN',
        'AUTH_CONFIGURATION_ERROR', 'RATE_LIMITED'].includes(code) ? code : undefined;
      return normalizeError({ error: { code: publicCode } }, response.status, { source: 'live' });
    }

    if (response.ok) {
      if (refreshRequest && generation !== tokens.getGeneration(slug)) throw cancelledError('live');
      if (!logoutRequest && !refreshRequest && (token || authRequest) && sessionChanged()) {
        if (renewable && generation === tokens.getGeneration(slug)) return renewAndRetry();
        throw cancelledError('live');
      }
      if (parsed.malformed) {
        throw new ApiError({
          status: response.status,
          code: 'INVALID_RESPONSE',
          message: 'The server returned a response that is not valid JSON.',
          source: 'live',
        });
      }
      const payload = parsed.value;
      // HTTP 200 with an explicit failure envelope is still a failure.
      if (payload && typeof payload === 'object' && !Array.isArray(payload) && payload.success === false) {
        throw responseError(payload);
      }
      if (!logoutRequest) sources.record(sourceSlug, method, cleanPath, 'live');
      return raw ? { status: response.status, payload } : unwrapResponse(payload);
    }

    const error = responseError(parsed.malformed ? null : parsed.value);

    if (response.status === 429) {
      const header = response.headers?.get?.('Retry-After')?.trim();
      const retryAt = /^\d+$/.test(header) ? Date.now() + Number(header) * 1000 : Date.parse(header);
      if (Number.isSafeInteger(retryAt) && retryAt > Date.now()) error.retryAt = retryAt;
    }

    // Only a generic missing-route response may use a pending mock, and only
    // for eligible non-sensitive GET operations in explicit demo mode.
    if (
      useMocks &&
      !mockOnly &&
      isMockFallbackEligible({
        method,
        path: cleanPath,
        status: response.status,
        code: error.code,
      })
    ) {
      const fallback = await tryMock({
        method,
        path: cleanPath,
        body,
        query,
        tenantSlug: mockSlug,
      });
      if (fallback !== MOCK_MISS) {
        sources.record(sourceSlug, method, cleanPath, 'mock');
        return wrapMock(fallback);
      }
    }

    // 401 session handling. A failed login stays a login failure. 403 never
    // signs out. A stale response from an older session/tenant is ignored.
    if (response.status === 401 && renewable && generation === tokens.getGeneration(slug)) {
      return renewAndRetry();
    }
    if (response.status === 401 && !loginRequest && !refreshRequest && !logoutRequest && !sessionChanged()) {
      // The provider must see the request generation before cleanup advances it.
      try {
        notifyUnauthorized({
          tenantSlug: slug,
          sessionGeneration: requestGeneration,
          error,
        });
      } finally {
        if (token && !sessionChanged()) tokens.clear(slug);
      }
    }

    throw error;
  }

  return {
    request,
    canUseLiveAuth,
    refreshSession,
    cancelRefresh,
    get: (path, requestOptions) => request('GET', path, requestOptions),
    post: (path, body, requestOptions) => request('POST', path, { ...requestOptions, body }),
    put: (path, body, requestOptions) => request('PUT', path, { ...requestOptions, body }),
    patch: (path, body, requestOptions) => request('PATCH', path, { ...requestOptions, body }),
    delete: (path, requestOptions) => request('DELETE', path, requestOptions),
  };
}

const defaultClient = createApiClient();

export const api = defaultClient;

// Feature modules can use approved HTTP operations or their explicit demo handlers.
export const featureApi = createApiClient({ confirmedOnly: true });
