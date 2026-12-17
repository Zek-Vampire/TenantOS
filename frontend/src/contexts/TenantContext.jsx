import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, apiSources, USE_MOCKS } from '../services/apiClient.js';
import { endpoints } from '../services/endpoints.js';
import { BASE_DOMAIN, resolveTenantHost, tenantHostFor } from '../utils/hostname.js';
import { useThemeContext } from './ThemeContext.jsx';

const TenantContext = createContext(null);

const ADDRESS_ERROR_CODES = new Set([
  'TENANT_REQUIRED',
  'TENANT_NOT_RESOLVED',
  'INVALID_HOSTNAME',
  'RESERVED_SUBDOMAIN',
  'UNSUPPORTED_DOMAIN',
  'MISSING_HOSTNAME',
  'INVALID_TENANT_SLUG',
]);

/** Maps API and hostname failures to controlled Week 1 UI states. */
function mapTenantError(error) {
  const code = error?.code || 'UNKNOWN_ERROR';
  const status = error?.status ?? 0;
  const message = error?.message || '';

  if (code === 'TENANT_NOT_FOUND') {
    return { kind: 'not_found', code, status, message: message || 'Tenant not found' };
  }
  if (code === 'TENANT_INACTIVE' || status === 403) {
    return { kind: 'unavailable', code, status, message: message || 'Tenant is not active' };
  }
  if (ADDRESS_ERROR_CODES.has(code)) {
    return { kind: 'invalid_address', code, status, message: message || 'This address is not a workspace.' };
  }
  if (code === 'INVALID_TENANT_RESPONSE') {
    return { kind: 'service_error', code, status, message: message || 'The server returned an invalid workspace record.' };
  }
  // A plain 404 NOT_FOUND means the route is missing, not that the tenant is unknown.
  if (status === 404 && code !== 'TENANT_NOT_FOUND') {
    return {
      kind: 'service_error',
      code: 'TENANT_ENDPOINT_MISSING',
      status,
      message: 'The workspace lookup endpoint is not available. Check the backend and try again.',
    };
  }
  if (status === 0 || code === 'TIMEOUT') {
    return {
      kind: 'service_error',
      code,
      status,
      message: message || 'Cannot reach the server. Check your connection and try again.',
    };
  }
  return { kind: 'service_error', code, status, message: message || 'Could not load the workspace.' };
}

export function TenantProvider({ children }) {
  const resolution = useMemo(
    () =>
      resolveTenantHost({
        hostname: window.location.hostname,
        search: window.location.search,
      }),
    []
  );

  const slug = resolution.slug;
  // The visible workspace host: the real hostname when the tenant came from
  // the host, else the canonical dev/production host for the resolved slug.
  const workspaceHost = useMemo(() => {
    if (resolution.host.type === 'tenant') return resolution.host.hostname;
    if (!slug) return null;
    return tenantHostFor(slug, { hostname: window.location.hostname });
  }, [resolution, slug]);
  // Keep ?tenant=<slug> on internal routes when the dev query fallback is used.
  const tenantSearch = resolution.devOverride && slug ? `?tenant=${encodeURIComponent(slug)}` : '';
  const hostError = useMemo(
    () =>
      resolution.host.type === 'invalid'
        ? {
            kind: 'invalid_address',
            code: resolution.host.code,
            status: 0,
            message: resolution.host.message,
          }
        : null,
    [resolution]
  );

  const { applyTenantPalette } = useThemeContext();
  const [tenant, setTenant] = useState(null);
  const [status, setStatus] = useState(hostError ? 'error' : slug ? 'loading' : 'root');
  const [error, setError] = useState(hostError);
  const [source, setSource] = useState(null);

  const loadTenant = useCallback(
    async ({ quiet = false } = {}) => {
      if (!slug) {
        setTenant(null);
        setSource(null);
        setError(hostError);
        setStatus(hostError ? 'error' : 'root');
        return null;
      }

      if (!quiet) setStatus((prev) => (prev === 'ready' ? prev : 'loading'));

      try {
        // Backend-verified identity. The Host header selects the tenant on the
        // server; the slug here is only the request context.
        const data = await api.get(endpoints.tenant.identity, { tenantSlug: slug });

        if (!data || typeof data !== 'object' || !data.slug || !data.name) {
          const invalid = new Error('The server returned an invalid workspace record.');
          invalid.code = 'INVALID_TENANT_RESPONSE';
          throw invalid;
        }
        if (data.status && data.status !== 'active') {
          const inactive = new Error('Tenant is not active');
          inactive.code = 'TENANT_INACTIVE';
          inactive.status = 403;
          throw inactive;
        }

        const sourceEntry = apiSources
          .getSnapshot()
          .find((entry) => entry.method === 'GET' && entry.path === endpoints.tenant.identity);

        const nextTenant = {
          id: data.id,
          slug: data.slug,
          name: data.name,
          status: data.status || 'active',
          // Optional fields stay null in live Week 1 mode. Branding is not
          // required to render the login shell.
          branding: data.branding || null,
          featureFlags: data.featureFlags || {},
          plan: data.plan || null,
        };

        setTenant(nextTenant);
        setSource(sourceEntry?.source || null);
        setError(null);
        setStatus('ready');
        return nextTenant;
      } catch (err) {
        setTenant(null);
        setSource(null);
        setError(mapTenantError(err));
        setStatus('error');
        return null;
      }
    },
    [slug, hostError]
  );

  useEffect(() => {
    loadTenant();
  }, [loadTenant]);

  useEffect(() => {
    applyTenantPalette(tenant?.branding);
    const name = tenant?.branding?.displayName || tenant?.name;
    if (name) document.title = `${name} · TenantOS`;
  }, [tenant, applyTenantPalette]);

  /** Optimistic branding update: repaint CSS variables, then merge state. */
  const updateBranding = useCallback(
    (branding) => {
      applyTenantPalette(branding);
      setTenant((prev) => (prev ? { ...prev, branding: { ...prev.branding, ...branding } } : prev));
    },
    [applyTenantPalette]
  );

  const value = useMemo(
    () => ({
      slug,
      baseDomain: BASE_DOMAIN,
      workspaceHost,
      tenantSearch,
      hostType: resolution.host.type,
      isDevOverride: resolution.devOverride,
      isSubdomainTenant: resolution.host.type === 'tenant',
      usingMocks: USE_MOCKS,
      source,
      tenant,
      featureFlags: tenant?.featureFlags || {},
      status,
      error,
      reloadTenant: loadTenant,
      updateBranding,
    }),
    [
      slug,
      resolution,
      workspaceHost,
      tenantSearch,
      tenant,
      source,
      status,
      error,
      loadTenant,
      updateBranding,
    ]
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useTenantContext() {
  const ctx = useContext(TenantContext);
  if (!ctx) throw new Error('useTenantContext must be used inside <TenantProvider>');
  return ctx;
}

export { TenantContext };
