/**
 * Local notification centre model. Notices are generated from observed browser
 * state and existing demo data only. No server notification API exists.
 *
 * Persisted state contains only allowlisted notice ids for read/dismissed
 * controls. Titles, bodies, actions and timestamps are never persisted.
 */

export const NOTICE_VERSION = 1;
export const NOTICE_SOURCES = Object.freeze(['connectivity', 'quota', 'setup', 'system']);
export const NOTICE_TONES = Object.freeze(['info', 'warning', 'success']);
const STORAGE_PREFIX = 'tenantos.notices';
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,79}$/;
const MAX_IDS = 100;
const MAX_TITLE = 120;
const MAX_BODY = 320;
const ALLOWED_ROUTES = Object.freeze(['/dashboard', '/users', '/roles', '/settings', '/billing']);
const ALLOWED_PERMISSIONS = Object.freeze([
  'users.read',
  'roles.read',
  'branding.update',
  'billing.read',
]);

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function normalizeSegment(value, fallback, pattern) {
  const text = String(value ?? '').trim();
  return pattern.test(text) ? text : fallback;
}

/** Tenant-, account- and mode-scoped storage key. */
export function noticeStorageKey({ tenantSlug, userKey, mode } = {}) {
  const tenant = normalizeSegment(
    String(tenantSlug || '').toLowerCase(),
    'workspace',
    /^[a-z0-9-]{1,63}$/
  );
  const account = normalizeSegment(
    String(userKey || '').replace(/[^a-zA-Z0-9._@-]/g, '').slice(0, 80),
    'anonymous',
    /^[a-zA-Z0-9._@-]{1,80}$/
  );
  const safeMode = mode === 'live' ? 'live' : 'demo';
  return `${STORAGE_PREFIX}.v${NOTICE_VERSION}.${safeMode}.${tenant}.${account}`;
}

function cleanIdList(raw) {
  const ids = [];
  if (!Array.isArray(raw)) return ids;
  for (const id of raw) {
    if (typeof id === 'string' && ID_PATTERN.test(id) && !ids.includes(id)) {
      ids.push(id);
    }
    if (ids.length >= MAX_IDS) break;
  }
  return ids;
}

export function defaultNoticeState() {
  return { version: NOTICE_VERSION, read: [], dismissed: [] };
}

/** Validate stored or supplied state. Unknown keys are dropped. */
export function normalizeNoticeState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.version !== NOTICE_VERSION) {
    return defaultNoticeState();
  }
  return {
    version: NOTICE_VERSION,
    read: cleanIdList(raw.read),
    dismissed: cleanIdList(raw.dismissed),
  };
}

export function loadNoticeState({ tenantSlug, userKey, mode, storage = defaultStorage() } = {}) {
  if (!storage) return { state: defaultNoticeState(), available: false, recovered: false };
  const key = noticeStorageKey({ tenantSlug, userKey, mode });
  try {
    const raw = storage.getItem(key);
    if (!raw) return { state: defaultNoticeState(), available: true, recovered: false };
    const parsed = JSON.parse(raw);
    const state = normalizeNoticeState(parsed);
    const recovered = JSON.stringify(parsed) !== JSON.stringify(state);
    return { state, available: true, recovered };
  } catch {
    return { state: defaultNoticeState(), available: true, recovered: true };
  }
}

export function saveNoticeState({ tenantSlug, userKey, mode, state, storage = defaultStorage() } = {}) {
  if (!storage) return false;
  try {
    storage.setItem(
      noticeStorageKey({ tenantSlug, userKey, mode }),
      JSON.stringify(normalizeNoticeState(state))
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Sanitize a notice before it enters the centre. Returns null when the id or
 * title is missing or invalid. Actions are limited to known in-app routes.
 */
export function sanitizeNotice(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, MAX_TITLE) : '';
  if (!ID_PATTERN.test(id) || !title) return null;
  const body = typeof raw.body === 'string' ? raw.body.trim().slice(0, MAX_BODY) : '';
  const tone = NOTICE_TONES.includes(raw.tone) ? raw.tone : 'info';
  const source = NOTICE_SOURCES.includes(raw.source) ? raw.source : 'system';
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 40) : '';
  let action = null;
  if (raw.action && typeof raw.action === 'object') {
    const to = typeof raw.action.to === 'string' ? raw.action.to : '';
    const actionLabel = typeof raw.action.label === 'string' ? raw.action.label.trim().slice(0, 40) : '';
    const permission =
      typeof raw.action.permission === 'string' && ALLOWED_PERMISSIONS.includes(raw.action.permission)
        ? raw.action.permission
        : undefined;
    if (ALLOWED_ROUTES.includes(to) && actionLabel) {
      action = { to, label: actionLabel, ...(permission ? { permission } : {}) };
    }
  }
  return {
    id,
    title,
    body,
    tone,
    source,
    label,
    action,
    transient: Boolean(raw.transient),
  };
}

/** Keep one notice per id, preserving first-seen order while updating content. */
export function dedupeNotices(notices) {
  const byId = new Map();
  for (const item of Array.isArray(notices) ? notices : []) {
    const clean = sanitizeNotice(item);
    if (!clean) continue;
    if (byId.has(clean.id)) byId.set(clean.id, clean);
    else byId.set(clean.id, clean);
  }
  return [...byId.values()];
}

/** Active notices: not dismissed. Read state is applied separately for counts. */
export function activeNotices(notices, state) {
  const normalized = normalizeNoticeState(state);
  const dismissed = new Set(normalized.dismissed);
  return dedupeNotices(notices).filter((notice) => !dismissed.has(notice.id));
}

export function unreadNotices(notices, state) {
  const normalized = normalizeNoticeState(state);
  const read = new Set(normalized.read);
  return activeNotices(notices, normalized).filter((notice) => !read.has(notice.id));
}

export function markNoticeRead(state, id) {
  const normalized = normalizeNoticeState(state);
  if (!ID_PATTERN.test(String(id || ''))) return normalized;
  const read = cleanIdList([...normalized.read, id]);
  return { ...normalized, read };
}

export function dismissNotice(state, id) {
  const normalized = normalizeNoticeState(state);
  if (!ID_PATTERN.test(String(id || ''))) return normalized;
  const dismissed = cleanIdList([...normalized.dismissed, id]);
  return { ...normalized, dismissed };
}

export function markAllNoticesRead(state, notices) {
  let next = normalizeNoticeState(state);
  for (const notice of activeNotices(notices, next)) {
    next = markNoticeRead(next, notice.id);
  }
  return next;
}

/**
 * Build a derived quota notice from returned usage values. Display thresholds
 * (90% near quota, over included) are local presentation rules, not backend
 * enforcement. Demo data stays labelled.
 */
export function quotaNotice(usage, { demo = false } = {}) {
  const used = usage?.usedRequests;
  const included = usage?.includedRequests;
  if (!Number.isFinite(used) || used < 0 || !Number.isFinite(included) || included <= 0) {
    return null;
  }
  const over = used > included;
  const pct = Math.min(100, Math.round((used / included) * 100));
  if (!over && pct < 90) return null;
  const period = usage?.periodStart || 'current period';
  return sanitizeNotice({
    id: `quota:${period}:${over ? 'over' : 'near'}`,
    title: over ? 'Request quota exceeded' : 'Approaching the request quota',
    body: over
      ? `${used.toLocaleString('en-US')} requests are recorded against ${included.toLocaleString('en-US')} included requests.`
      : `${pct}% of the included request quota is used in the current period.`,
    tone: 'warning',
    source: 'quota',
    label: demo ? 'Derived · demo data' : 'Derived',
    action: { to: '/billing', label: 'Open billing', permission: 'billing.read' },
  });
}

/** Build a derived notice for pending invitations from dashboard statistics. */
export function pendingInviteNotice(stats, { demo = false } = {}) {
  const pending = stats?.pendingInvites;
  if (!Number.isSafeInteger(pending) || pending < 1) return null;
  return sanitizeNotice({
    id: 'invites:pending',
    title: pending === 1 ? 'One invitation is pending' : `${pending} invitations are pending`,
    body: 'Review pending invitations in the member list.',
    tone: 'info',
    source: 'setup',
    label: demo ? 'Derived · demo data' : 'Derived',
    action: { to: '/users', label: 'Open members', permission: 'users.read' },
  });
}
