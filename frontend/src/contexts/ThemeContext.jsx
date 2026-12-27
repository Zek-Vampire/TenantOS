import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { HEX_PATTERN, accentInk, onAccent } from '../utils/branding.js';

const ThemeContext = createContext(null);

const STORAGE_KEY = 'tenantos.theme';

export const DEFAULT_PRIMARY = '#2563eb';
export const DEFAULT_SECONDARY = '#38bdf8';

function initialTheme() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    /* storage blocked */
  }
  return 'light';
}

function syncThemeColor(theme) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#070d19' : '#eef3fa');
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(initialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    syncThemeColor(theme);
  }, [theme]);

  /**
   * Paint the tenant palette immediately. Safe to call before a save request
   * (optimistic update) and again with the persisted response.
   */
  const applyTenantPalette = useCallback((branding) => {
    const root = document.documentElement;
    const primary = HEX_PATTERN.test(branding?.primaryColor) ? branding.primaryColor : DEFAULT_PRIMARY;
    const secondary = HEX_PATTERN.test(branding?.secondaryColor) ? branding.secondaryColor : DEFAULT_SECONDARY;

    root.style.setProperty('--accent-light', accentInk(primary, false));
    root.style.setProperty('--accent-dark', accentInk(primary, true));
    root.style.setProperty('--tenant-primary', primary);
    root.style.setProperty('--tenant-action-text', onAccent(primary));
    root.style.setProperty('--tenant-secondary', secondary);
    root.style.setProperty('--tenant-tint-bg', `color-mix(in srgb, ${primary} 10%, transparent)`);
    root.style.setProperty('--tenant-tint-strong', `color-mix(in srgb, ${primary} 18%, transparent)`);
    root.style.setProperty('--tenant-ring', `color-mix(in srgb, ${primary} 24%, transparent)`);
    root.style.setProperty('--tenant-active-gradient', `linear-gradient(135deg, ${primary}, ${secondary})`);
  }, []);

  const setThemeValue = useCallback((next) => {
    if (next !== 'light' && next !== 'dark') return;
    setTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage blocked */
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = current === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* storage blocked */
      }
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ theme, setTheme: setThemeValue, toggleTheme, applyTenantPalette }),
    [theme, setThemeValue, toggleTheme, applyTenantPalette]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useThemeContext() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useThemeContext must be used inside <ThemeProvider>');
  return ctx;
}
