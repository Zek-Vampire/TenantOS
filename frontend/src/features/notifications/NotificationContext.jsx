import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuthContext } from '../../contexts/AuthContext.jsx';
import { useTenant } from '../../hooks/useTenant.js';
import {
  activeNotices,
  dedupeNotices,
  defaultNoticeState,
  dismissNotice,
  loadNoticeState,
  markAllNoticesRead,
  markNoticeRead,
  normalizeNoticeState,
  saveNoticeState,
  sanitizeNotice,
  unreadNotices,
} from './notifications.js';

const NotificationContext = createContext({
  notices: [],
  unreadCount: 0,
  storageAvailable: true,
  recovered: false,
  markRead: () => {},
  markAllRead: () => {},
  dismiss: () => {},
  publish: () => {},
  retract: () => {},
});

/**
 * Local notification inbox for one workspace, account and mode. Sources are
 * browser connectivity events and notices published by existing app views.
 * No server notification feed is called.
 */
export function NotificationProvider({ children }) {
  const { slug, usingMocks } = useTenant();
  const { user } = useAuthContext();
  const mode = usingMocks ? 'demo' : 'live';
  const userKey = user?.id || user?.email || 'anonymous';
  const scope = useMemo(() => ({ tenantSlug: slug, userKey, mode }), [slug, userKey, mode]);

  const [initial] = useState(() => loadNoticeState(scope));
  const [state, setState] = useState(initial.state);
  const [storageAvailable, setStorageAvailable] = useState(initial.available);
  const [recovered] = useState(initial.recovered);
  const [published, setPublished] = useState([]);
  const [transient, setTransient] = useState([]);
  const [transientRead, setTransientRead] = useState(() => new Set());
  const [transientDismissed, setTransientDismissed] = useState(() => new Set());
  // Start from an assumed-online baseline so a page loaded while offline
  // still shows the local offline hint on its first check.
  const offlineRef = useRef(false);

  // Observed browser connectivity. These notices are local hints, never
  // server-confirmed security events, and are not written to storage.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const offlineNotice = sanitizeNotice({
      id: 'connectivity:offline',
      title: 'You are offline',
      body:
        mode === 'demo'
          ? 'This demo uses local data. Reconnect before opening new pages.'
          : 'Live data may be out of date. Reconnect before saving or reloading.',
      tone: 'warning',
      source: 'connectivity',
      label: 'This browser',
      transient: true,
    });
    const onlineNotice = sanitizeNotice({
      id: 'connectivity:online',
      title: 'Connection restored',
      body: 'This browser reports that it is back online. Reload a page if data looks out of date.',
      tone: 'success',
      source: 'connectivity',
      label: 'This browser',
      transient: true,
    });

    function apply() {
      const offline = navigator.onLine === false;
      const wasOffline = offlineRef.current;
      if (offline) {
        if (!wasOffline) {
          setTransientDismissed((current) => {
            const next = new Set(current);
            next.delete('connectivity:offline');
            next.delete('connectivity:online');
            return next;
          });
          setTransientRead((current) => {
            const next = new Set(current);
            next.delete('connectivity:offline');
            next.delete('connectivity:online');
            return next;
          });
          setTransient((current) => [
            ...current.filter((item) => item.source !== 'connectivity'),
            offlineNotice,
          ]);
        }
      } else if (wasOffline) {
        setTransient((current) => [
          ...current.filter((item) => item.source !== 'connectivity'),
          onlineNotice,
        ]);
      }
      offlineRef.current = offline;
    }

    apply();
    window.addEventListener('online', apply);
    window.addEventListener('offline', apply);
    return () => {
      window.removeEventListener('online', apply);
      window.removeEventListener('offline', apply);
    };
  }, [mode]);

  const combinedState = useMemo(() => {
    const read = [...state.read, ...transientRead];
    const dismissed = [...state.dismissed, ...transientDismissed];
    const ids = (list) => [...new Set(list)].slice(0, 100);
    return normalizeNoticeState({
      version: defaultNoticeState().version,
      read: ids(read),
      dismissed: ids(dismissed),
    });
  }, [state, transientRead, transientDismissed]);

  const allNotices = useMemo(
    () => dedupeNotices([...published, ...transient]),
    [published, transient]
  );
  const notices = useMemo(
    () =>
      activeNotices(allNotices, combinedState).map((notice) => ({
        ...notice,
        read: combinedState.read.includes(notice.id),
      })),
    [allNotices, combinedState]
  );
  const unreadCount = useMemo(
    () => notices.filter((notice) => !notice.read).length,
    [notices]
  );

  const commit = useCallback(
    (nextState) => {
      setState(nextState);
      const saved = saveNoticeState({ ...scope, state: nextState });
      if (!saved) setStorageAvailable(false);
    },
    [scope]
  );

  const publish = useCallback((raw) => {
    const clean = sanitizeNotice(raw);
    if (!clean) return;
    setPublished((current) => {
      const next = [clean, ...current.filter((item) => item.id !== clean.id)];
      return next.slice(0, 30);
    });
  }, []);

  const retract = useCallback((id) => {
    setPublished((current) => current.filter((item) => item.id !== id));
    setTransient((current) => current.filter((item) => item.id !== id));
  }, []);

  const markRead = useCallback(
    (id) => {
      const notice = allNotices.find((item) => item.id === id);
      if (!notice) return;
      if (notice.transient) {
        setTransientRead((current) => new Set(current).add(id));
        return;
      }
      commit(markNoticeRead(state, id));
    },
    [allNotices, commit, state]
  );

  const dismiss = useCallback(
    (id) => {
      const notice = allNotices.find((item) => item.id === id);
      if (!notice) return;
      if (notice.transient) {
        setTransientDismissed((current) => new Set(current).add(id));
        return;
      }
      commit(dismissNotice(state, id));
    },
    [allNotices, commit, state]
  );

  const markAllRead = useCallback(() => {
    const unread = unreadNotices(allNotices, combinedState);
    if (!unread.length) return;
    let nextState = state;
    const transientIds = [];
    for (const notice of unread) {
      if (notice.transient) transientIds.push(notice.id);
      else nextState = markNoticeRead(nextState, notice.id);
    }
    if (transientIds.length) {
      setTransientRead((current) => {
        const next = new Set(current);
        transientIds.forEach((id) => next.add(id));
        return next;
      });
    }
    if (nextState !== state) commit(markAllNoticesRead(state, activeNotices(allNotices, combinedState)));
  }, [allNotices, combinedState, commit, state]);

  const value = useMemo(
    () => ({
      notices,
      unreadCount,
      storageAvailable,
      recovered,
      markRead,
      markAllRead,
      dismiss,
      publish,
      retract,
    }),
    [
      notices,
      unreadCount,
      storageAvailable,
      recovered,
      markRead,
      markAllRead,
      dismiss,
      publish,
      retract,
    ]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications() {
  return useContext(NotificationContext);
}
