import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../services/apiClient.js';
import { endpoints } from '../services/endpoints.js';
import { validateTenantIdentityResponse } from '../utils/tenantIdentity.js';

const TenantContext = createContext(null);

function validUser(user) {
  return Boolean(user?.id && typeof user.email === 'string' && user.email.trim());
}

function isUnauthorizedError(error) {
  if (error?.status === 403) return false;
  return Boolean(error?.isUnauthorized || error?.status === 401 || error?.code === 'UNAUTHORIZED');
}

function isCancellation(error) {
  return Boolean(error?.isCancelled || error?.code === 'CANCELLED' || error?.name === 'AbortError');
}

export function TenantProvider({ children }) {
  const {
    slug,
    status: tenantStatus,
    error: tenantError,
    blockWorkspace,
  } = useTenantContext();

  const [session, setSession] = useState({ slug: slug || null, user: null, status: 'loading' });
  const [activity, setActivity] = useState(null);
  const authSeq = useRef(0);
  const authAbort = useRef(null);
  const slugRef = useRef(slug);

  useEffect(() => {
    const previous = slugRef.current;
    slugRef.current = slug;
    if (slug !== previous) {
      setSession({ slug: slug || null, user: null, status: 'loading' });
    }
  }, [slug]);

  const verifyPrincipal = useCallback(async () => {
    if (tenantStatus !== 'ready' || !slug || !tokenStore.get(slug)) return;
    const generation = tokenStore.getGeneration(slug);
    const seq = ++authSeq.current;
    authAbort.current?.abort();
    const controller = new AbortController();
    authAbort.current = controller;
    try {
      const result = await authService.me(slug, { signal: controller.signal });
      if (seq !== authSeq.current || slug !== slugRef.current ||
          tokenStore.getGeneration(slug) !== generation) return;
      if (user.id !== result.user.id) {
        invalidate({ tenantSlug: slug, sessionGeneration: generation });
        return;
      }
      setSession({ slug, user: result.user, status: 'authenticated' });
      return true;
    } catch (error) {
      if (!isCancellation(error)) console.warn('Auth verification failed:', error);
    } finally {
      if (authAbort.current === controller) authAbort.current = null;
    }
  }, [slug, user, tenantStatus]);

  const handleAccountError = useCallback((error, workspace) => {
    const blocked = (error.status === 403 && error.code === 'TENANT_INACTIVE') ||
      (error.status === 404 && error.code === 'TENANT_NOT_FOUND');
    if (blocked || (error.status === 403 && error.code === 'AUTH_USER_INACTIVE')) {
      clearSession(workspace);
      apiSources.clearTenant(workspace);
      setSession({ ...anonymousSession(workspace), message: authMessage(error) });
      if (blocked) blockWorkspace?.(error);
      return true;
    }
    return false;
  }, [blockWorkspace]);

  const handleAccountError = useCallback((error, workspace) => {
    const blocked = (error.status === 403 && error.code === 'TENANT_INACTIVE') ||
      (error.status === 404 && error.code === 'TENANT_NOT_FOUND');
    if (blocked || (error.status === 403 && error.code === 'AUTH_USER_INACTIVE')) {
      clearSession(workspace);
      apiSources.clearTenant(workspace);
      setSession({ ...anonymousSession(workspace), message: authMessage(error) });
      if (blocked) blockWorkspace?.(error);
      return true;
    }
    return false;
  }, [blockWorkspace]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuthContext must be used inside <AuthProvider>');
  return ctx;
}