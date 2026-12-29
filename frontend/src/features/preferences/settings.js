/**
 * Browser-local personal preferences. Only allowlisted display settings are
 * stored. Theme stays under the existing `tenantos.theme` key.
 */

export const SETTINGS_VERSION = 1;
export const DENSITY_VALUES = Object.freeze(['comfortable', 'compact']);
export const MOTION_VALUES = Object.freeze(['system', 'reduce']);
const STORAGE_PREFIX = 'tenantos.preferences';
const MAX_STRING = 40;

export function defaultSettings() {
  return { version: SETTINGS_VERSION, density: 'comfortable', motion: 'system' };
}

export function normalizeSettings(raw) {
  const defaults = defaultSettings();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.version !== SETTINGS_VERSION) {
    return defaults;
  }
  return {
    version: SETTINGS_VERSION,
    density: DENSITY_VALUES.includes(raw.density) ? raw.density : defaults.density,
    motion: MOTION_VALUES.includes(raw.motion) ? raw.motion : defaults.motion,
  };
}

export function settingsStorageKey({ tenantSlug, userKey, mode } = {}) {
  const tenant = String(tenantSlug || '').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'workspace';
  const account = String(userKey || '').replace(/[^a-zA-Z0-9._@-]/g, '').slice(0, 80) || 'anonymous';
  const safeMode = mode === 'live' ? 'live' : 'demo';
  return `${STORAGE_PREFIX}.v${SETTINGS_VERSION}.${safeMode}.${tenant}.${account}`;
}

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function loadSettings({ tenantSlug, userKey, mode, storage = defaultStorage() } = {}) {
  if (!storage) return { settings: defaultSettings(), available: false, recovered: false };
  try {
    const raw = storage.getItem(settingsStorageKey({ tenantSlug, userKey, mode }));
    if (!raw) return { settings: defaultSettings(), available: true, recovered: false };
    const parsed = JSON.parse(raw);
    const settings = normalizeSettings(parsed);
    const recovered = JSON.stringify(parsed) !== JSON.stringify(settings);
    return { settings, available: true, recovered };
  } catch {
    return { settings: defaultSettings(), available: true, recovered: true };
  }
}

export function saveSettings({ tenantSlug, userKey, mode, settings, storage = defaultStorage() } = {}) {
  if (!storage) return false;
  try {
    storage.setItem(
      settingsStorageKey({ tenantSlug, userKey, mode }),
      JSON.stringify(normalizeSettings(settings))
    );
    return true;
  } catch {
    return false;
  }
}

/** Reset one preference to its default without touching unrelated settings. */
export function resetSetting(settings, key) {
  const normalized = normalizeSettings(settings);
  const defaults = defaultSettings();
  if (!(key in defaults) || key === 'version') return normalized;
  return { ...normalized, [key]: defaults[key] };
}

/**
 * A user preference can only add motion reduction. It never overrides an
 * explicit system request for reduced motion.
 */
export function effectiveReducedMotion({ userPreference = 'system', systemPrefersReduced = false } = {}) {
  return Boolean(systemPrefersReduced) || userPreference === 'reduce';
}
