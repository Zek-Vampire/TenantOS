import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/apiClient.js';
import { endpoints } from '../services/endpoints.js';
import { BASE_DOMAIN, resolveTenantSlug } from '../utils/hostname.js';
import { useThemeContext } from './ThemeContext.jsx';

const TenantContext = createContext(null);

const DEV_SLUG_KEY = 'tenantos.devSlug';

/** ?tenant= sets the slug for the tab, so it survives link clicks and a reload. */
function resolveSlug() {
  const fromHost = resolveTenantSlug({
    hostname: window.location.hostname,
    search: window.location.search,
  });
  try {
    if (fromHost) sessionStorage.setItem(DEV_SLUG_KEY, fromHost);
    return fromHost || sessionStorage.getItem(DEV_SLUG_KEY);
  } catch {
    return fromHost;
  }
}

export function TenantProvider({ children }) {
  const resolved = useMemo(resolveSlug, []);
  // No mock slug on a bare domain: the router shows the workspace launcher.
  const slug = resolved;

  const { applyTenantPalette } = useThemeContext();
  const [tenant, setTenant] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);

  const loadTenant = useCallback(
    async ({ quiet = false } = {}) => {
      if (!slug) {
        setStatus('error');
        setError({
          code: 'TENANT_NOT_RESOLVED',
          message: `This address is not a workspace. Open <workspace>.${BASE_DOMAIN}.`,
        });
        return null;
      }
      if (!quiet) setStatus((prev) => (prev === 'ready' ? prev : 'loading'));
      try {
        // Live route: hostname -> candidate tenant slug.
        const context = await api.get(endpoints.tenant.context, { tenantSlug: slug });
        const contextTenant = context?.tenant || {};

        let config = null;
        try {
          // Pending route: full public config (name, branding, plan, flags).
          config = await api.get(endpoints.tenant.config, { tenantSlug: slug });
        } catch (configError) {
          const missing = configError.status === 404 || configError.status === 501;
          if (!missing) throw configError;
        }

        const nextTenant = {
          ...(config || {}),
          slug: config?.slug || contextTenant.slug || slug,
          hostname: contextTenant.hostname,
          name: config?.name || contextTenant.slug || slug,
          branding: config?.branding || null,
        };

        setTenant(nextTenant);
        setError(null);
        setStatus('ready');
        return nextTenant;
      } catch (err) {
        setError({ code: err.code, message: err.message, status: err.status });
        setStatus('error');
        return null;
      }
    },
    [slug]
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
      isSubdomainTenant: Boolean(
        resolveTenantSlug({ hostname: window.location.hostname, search: window.location.search })
      ),
      tenant,
      featureFlags: tenant?.featureFlags || {},
      status,
      error,
      reloadTenant: loadTenant,
      updateBranding,
    }),
    [slug, tenant, status, error, loadTenant, updateBranding]
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useTenantContext() {
  const ctx = useContext(TenantContext);
  if (!ctx) throw new Error('useTenantContext must be used inside <TenantProvider>');
  return ctx;
}

export { TenantContext };
