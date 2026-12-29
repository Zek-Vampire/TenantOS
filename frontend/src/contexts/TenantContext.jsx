import { pageTitle } from '../utils/pageTitles.js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, apiSources, USE_MOCKS } from '../services/apiClient.js';
import { endpoints } from '../services/endpoints.js';
import { getDemoTenantConfig } from '../services/mock/mockDb.js';
import {
  BASE_DOMAIN,
  isLocalDevHostname,
  resolveTenantHost,
  tenantHostFor,
} from '../utils/hostname.js';
import { validateTenantIdentityResponse } from '../utils/tenantIdentity.js';
import { useThemeContext } from './ThemeContext.jsx';

const TenantContext = createContext(null);

const DEFAULT_WORKSPACE_CONFIG = Object.freeze({
  branding: null,
  featureFlags: {},
  plan: null,
  source: 'none',
});

function forbiddenError(message) {
  const error = new Error(message || 'This workspace is unavailable.');
  error.code = 'TENANT_INACTIVE';
  error.status = 403;
  return error;
}

function hostStateError(host) {
  if (host.type === 'invalid') {
    const title =
      host.code === 'INVALID_HOSTNAME' || host.code === 'RESERVED_SUBDOMAIN'
        ? 'Not a workspace address'
        : 'Not a workspace address';
    return {
      kind: 'invalid_address',
      code: host.code,
      status: 0,
      title,
      message: host.message || 'This address is not a workspace.',
      retryable: false,
    };
  }
  if (host.type === 'unsupported' && !isLocalDevHostname(host.hostname)) {
    return {
      kind: 'invalid_address',
      code: 'UNSUPPORTED_DOMAIN',
      status: 400,
      title: 'Unsupported domain',
      message: 'This domain is not supported for workspaces.',
      retryable: false,
    };
  }
  return null;
}

/** Maps API and hostname failures to controlled tenant error states. */
export function mapTenantError(error) {
  const code = error?.code || 'UNKNOWN_ERROR';
  const status = error?.status ?? 0;
  const message = error?.message || '';

  const make = (kind, title, fallback, retryable = false) => ({
    kind,
    code,
    status,
    title,
    message: message || fallback,
    retryable,
  });

  switch (code) {
    case 'TENANT_REQUIRED':
      return make('invalid_address', 'Choose a workspace', 'Open a workspace address to continue.');
    case 'INVALID_HOSTNAME':
      return make('invalid_address', 'Not a workspace address', 'This address is not a valid workspace address.');
    case 'UNSUPPORTED_DOMAIN':
      return make('invalid_address', 'Unsupported domain', 'This domain is not supported for workspaces.');
    case 'MISSING_HOSTNAME':
      return make('invalid_address', 'Hostname missing', 'The browser did not send a hostname.');
    case 'RESERVED_SUBDOMAIN':
      return make(
        'invalid_address',
        'Not a workspace address',
        'This subdomain is reserved and cannot be used as a workspace.'
      );
    case 'INVALID_TENANT_SLUG':
      return make('invalid_address', 'Not a workspace address', 'This address is not a workspace.');
    case 'TENANT_NOT_FOUND':
      return make('not_found', 'Workspace not found', 'Tenant not found');
    case 'TENANT_INACTIVE':
      return make('unavailable', 'Workspace unavailable', 'This workspace is inactive or suspended.');
    case 'TENANT_CONTAINER_UNAVAILABLE':
      return make(
        'service_error',
        'Workspace temporarily unavailable',
        'The workspace service is temporarily unavailable. Try again.',
        true
      );
    case 'TENANT_REPOSITORY_FAILURE':
      return make(
        'service_error',
        'Workspace lookup unavailable',
        'The workspace lookup service is unavailable. Try again.',
        true
      );
    case 'INVALID_TENANT_RESPONSE':
      return make(
        'service_error',
        'Invalid workspace response',
        'The server returned an invalid workspace response.',
        false
      );
    default:
      break;
  }

  if (status === 403) {
    return make('unavailable', 'Workspace unavailable', 'This workspace is unavailable.');
  }
  // A plain 404 NOT_FOUND means the route is missing, not that the tenant is unknown.
  if (status === 404 && code !== 'TENANT_NOT_FOUND') {
    return {
      kind: 'service_error',
      code: 'TENANT_ENDPOINT_MISSING',
      status,
      title: 'Cannot load workspace',
      message: 'The workspace lookup endpoint is not available. Check the backend and try again.',
      retryable: false,
    };
  }
  if (status === 0 || code === 'TIMEOUT') {
    return make(
      'service_error',
      'Cannot load workspace',
      'Cannot reach the server. Check your connection and try again.',
      true
    );
  }
  if ([500, 502, 503, 504].includes(status)) {
    return make(
      'service_error',
      'Cannot load workspace',
      'The workspace service is unavailable. Try again.',
      true
    );
  }
  return make('service_error', 'Cannot load workspace', 'Could not load the workspace.', false);
}

function demoWorkspaceConfig(slug) {
  try {
    return getDemoTenantConfig(slug);
  } catch {
    return DEFAULT_WORKSPACE_CONFIG;
  }
}

export function TenantProvider({ children, hostname, search }) {
  const currentHostname = hostname ?? window.location.hostname;
  const currentSearch = search ?? window.location.search;

  const resolution = useMemo(
    () => resolveTenantHost({ hostname: currentHostname, search: currentSearch }),
    [currentHostname, currentSearch]
  );

  const slug = resolution.slug;
  // The visible workspace host: the real hostname when the tenant came from
  // the host, else the canonical dev/production host for the resolved slug.
  const workspaceHost = useMemo(() => {
    if (resolution.host.type === 'tenant') return resolution.host.hostname;
    if (!slug) return null;
    return tenantHostFor(slug, { hostname: currentHostname });
  }, [resolution, slug, currentHostname]);
  // Keep ?tenant=<slug> on internal routes when the dev query fallback is used.
  const tenantSearch = resolution.devOverride && slug ? `?tenant=${encodeURIComponent(slug)}` : '';
  const hostError = useMemo(() => hostStateError(resolution.host), [resolution]);

  const { applyTenantPalette } = useThemeContext();
  const [tenant, setTenant] = useState(null);
  const [workspaceConfig, setWorkspaceConfig] = useState(DEFAULT_WORKSPACE_CONFIG);
  const [status, setStatus] = useState(hostError ? 'error' : slug ? 'loading' : 'root');
  const [error, setError] = useState(hostError);
  const [source, setSource] = useState(null);
  const requestSeq = useRef(0);
  const activeSlug = useRef(slug);
  const abortRef = useRef(null);

  const loadTenant = useCallback(
    async ({ quiet = false } = {}) => {
      const seq = ++requestSeq.current;
      activeSlug.current = slug;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (!slug) {
        setTenant(null);
        setWorkspaceConfig(DEFAULT_WORKSPACE_CONFIG);
        setSource(null);
        setError(hostError);
        setStatus(hostError ? 'error' : 'root');
        return null;
      }

      if (!quiet) setStatus((prev) => (prev === 'ready' ? prev : 'loading'));

      try {
        // Backend-verified identity. The Host header selects the tenant on the
        // server; the slug here is the expected tenant for equality checking.
        // In explicit demo mode the mock answers alone (never after a live failure).
        const response = await api.get(endpoints.tenant.identity, {
          tenantSlug: slug,
          raw: true,
          mockOnly: USE_MOCKS,
          signal: controller.signal,
        });

        // Ignore responses from an older tenant or an unmounted provider.
        if (seq !== requestSeq.current || activeSlug.current !== slug) return null;

        const identity = validateTenantIdentityResponse(response.payload, {
          requestedSlug: slug,
          httpStatus: response.status,
        });
        if (identity.status !== 'active') throw forbiddenError();

        const sourceEntry = apiSources
          .getSnapshot()
          .find(
            (entry) =>
              entry.tenantSlug === slug &&
              entry.method === 'GET' &&
              entry.path === endpoints.tenant.identity
          );

        // Identity and workspace configuration are separate. Live identity has
        // no branding, flags or plan; only explicit demo mode supplies them.
        const config = USE_MOCKS ? demoWorkspaceConfig(slug) : DEFAULT_WORKSPACE_CONFIG;

        setTenant(identity);
        setWorkspaceConfig(config);
        setSource(sourceEntry?.source || null);
        setError(null);
        setStatus('ready');
        return identity;
      } catch (err) {
        if (seq !== requestSeq.current || activeSlug.current !== slug) return null;
        if (err?.isCancelled || err?.code === 'CANCELLED') return null;
        setTenant(null);
        setWorkspaceConfig(DEFAULT_WORKSPACE_CONFIG);
        setSource(null);
        setError(mapTenantError(err));
        setStatus('error');
        return null;
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [slug, hostError]
  );

  useEffect(() => {
    // Clear all tenant-specific state before loading a new workspace.
    setTenant(null);
    setWorkspaceConfig(DEFAULT_WORKSPACE_CONFIG);
    setSource(null);
    setError(hostError);
    setStatus(hostError ? 'error' : slug ? 'loading' : 'root');
    loadTenant();
    return () => {
      // Cancel any in-flight request and clear tenant-scoped source records.
      requestSeq.current += 1;
      abortRef.current?.abort();
      apiSources.clearTenant(slug);
    };
  }, [loadTenant, hostError, slug]);

  useEffect(() => {
    const branding = workspaceConfig.branding;
    applyTenantPalette(branding);
    const name = branding?.displayName || tenant?.name;
    document.title = name ? pageTitle(window.location.pathname, name) : 'TenantOS';
  }, [tenant, workspaceConfig, applyTenantPalette]);

  /** Apply confirmed branding to the current workspace. */
  const updateBranding = useCallback(
    (branding) => {
      if (slug !== activeSlug.current) return;
      applyTenantPalette(branding);
      setWorkspaceConfig((prev) => ({
        ...prev,
        branding: { ...(prev.branding || {}), ...branding },
      }));
    },
    [applyTenantPalette, slug]
  );

  const blockWorkspace = useCallback(({ code, status }) => {
    if (activeSlug.current !== slug) return;
    requestSeq.current += 1;
    abortRef.current?.abort();
    setTenant(null);
    setWorkspaceConfig(DEFAULT_WORKSPACE_CONFIG);
    setSource(null);
    setError(mapTenantError({ code, status }));
    setStatus('error');
  }, [slug]);

  const switching = activeSlug.current !== slug;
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
      source: switching ? null : source,
      tenant: switching ? null : tenant,
      branding: switching ? null : workspaceConfig.branding,
      featureFlags: switching ? {} : workspaceConfig.featureFlags,
      plan: switching ? null : workspaceConfig.plan,
      workspaceConfig: switching ? DEFAULT_WORKSPACE_CONFIG : workspaceConfig,
      status: switching ? 'loading' : status,
      error: switching ? null : error,
      blockWorkspace,
      reloadTenant: loadTenant,
      updateBranding,
    }),
    [
      blockWorkspace,
      switching,
      slug,
      resolution,
      workspaceHost,
      tenantSearch,
      tenant,
      workspaceConfig,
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
