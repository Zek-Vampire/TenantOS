import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, USE_MOCKS } from '../services/apiClient.js';
import { endpoints } from '../services/endpoints.js';
import { BASE_DOMAIN, resolveTenantSlug } from '../utils/hostname.js';

const TenantContext = createContext(null);

const DEFAULT_MOCK_SLUG = import.meta.env.VITE_DEFAULT_TENANT_SLUG || 'demo';

function applyBranding(branding) {
  if (!branding) return;
  const root = document.documentElement;
  if (branding.primaryColor) root.style.setProperty('--tenant-primary', branding.primaryColor);
  if (branding.secondaryColor) root.style.setProperty('--tenant-secondary', branding.secondaryColor);
  if (branding.displayName) document.title = `${branding.displayName} · TenantOS`;
}

export function TenantProvider({ children }) {
  const resolved = useMemo(
    () =>
      resolveTenantSlug({
        hostname: typeof window === 'undefined' ? '' : window.location.hostname,
        search: typeof window === 'undefined' ? '' : window.location.search,
      }),
    []
  );
  const slug = resolved || (USE_MOCKS ? DEFAULT_MOCK_SLUG : null);

  const [tenant, setTenant] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);

  const loadTenant = useCallback(
    async ({ quiet = false } = {}) => {
      if (!slug) {
        setStatus('error');
        setError({ code: 'TENANT_NOT_RESOLVED', message: `This address is not a workspace. Open <workspace>.${BASE_DOMAIN}.` });
        return null;
      }
      if (!quiet) setStatus((prev) => (prev === 'ready' ? prev : 'loading'));
      try {
        const data = await api.get(endpoints.tenant.current, { tenantSlug: slug });
        setTenant(data);
        setError(null);
        setStatus('ready');
        return data;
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
    applyBranding(tenant?.branding);
  }, [tenant?.branding]);

  const updateBranding = useCallback((branding) => {
    applyBranding(branding);
    setTenant((prev) => (prev ? { ...prev, branding: { ...prev.branding, ...branding } } : prev));
  }, []);

  const value = useMemo(
    () => ({
      slug,
      baseDomain: BASE_DOMAIN,
      isFallbackTenant: !resolved && Boolean(slug),
      tenant,
      branding: tenant?.branding || null,
      featureFlags: tenant?.featureFlags || {},
      status,
      error,
      isLoading: status === 'loading',
      reloadTenant: loadTenant,
      updateBranding,
      setTenant,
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
