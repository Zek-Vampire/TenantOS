import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { hasPermission } from '../utils/authorization.js';
import { authService } from '../features/auth/services/auth.service.js';
import { apiSources, setAuthFailureHandler, USE_MOCKS } from '../services/apiClient.js';
import { ApiError } from '../services/apiError.js';
import {
  clearSession,
  demoAccountStore,
  migrateLegacyAuthStorage,
  tokenStore,
} from '../services/tokenStore.js';
import { useTenantContext } from './TenantContext.jsx';

const AuthContext = createContext(null);

export { hasPermission } from '../utils/authorization.js';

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

/** Demo accounts for the mock mode switcher: admin, manager, viewer and billing. */
function demoAccounts(slug, baseDomain, enabled) {
  if (!enabled || !slug) return [];
  return ['admin', 'manager', 'viewer', 'billing'].map((name) => ({
    name: name[0].toUpperCase() + name.slice(1),
    email: `${name}@${slug}.${baseDomain}`,
  }));
}

function anonymousSession(slug) {
  return { slug: slug || null, user: null, status: 'anonymous' };
}

export function AuthProvider({ children, useMocks = USE_MOCKS }) {
  const { slug, baseDomain, status: tenantStatus, error: tenantError } = useTenantContext();
  const mockMode = Boolean(useMocks);
  const [activity, setActivity] = useState(null);
  const [session, setSession] = useState({ slug: null, user: null, status: 'loading' });
  const authSeq = useRef(0);
  const authAbort = useRef(null);
  const slugRef = useRef(slug);
  const handledUnauthorized = useRef(null);
  slugRef.current = slug;

  // Remove obsolete persisted login records once. Live builds also drop demo
  // references so demo state can never be reused in live mode.
  useEffect(() => {
    migrateLegacyAuthStorage({ clearDemoAccounts: !mockMode });
  }, [mockMode]);

  // Tenant verification always comes first. Restore only eligible sessions.
  useEffect(() => {
    let active = true;
    setActivity(null);
    authSeq.current += 1;
    const seq = authSeq.current;
    authAbort.current?.abort();
    authAbort.current = null;

    if (tenantStatus === 'loading') {
      setSession({ slug: slug || null, user: null, status: 'loading' });
    } else if (tenantStatus !== 'ready' || !slug) {
      setSession(anonymousSession(slug));
    } else if (mockMode) {
      const reference = demoAccountStore.get(slug);
      const restored = reference ? authService.restoreDemoSession(slug, reference) : null;
      if (validUser(restored)) {
        tokenStore.beginSession(slug);
        setSession({ slug, user: restored, status: 'authenticated' });
      } else {
        if (reference) demoAccountStore.clear(slug);
        setSession(anonymousSession(slug));
      }
    } else {
      // Live mode has no approved persistent session mechanism. A reload stays
      // anonymous unless a confirmed /auth/me contract and an in-memory token
      // are both present (future approved adapter / isolated test double).
      const token = tokenStore.get(slug);
      const canRestore = Boolean(token) && Boolean(authService.isOperationLive?.('me'));
      if (!canRestore) {
        // Do not keep a session credential that cannot be verified.
        if (token) tokenStore.clear(slug);
        setSession(anonymousSession(slug));
      } else {
        const controller = new AbortController();
        const generation = tokenStore.getGeneration(slug);
        const isCurrent = () =>
          active && authSeq.current === seq && tokenStore.getGeneration(slug) === generation;
        authAbort.current = controller;
        setSession({ slug, user: null, status: 'loading' });
        authService
          .me(slug, { signal: controller.signal })
          .then((data) => {
            if (!isCurrent()) return;
            const nextUser = data?.user || null;
            if (!validUser(nextUser)) {
              clearSession(slug);
              setSession(anonymousSession(slug));
              return;
            }
            setSession({ slug, user: nextUser, status: 'authenticated' });
          })
          .catch((error) => {
            if (!isCurrent()) return;
            if (isUnauthorizedError(error)) clearSession(slug);
            setSession(anonymousSession(slug));
          });
      }
    }

    return () => {
      active = false;
      authSeq.current += 1;
      authAbort.current?.abort();
      authAbort.current = null;
    };
  }, [slug, tenantStatus, mockMode]);

  // One centralized auth failure handler. The API client calls it for session
  // 401 failures. Obsolete tenants or session generations are ignored.
  useEffect(() => {
    const unregister = setAuthFailureHandler((detail) => {
      const currentSlug = slugRef.current;
      if (!currentSlug) return;
      const affected = detail?.tenantSlug;
      if (affected !== currentSlug) return;

      const detailGeneration = detail?.sessionGeneration;
      const currentGeneration = tokenStore.getGeneration(currentSlug);
      if (
        detailGeneration !== undefined &&
        detailGeneration !== null &&
        detailGeneration !== currentGeneration
      ) {
        return;
      }

      const key = `${currentSlug}:${currentGeneration}`;
      if (handledUnauthorized.current === key) return;
      handledUnauthorized.current = key;

      authSeq.current += 1;
      authAbort.current?.abort();
      authAbort.current = null;
      clearSession(currentSlug);
      apiSources.clearTenant(currentSlug);
      setActivity(null);
      setSession({ ...anonymousSession(currentSlug), expired: true });
    });
    return () => unregister();
  }, []);

  const login = useCallback(
    async ({ email, password }) => {
      const attemptedSlug = slug;
      if (attemptedSlug !== slugRef.current) return null;
      if (!attemptedSlug || tenantStatus !== 'ready') {
        throw new ApiError({
          status: 400,
          code: 'TENANT_NOT_RESOLVED',
          message: 'Open a workspace address to sign in.',
        });
      }

      const seq = (authSeq.current += 1);
      const generation = tokenStore.getGeneration(attemptedSlug);
      const isStale = () =>
        seq !== authSeq.current || attemptedSlug !== slugRef.current ||
        tokenStore.getGeneration(attemptedSlug) !== generation;
      authAbort.current?.abort();
      const controller = new AbortController();
      authAbort.current = controller;

      setActivity('authenticating');
      let data;
      try {
        data = await authService.login({
          email,
          password,
          tenantSlug: attemptedSlug,
          signal: controller.signal,
        });
      } catch (error) {
        if (isCancellation(error) || isStale()) {
          return null;
        }
        throw error;
      } finally {
        if (authAbort.current === controller) {
          authAbort.current = null;
          setActivity(null);
        }
      }

      // Logout or tenant switch happened while the login request was pending.
      if (isStale()) {
        return null;
      }

      const nextUser = data?.user || null;
      if (!validUser(nextUser)) {
        throw new ApiError({
          status: 200,
          code: 'INVALID_AUTH_RESPONSE',
          message: 'The sign-in response was not valid.',
          retryable: false,
          source: mockMode ? 'mock' : 'live',
        });
      }

      if (mockMode) {
        const reference =
          (typeof nextUser.email === 'string' && nextUser.email.trim()) ||
          (typeof email === 'string' ? email.trim() : '');
        demoAccountStore.set(attemptedSlug, reference);
        tokenStore.beginSession(attemptedSlug);
      } else {
        // Future approved live adapter boundary. The contract and token
        // transport stay pending; the live path is inactive until routes are
        // confirmed and marked live in the endpoint registry.
        const accessToken = typeof data?.accessToken === 'string' ? data.accessToken : '';
        if (accessToken) tokenStore.set(attemptedSlug, accessToken);
        else tokenStore.beginSession(attemptedSlug);
        demoAccountStore.clear(attemptedSlug);
      }

      setSession({ slug: attemptedSlug, user: nextUser, status: 'authenticated' });
      return nextUser;
    },
    [mockMode, tenantStatus, slug]
  );

  const logout = useCallback(async () => {
    const attemptedSlug = slug;
    if (attemptedSlug !== slugRef.current) return;
    authSeq.current += 1;
    authAbort.current?.abort();
    authAbort.current = null;

    // Local cleanup is immediate and final, independent of the server result.
    if (attemptedSlug) {
      clearSession(attemptedSlug);
      apiSources.clearTenant(attemptedSlug);
    }
    setSession(anonymousSession(attemptedSlug));

    setActivity('signing_out');
    const seq = authSeq.current;
    const canCallServer = mockMode || Boolean(authService.isOperationLive?.('logout'));
    try {
      if (attemptedSlug && canCallServer) await authService.logout(attemptedSlug);
    } catch {
      /* local cleanup is complete; server revocation is not claimed */
    } finally {
      if (seq === authSeq.current) setActivity(null);
    }
  }, [mockMode, slug]);

  // Never expose a user from a previous tenant during a workspace switch.
  const sameTenant = tenantStatus === 'ready' && session.slug === slug;
  const user = sameTenant ? session.user : null;
  const status = sameTenant
    ? session.status
    : tenantStatus === 'loading'
      ? 'loading'
      : 'anonymous';
  const isAuthenticated = status === 'authenticated' && Boolean(user);

  const can = useCallback((permission) => hasPermission(user, permission, mockMode), [user, mockMode]);
  const accounts = useMemo(
    () => demoAccounts(slug, baseDomain, mockMode),
    [slug, baseDomain, mockMode]
  );

  const unavailable = !mockMode && !authService.isOperationLive?.('login');
  const authStatus = tenantError?.code === 'TENANT_INACTIVE' ? 'inactive'
    : tenantStatus === 'loading' ? 'waiting_for_tenant'
    : activity || (status === 'loading' ? 'restoring'
      : !isAuthenticated && unavailable ? 'unavailable' : status);
  const expired = sameTenant && Boolean(session.expired);
  const value = useMemo(
    () => ({
      user,
      authStatus, expired, unavailable, permissionsPending: !mockMode,
      isAuthenticated,
      isLoading: status === 'loading',
      demoAccounts: accounts,
      login,
      logout,
      can,
    }),
    [user, mockMode, authStatus, expired, unavailable, isAuthenticated, status, accounts, login, logout, can]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuthContext must be used inside <AuthProvider>');
  return ctx;
}
