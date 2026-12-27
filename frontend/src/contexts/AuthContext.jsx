import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { hasPermission } from '../utils/authorization.js';
import { authMessage } from '../features/auth/services/authContract.js';
import { authService } from '../features/auth/services/auth.service.js';
import { apiSources, setAuthFailureHandler, USE_MOCKS } from '../services/apiClient.js';
import { ApiError } from '../services/apiError.js';
import {
  clearSession,
  demoAccountStore,
  migrateLegacyAuthStorage,
  restoreSuppressed,
  suppressRestore,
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
  const { slug, baseDomain, status: tenantStatus, error: tenantError, isDevOverride, blockWorkspace } = useTenantContext();
  const mockMode = Boolean(useMocks);
  const [activity, setActivity] = useState(null);
  const [session, setSession] = useState({ slug: null, user: null, status: 'loading' });
  const authSeq = useRef(0);
  const authAbort = useRef(null);
  const slugRef = useRef(slug);
  const logoutFlight = useRef(null);
  const handledUnauthorized = useRef(null);
  const authChannelRef = useRef(null);
  const tabIdRef = useRef(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2)
  );
  slugRef.current = slug;

  // Remove obsolete persisted login records once. Live builds also drop demo
  // references so demo state can never be reused in live mode.
  useEffect(() => {
    migrateLegacyAuthStorage({ clearDemoAccounts: !mockMode });
  }, [mockMode]);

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
      const token = tokenStore.get(slug);
      const cold = !token;
      const canRestore = !isDevOverride && authService.isOperationLive?.('me', slug) &&
        (!cold || (authService.isOperationLive?.('refresh', slug) && !restoreSuppressed(slug)));
      if (!canRestore) {
        // Do not keep a session credential that cannot be verified.
        const expired = tokenStore.isExpired(slug);
        if (token || expired) {
          clearSession(slug);
          apiSources.clearTenant(slug);
        }
        setSession({ ...anonymousSession(slug), expired });
      } else {
        const controller = new AbortController();
        const generation = tokenStore.getGeneration(slug);
        const isCurrent = () =>
          active && authSeq.current === seq && tokenStore.getGeneration(slug) === generation;
        authAbort.current = controller;
        setSession({ slug, user: null, status: 'loading' });
        Promise.resolve()
          .then(async () => {
            if (!isCurrent()) return null;
            if (cold) await authService.refresh(slug, { restoring: true });
            if (!isCurrent()) return null;
            // Do not rotate again if the just-issued credential fails verification.
            return authService.me(slug, { signal: controller.signal, ...(cold && { restoring: true }) });
          })
          .then((data) => {
            if (!isCurrent()) return;
            const nextUser = data?.user || null;
            if (!validUser(nextUser) || !tokenStore.get(slug)) {
              clearSession(slug);
              setSession(anonymousSession(slug));
              return;
            }
            setSession({ slug, user: nextUser, status: 'authenticated' });
          })
          .catch((error) => {
            if (!isCurrent()) return;
            if (handleAccountError(error, slug)) return;
            const expired = isUnauthorizedError(error) || tokenStore.isExpired(slug);
            if (cold || expired || error.code === 'INVALID_AUTH_RESPONSE') {
              clearSession(slug);
              apiSources.clearTenant(slug);
            }
            setSession({ ...anonymousSession(slug), expired: expired && !cold,
              message: expired ? null : authMessage(error) });
          });
      }
    }

    return () => {
      active = false;
      if (!mockMode) authService.cancelRefresh?.(slug);
      authSeq.current += 1;
      authAbort.current?.abort();
      authAbort.current = null;
    };
  }, [slug, tenantStatus, mockMode, handleAccountError, isDevOverride]);

  // One centralized auth failure handler. The API client calls it for session
  // 401 failures. Obsolete tenants or session generations are ignored.
  const invalidate = useCallback((detail) => {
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
    setActivity(null);
    if (handleAccountError(detail, currentSlug)) return;
    clearSession(currentSlug);
    apiSources.clearTenant(currentSlug);
    const expired = detail.status === undefined || detail.status === 401;
    setSession({ ...anonymousSession(currentSlug), expired, message: expired ? null : authMessage(detail) });
  }, [handleAccountError]);

  useEffect(() => setAuthFailureHandler(invalidate), [invalidate]);

  // Same-origin, tenant-scoped logout propagation. Only nonsecret control
  // metadata is sent; tokens and profiles are never broadcast.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined;
    const channel = new BroadcastChannel('tenantos:auth');
    authChannelRef.current = channel;
    channel.onmessage = (event) => {
      const data = event?.data;
      if (!data || data.type !== 'logout' || data.tabId === tabIdRef.current) return;
      if (typeof data.tabId !== 'string' || !Number.isFinite(data.at)) return;
      const currentSlug = slugRef.current;
      if (!currentSlug || data.tenantSlug !== currentSlug) return;
      // Session generation numbers are per-tab counters. They are not comparable
      // between tabs, so a valid logout must be accepted from any tab of the
      // same tenant. The send time guards against a delayed message clearing a
      // session that started after the logout was sent.
      if (!Number.isInteger(data.sessionGeneration)) return;
      const startedAt = tokenStore.sessionStartedAt(currentSlug);
      if (startedAt !== null && data.at < startedAt) return;
      authSeq.current += 1;
      authAbort.current?.abort();
      authAbort.current = null;
      clearSession(currentSlug);
      apiSources.clearTenant(currentSlug);
      setSession(anonymousSession(currentSlug));
    };
    return () => {
      channel.close();
      if (authChannelRef.current === channel) authChannelRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (mockMode || tenantStatus !== 'ready' || !slug) return undefined;
    if (session.status !== 'authenticated' || tokenStore.deadline(slug) === null) return undefined;
    const generation = tokenStore.getGeneration(slug);
    let timer;
    function check() {
      clearTimeout(timer);
      if (generation !== tokenStore.getGeneration(slug)) return;
      const remaining = tokenStore.deadline(slug) - Date.now();
      if (remaining > 0) {
        timer = setTimeout(check, Math.min(remaining, 2147483647));
      } else if (authService.isOperationLive?.('refresh', slug)) {
        // The client shares rotation with concurrent profile calls and reports failure once.
        authService.refresh(slug).catch(error => {
          if (!isCancellation(error)) invalidate({ tenantSlug: slug, sessionGeneration: generation,
            status: error.status, code: error.code });
        });
      } else {
        invalidate({ tenantSlug: slug, sessionGeneration: generation });
      }
    }
    const unsubscribe = tokenStore.onRotation(changed => { if (changed === slug) check(); });
    check();
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [slug, mockMode, tenantStatus, session, invalidate]);

  const login = useCallback(
    async ({ email, password }) => {
      const attemptedSlug = slug;
      if (attemptedSlug !== slugRef.current) return null;
      if (!attemptedSlug || tenantStatus !== 'ready' || (!mockMode && isDevOverride)) {
        throw new ApiError({
          status: 400,
          code: 'TENANT_NOT_RESOLVED',
          message: 'Open a workspace address to sign in.',
        });
      }

      if (!mockMode) authService.cancelRefresh?.(attemptedSlug);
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
        if (!mockMode && error.code !== 'AUTH_USER_INACTIVE') handleAccountError(error, attemptedSlug);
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
        suppressRestore(attemptedSlug, false);
        tokenStore.set(attemptedSlug, data.accessToken, data.expiresIn);
        demoAccountStore.clear(attemptedSlug);
      }

      setSession({ slug: attemptedSlug, user: nextUser, status: 'authenticated' });
      return nextUser;
    },
    [mockMode, tenantStatus, slug, handleAccountError, isDevOverride]
  );

  const logout = useCallback(() => {
    if (!slug || slug !== slugRef.current) return;
    if (logoutFlight.current?.slug === slug && logoutFlight.current.generation === tokenStore.getGeneration(slug)) return logoutFlight.current.promise;
    const seq = ++authSeq.current;
    authAbort.current?.abort();
    authAbort.current = null;
    if (!mockMode) {
      suppressRestore(slug);
      authService.cancelRefresh?.(slug);
    }

    // The client captures the bearer synchronously before its first await.
    const eligible = mockMode || (tokenStore.get(slug) && authService.isOperationLive?.('logout', slug));
    const pending = eligible ? authService.logout(slug) : null;
    const generation = clearSession(slug);
    apiSources.clearTenant(slug);
    setSession(anonymousSession(slug));
    setActivity('signing_out');
    try {
      const channel = authChannelRef.current || new BroadcastChannel('tenantos:auth');
      channel.postMessage({
        type: 'logout',
        tenantSlug: slug,
        sessionGeneration: generation,
        tabId: tabIdRef.current,
        at: Date.now(),
      });
      if (!authChannelRef.current) channel.close();
    } catch {
      /* BroadcastChannel unavailable or blocked */
    }

    const flight = { slug, generation };
    flight.promise = Promise.resolve(pending).catch(() => null).then(result => {
      if (seq !== authSeq.current || slug !== slugRef.current ||
          generation !== tokenStore.getGeneration(slug)) return;
      if (!mockMode) {
        const message = result?.loggedOut === true
          ? 'Signed out on the server.'
          : 'Signed out locally. Server sign-out could not be confirmed.';
        setSession({ ...anonymousSession(slug), message });
      }
      setActivity(null);
    }).finally(() => {
      if (logoutFlight.current === flight) logoutFlight.current = null;
    });
    logoutFlight.current = flight;
    return flight.promise;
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

  const verifyProfile = useCallback(async () => {
    if (!isAuthenticated || mockMode || slug !== slugRef.current || (!tokenStore.get(slug) && !tokenStore.isExpired(slug))) return;
    const generation = tokenStore.getGeneration(slug);
    const seq = ++authSeq.current;
    const current = () => seq === authSeq.current && slug === slugRef.current &&
      generation === tokenStore.getGeneration(slug) && Boolean(tokenStore.get(slug));
    authAbort.current?.abort();
    const controller = new AbortController();
    authAbort.current = controller;
    try {
      const result = await authService.me(slug, { signal: controller.signal });
      if (!current()) return;
      if (user.id !== result.user.id) {
        invalidate({ tenantSlug: slug, sessionGeneration: generation });
        return;
      }
      setSession({ slug, user: result.user, status: 'authenticated' });
      return true;
    } catch (error) {
      if (!current() || handleAccountError(error, slug)) return;
      throw error;
    } finally {
      if (authAbort.current === controller) authAbort.current = null;
    }
  }, [slug, user, isAuthenticated, mockMode, invalidate, handleAccountError]);

  const can = useCallback((permission) => hasPermission(user, permission, mockMode), [user, mockMode]);
  const accounts = useMemo(
    () => demoAccounts(slug, baseDomain, mockMode),
    [slug, baseDomain, mockMode]
  );

  const unavailable = !mockMode && (isDevOverride || !authService.isOperationLive?.('login', slug));
  const authStatus = tenantError?.code === 'TENANT_INACTIVE' ? 'inactive'
    : tenantStatus === 'loading' ? 'waiting_for_tenant'
    : activity || (status === 'loading' ? 'restoring'
      : !isAuthenticated && unavailable ? 'unavailable' : status);
  const authNotice = sameTenant ? session.message : null;
  const expired = sameTenant && Boolean(session.expired);
  const value = useMemo(
    () => ({
      user,
      verifyProfile, authNotice, authStatus, expired, unavailable, permissionsPending: !mockMode,
      isAuthenticated,
      isLoading: status === 'loading',
      demoAccounts: accounts,
      login,
      logout,
      can,
    }),
    [user, verifyProfile, authNotice, mockMode, authStatus, expired, unavailable, isAuthenticated, status, accounts, login, logout, can]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuthContext must be used inside <AuthProvider>');
  return ctx;
}
