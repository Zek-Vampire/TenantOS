import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuthContext } from '../../contexts/AuthContext.jsx';
import { useTenant } from '../../hooks/useTenant.js';
import {
  defaultSettings,
  effectiveReducedMotion,
  loadSettings,
  normalizeSettings,
  resetSetting,
  saveSettings,
} from './settings.js';

const PreferencesContext = createContext({
  settings: defaultSettings(),
  scope: { tenantSlug: null, userKey: 'anonymous', mode: 'demo' },
  storageAvailable: true,
  recovered: false,
  systemReduced: false,
  effectiveReduced: false,
  setSetting: () => {},
  resetPreference: () => {},
  resetAll: () => {},
});

function systemReducedQuery() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Personal browser-local preferences for one workspace, account and mode.
 * The provider is keyed by scope in AppShell, so state never crosses scopes.
 */
export function PreferencesProvider({ children }) {
  const { slug, usingMocks } = useTenant();
  const { user } = useAuthContext();
  const mode = usingMocks ? 'demo' : 'live';
  const userKey = user?.id || user?.email || 'anonymous';
  const scope = useMemo(() => ({ tenantSlug: slug, userKey, mode }), [slug, userKey, mode]);

  const [initial] = useState(() => loadSettings(scope));
  const [settings, setSettings] = useState(initial.settings);
  const [storageAvailable, setStorageAvailable] = useState(initial.available);
  const [recovered] = useState(initial.recovered);
  const [systemReduced, setSystemReduced] = useState(systemReducedQuery);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setSystemReduced(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const effectiveReduced = effectiveReducedMotion({
    userPreference: settings.motion,
    systemPrefersReduced: systemReduced,
  });

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = settings.density;
    if (effectiveReduced) root.dataset.motion = 'reduce';
    else delete root.dataset.motion;
  }, [settings.density, effectiveReduced]);

  useEffect(
    () => () => {
      const root = document.documentElement;
      delete root.dataset.density;
      delete root.dataset.motion;
    },
    []
  );

  const persist = useCallback(
    (candidate) => {
      const next = normalizeSettings(candidate);
      setSettings(next);
      const saved = saveSettings({ ...scope, settings: next });
      if (!saved) setStorageAvailable(false);
      return next;
    },
    [scope]
  );

  const setSetting = useCallback(
    (key, value) => {
      persist({ ...settings, [key]: value });
    },
    [persist, settings]
  );

  const resetPreference = useCallback(
    (key) => {
      persist(resetSetting(settings, key));
    },
    [persist, settings]
  );

  const resetAll = useCallback(() => {
    persist(defaultSettings());
  }, [persist]);

  const value = useMemo(
    () => ({
      settings,
      scope,
      storageAvailable,
      recovered,
      systemReduced,
      effectiveReduced,
      setSetting,
      resetPreference,
      resetAll,
    }),
    [
      settings,
      scope,
      storageAvailable,
      recovered,
      systemReduced,
      effectiveReduced,
      setSetting,
      resetPreference,
      resetAll,
    ]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  return useContext(PreferencesContext);
}
