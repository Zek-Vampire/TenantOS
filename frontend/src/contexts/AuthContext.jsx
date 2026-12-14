import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authService } from '../features/auth/services/auth.service.js';
import { USE_MOCKS } from '../services/apiClient.js';
import { refreshTokenStore, tokenStore, userStore } from '../services/tokenStore.js';
import { useTenantContext } from './TenantContext.jsx';

const AuthContext = createContext(null);

/** Pure permission check, shared by the provider and the tests. */
export function hasPermission(user, permission) {
  if (!permission) return true;
  return Boolean(user?.permissions?.includes(permission));
}

/** Demo accounts for the mock mode switcher: admin, manager and viewer. */
function demoAccounts(slug, baseDomain) {
  if (!USE_MOCKS || !slug) return [];
  return ['admin', 'manager', 'viewer', 'billing'].map((name) => ({
    name: name[0].toUpperCase() + name.slice(1),
    email: `${name}@${slug}.${baseDomain}`,
  }));
}

export function AuthProvider({ children }) {
  const { slug, baseDomain } = useTenantContext();
  const [user, setUser] = useState(() => userStore.get(slug));
  const [status, setStatus] = useState(() => (tokenStore.get(slug) ? 'loading' : 'anonymous'));

  useEffect(() => {
    let cancelled = false;
    if (!tokenStore.get(slug)) {
      setUser(null);
      setStatus('anonymous');
      return undefined;
    }
    // Mocks have no server session. Sign the stored email in again, so the
    // user gets the current role and permissions from the mock database.
    const storedUser = userStore.get(slug);
    if (USE_MOCKS && storedUser) {
      authService
        .login({ email: storedUser.email, password: 'demo-password', tenantSlug: slug })
        .then((data) => {
          if (cancelled) return;
          setUser(data.user);
          userStore.set(slug, data.user);
          setStatus('authenticated');
        })
        .catch(() => {
          if (cancelled) return;
          setUser(null);
          setStatus('anonymous');
        });
      return () => {
        cancelled = true;
      };
    }
    setStatus('loading');
    authService
      .me(slug)
      .then((data) => {
        if (cancelled) return;
        setUser(data.user);
        userStore.set(slug, data.user);
        setStatus('authenticated');
      })
      .catch(() => {
        if (cancelled) return;
        tokenStore.clear(slug);
        refreshTokenStore.clear(slug);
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
      const data = await authService.login({ email, password, tenantSlug: slug });
      // Accept both names while the auth routes are still being built.
      tokenStore.set(slug, data.accessToken || data.token);
      if (data.refreshToken) refreshTokenStore.set(slug, data.refreshToken);
      userStore.set(slug, data.user);
      setUser(data.user);
      setStatus('authenticated');
      return data.user;
    },
    [slug]
  );

  const logout = useCallback(async () => {
    try {
      await authService.logout(slug);
    } catch {
      /* sign out locally even if the call fails */
    }
    tokenStore.clear(slug);
    refreshTokenStore.clear(slug);
    userStore.set(slug, null);
    setUser(null);
    setStatus('anonymous');
  }, [slug]);

  const can = useCallback((permission) => hasPermission(user, permission), [user]);

  const accounts = useMemo(() => demoAccounts(slug, baseDomain), [slug, baseDomain]);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: status === 'authenticated',
      isLoading: status === 'loading',
      demoAccounts: accounts,
      login,
      logout,
      can,
    }),
    [user, status, accounts, login, logout, can]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuthContext must be used inside <AuthProvider>');
  return ctx;
}
