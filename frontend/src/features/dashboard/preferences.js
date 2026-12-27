/**
 * Browser-local dashboard layout preferences. Only widget ids and order are
 * stored. No tokens, member records, API responses or analytics payloads.
 */

export const PREFERENCE_VERSION = 1;
const STORAGE_PREFIX = 'tenantos.dashboard';
const MAX_WIDGETS = 12;

/**
 * Allowlisted dashboard widgets. `required` widgets cannot be hidden.
 * `permission` controls whether a widget may render for the current user.
 */
export const DASHBOARD_WIDGETS = Object.freeze([
  { id: 'stats', title: 'Key metrics', column: 'pinned', required: true, permission: null },
  { id: 'usage-trend', title: 'API usage trend', column: 'main', required: false, permission: 'billing.read' },
  { id: 'insights', title: 'Insights', column: 'main', required: false, permission: null },
  { id: 'activity', title: 'Recent activity', column: 'main', required: false, permission: null },
  { id: 'workspace-health', title: 'Workspace health', column: 'side', required: false, permission: null },
  { id: 'setup', title: 'Workspace launch checklist', column: 'side', required: false, permission: null },
  { id: 'workspace-card', title: 'Workspace details', column: 'side', required: true, permission: null },
  { id: 'quick-actions', title: 'Quick actions', column: 'side', required: false, permission: null },
]);

const WIDGET_IDS = new Set(DASHBOARD_WIDGETS.map((widget) => widget.id));
const REQUIRED_IDS = new Set(DASHBOARD_WIDGETS.filter((widget) => widget.required).map((widget) => widget.id));
const COLUMNS = ['main', 'side'];

function defaultColumns() {
  return {
    main: DASHBOARD_WIDGETS.filter((w) => w.column === 'main').map((w) => w.id),
    side: DASHBOARD_WIDGETS.filter((w) => w.column === 'side').map((w) => w.id),
  };
}

export function defaultPreferences() {
  return { version: PREFERENCE_VERSION, columns: defaultColumns(), hidden: [] };
}

/** Sanitize any stored or supplied value into a valid preference object. */
export function normalizePreferences(raw) {
  const defaults = defaultPreferences();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
  if (raw.version !== PREFERENCE_VERSION) return defaults;

  const columns = { main: [], side: [] };
  if (raw.columns && typeof raw.columns === 'object' && !Array.isArray(raw.columns)) {
    for (const column of COLUMNS) {
      const list = Array.isArray(raw.columns[column]) ? raw.columns[column] : [];
      for (const id of list) {
        if (typeof id === 'string' && WIDGET_IDS.has(id) && !columns[column].includes(id)) {
          columns[column].push(id);
        }
      }
    }
  }
  // Append any allowlisted widget missing from the stored order.
  for (const widget of DASHBOARD_WIDGETS) {
    if (widget.column === 'pinned') continue;
    if (!columns[widget.column]?.includes(widget.id)) columns[widget.column]?.push(widget.id);
  }
  // Keep widget order within a maximum size and in its registered column.
  for (const column of COLUMNS) {
    const allowed = new Set(DASHBOARD_WIDGETS.filter((w) => w.column === column).map((w) => w.id));
    columns[column] = columns[column].filter((id) => allowed.has(id)).slice(0, MAX_WIDGETS);
  }

  const hidden = [];
  if (Array.isArray(raw.hidden)) {
    for (const id of raw.hidden) {
      if (typeof id === 'string' && WIDGET_IDS.has(id) && !REQUIRED_IDS.has(id) && !hidden.includes(id)) {
        hidden.push(id);
      }
    }
  }
  return { version: PREFERENCE_VERSION, columns, hidden };
}

/** Tenant-, account- and mode-scoped storage key. */
export function preferenceKey(tenantSlug, userKey, mode = 'demo') {
  const tenant = String(tenantSlug || '').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'workspace';
  const account = String(userKey || '').replace(/[^a-zA-Z0-9._@-]/g, '').slice(0, 80) || 'anonymous';
  const safeMode = mode === 'live' ? 'live' : 'demo';
  return `${STORAGE_PREFIX}.v${PREFERENCE_VERSION}.${safeMode}.${tenant}.${account}`;
}

/** Phase 4 key without a mode segment, used only for safe demo migration. */
export function legacyPreferenceKey(tenantSlug, userKey) {
  const tenant = String(tenantSlug || '').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'workspace';
  const account = String(userKey || '').replace(/[^a-zA-Z0-9._@-]/g, '').slice(0, 80) || 'anonymous';
  return `${STORAGE_PREFIX}.v${PREFERENCE_VERSION}.${tenant}.${account}`;
}

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

/**
 * Read preferences. Corrupted JSON or blocked storage falls back to defaults.
 * Demo mode migrates a valid Phase 4 key (no mode segment) once. Live mode
 * never reads the legacy demo key.
 */
export function loadPreferences({ tenantSlug, userKey, mode = 'demo', storage = defaultStorage() }) {
  if (!storage) return { preferences: defaultPreferences(), available: false, recovered: false };
  const safeMode = mode === 'live' ? 'live' : 'demo';
  const key = preferenceKey(tenantSlug, userKey, safeMode);
  try {
    const raw = storage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      const normalized = normalizePreferences(parsed);
      const recovered = JSON.stringify(parsed) !== JSON.stringify(normalized);
      return { preferences: normalized, available: true, recovered };
    }
    if (safeMode === 'demo') {
      const legacyKey = legacyPreferenceKey(tenantSlug, userKey);
      const legacyRaw = storage.getItem(legacyKey);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        const valid = parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
          parsed.version === PREFERENCE_VERSION;
        if (valid) {
          const normalized = normalizePreferences(parsed);
          try {
            storage.setItem(key, JSON.stringify(normalized));
            storage.removeItem(legacyKey);
          } catch {
            /* keep the normalized layout for this page view */
          }
          return { preferences: normalized, available: true, recovered: false, migrated: true };
        }
        return { preferences: defaultPreferences(), available: true, recovered: true };
      }
    }
    return { preferences: defaultPreferences(), available: true, recovered: false };
  } catch {
    return { preferences: defaultPreferences(), available: true, recovered: true };
  }
}

/** Save preferences. Returns false when browser storage is unavailable. */
export function savePreferences({ tenantSlug, userKey, mode = 'demo', preferences, storage = defaultStorage() }) {
  if (!storage) return false;
  try {
    storage.setItem(
      preferenceKey(tenantSlug, userKey, mode),
      JSON.stringify(normalizePreferences(preferences))
    );
    return true;
  } catch {
    return false;
  }
}

export function clearPreferences({ tenantSlug, userKey, mode = 'demo', storage = defaultStorage() }) {
  if (!storage) return false;
  try {
    storage.removeItem(preferenceKey(tenantSlug, userKey, mode));
    return true;
  } catch {
    return false;
  }
}

/** Move a widget one step within its column. Out-of-range moves return the same order. */
export function moveWidget(preferences, widgetId, direction) {
  const current = normalizePreferences(preferences);
  const widget = DASHBOARD_WIDGETS.find((item) => item.id === widgetId);
  if (!widget || widget.column === 'pinned' || !['up', 'down'].includes(direction)) return current;
  const list = current.columns[widget.column];
  const index = list.indexOf(widgetId);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= list.length) return current;
  const next = list.slice();
  [next[index], next[target]] = [next[target], next[index]];
  return { ...current, columns: { ...current.columns, [widget.column]: next } };
}

/** Toggle widget visibility. Required widgets stay visible. */
export function toggleWidget(preferences, widgetId, visible) {
  const current = normalizePreferences(preferences);
  if (!WIDGET_IDS.has(widgetId) || REQUIRED_IDS.has(widgetId)) return current;
  const hidden = new Set(current.hidden);
  if (visible) hidden.delete(widgetId);
  else hidden.add(widgetId);
  return { ...current, hidden: [...hidden] };
}

/** Widgets for a column that are visible and allowed for the current user. */
export function visibleWidgets(preferences, column, canUse) {
  const normalized = normalizePreferences(preferences);
  const hidden = new Set(normalized.hidden);
  return normalized.columns[column]
    .filter((id) => !hidden.has(id))
    .map((id) => DASHBOARD_WIDGETS.find((widget) => widget.id === id))
    .filter((widget) => widget && (!widget.permission || !canUse || canUse(widget.permission)));
}
