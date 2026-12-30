import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { HEX_PATTERN, accentInk, onAccent } from '../utils/branding.js';
import { useThemeTransition } from '../hooks/useThemeTransition.js';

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
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#080808' : '#eef3fa');
}

function applyRootTheme(theme) {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  root.style.backgroundColor = theme === 'dark' ? '#080808' : '#eef3fa';
  syncThemeColor(theme);
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(initialTheme);
  const appliedTheme = useRef(null);
  const { runThemeTransition } = useThemeTransition();

  useEffect(() => {
    const root = document.documentElement;
    const changed = appliedTheme.current !== null && appliedTheme.current !== theme;
    appliedTheme.current = theme;
    // Snap every colour while the theme attribute changes so no element keeps a
    // mid-transition colour pair. Hover and state transitions stay unchanged.
    if (changed) root.classList.add('theme-switching');
    applyRootTheme(theme);
    if (changed) {
      // Flush styles while transitions are disabled, then restore them.
      void root.offsetWidth;
      root.classList.remove('theme-switching');
    }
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

  const setThemeValue = useCallback((next, originSource) => {
    if (next !== 'light' && next !== 'dark') return;
    const apply = () => {
      setTheme(next);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* storage blocked */
      }
    };
    if (appliedTheme.current === next) {
      apply();
      return;
    }
    runThemeTransition(apply, originSource);
  }, [runThemeTransition]);

  const toggleTheme = useCallback((originSource) => {
    const current = appliedTheme.current || theme;
    const next = current === 'dark' ? 'light' : 'dark';
    runThemeTransition(() => {
      setTheme(next);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* storage blocked */
      }
    }, originSource);
  }, [theme, runThemeTransition]);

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
