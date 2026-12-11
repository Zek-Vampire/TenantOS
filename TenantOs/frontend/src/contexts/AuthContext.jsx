import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, USE_MOCKS } from '../services/apiClient.js';
import { endpoints } from '../services/endpoints.js';
import { tokenStore, userStore } from '../services/tokenStore.js';
import { useTenantContext } from './TenantContext.jsx';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { slug } = useTenantContext();
  const [user, setUser] = useState(() => userStore.get(slug));
  const [status, setStatus] = useState(() => (tokenStore.get(slug) ? 'loading' : 'anonymous'));

  useEffect(() => {
    let cancelled = false;
    const token = tokenStore.get(slug);
    if (!token) {
      setUser(null);
      setStatus('anonymous');
      return undefined;
    }
    // Mocks have no server-side session; the stored user is the session.
    const storedUser = userStore.get(slug);
    if (USE_MOCKS && storedUser) {
      setUser(storedUser);
      setStatus('authenticated');
      return undefined;
    }
    setStatus('loading');
    api
      .get(endpoints.auth.me, { tenantSlug: slug })
      .then((data) => {
        if (cancelled) return;
        setUser(data.user);
        userStore.set(slug, data.user);
        setStatus('authenticated');
      })
      .catch(() => {
        if (cancelled) return;
        tokenStore.clear(slug);
        userStore.set(slug, null);
        setUser(null);
        setStatus('anonymous');
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setStatus('anonymous');
    };
    window.addEventListener('tenantos:unauthorized', onUnauthorized);
    return () => window.removeEventListener('tenantos:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(
    async ({ email, password }) => {
      const data = await api.post(endpoints.auth.login, { email, password, tenantSlug: slug }, { tenantSlug: slug, allowMock: true });
      tokenStore.set(slug, data.token);
      userStore.set(slug, data.user);
      setUser(data.user);
      setStatus('authenticated');
      return data.user;
    },
    [slug]
  );

  const logout = useCallback(async () => {
    try {
      await api.post(endpoints.auth.logout, undefined, { tenantSlug: slug, allowMock: true });
    } catch {
      /* sign out locally even if the call fails */
    }
    tokenStore.clear(slug);
    userStore.set(slug, null);
    setUser(null);
    setStatus('anonymous');
  }, [slug]);

  const can = useCallback(
    (permission) => {
      if (!permission) return true;
      return Boolean(user?.permissions?.includes(permission));
    },
    [user]
  );

  const value = useMemo(
    () => ({
      user,
      status,
      isAuthenticated: status === 'authenticated',
      isLoading: status === 'loading',
      login,
      logout,
      can,
      permissions: user?.permissions || [],
    }),
    [user, status, login, logout, can]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuthContext must be used inside <AuthProvider>');
  return ctx;
}

export { AuthContext };
