import { describe, expect, it } from 'vitest';
import {
  activeNotices,
  dedupeNotices,
  dismissNotice,
  loadNoticeState,
  markAllNoticesRead,
  markNoticeRead,
  normalizeNoticeState,
  noticeStorageKey,
  pendingInviteNotice,
  quotaNotice,
  sanitizeNotice,
  saveNoticeState,
  unreadNotices,
} from '../src/features/notifications/notifications.js';
import {
  clearTourState,
  defaultTourState,
  loadTourState,
  normalizeTourState,
  resolveTourSteps,
  saveTourState,
  tourCompletionMessage,
  tourStorageKey,
  TOUR_STEPS,
} from '../src/features/onboarding/tour.js';
import {
  defaultSettings,
  effectiveReducedMotion,
  loadSettings,
  normalizeSettings,
  resetSetting,
  saveSettings,
  settingsStorageKey,
} from '../src/features/preferences/settings.js';
import {
  contextualHelpTopics,
  HELP_TOPICS,
  searchHelpTopics,
  searchShortcuts,
} from '../src/features/help/helpTopics.js';
import {
  clearPreferences,
  defaultPreferences,
  legacyPreferenceKey,
  loadPreferences,
  preferenceKey,
  savePreferences,
} from '../src/features/dashboard/preferences.js';
import {
  brandContrastReport,
  contrastRatio,
  onAccent,
} from '../src/utils/branding.js';

function memoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

describe('Phase 5 notification model', () => {
  it('sanitizes notices and restricts action routes and permissions', () => {
    expect(sanitizeNotice({ id: 'bad id', title: 'x' })).toBeNull();
    expect(sanitizeNotice({ id: 'ok:1', title: '   ' })).toBeNull();
    const clean = sanitizeNotice({
      id: 'quota:2026-12:over',
      title: 'Quota warning',
      body: 'Body',
      tone: 'nonsense',
      source: 'quota',
      action: { to: '/billing', label: 'Open billing', permission: 'billing.read' },
    });
    expect(clean.tone).toBe('info');
    expect(clean.action).toEqual({ to: '/billing', label: 'Open billing', permission: 'billing.read' });
    const unsafe = sanitizeNotice({
      id: 'x:1',
      title: 'Unsafe',
      action: { to: 'https://evil.example', label: 'Go', permission: 'users.remove' },
    });
    expect(unsafe.action).toBeNull();
    const unknownPermission = sanitizeNotice({
      id: 'x:2',
      title: 'Action',
      action: { to: '/users', label: 'Open', permission: 'admin.all' },
    });
    expect(unknownPermission.action).toEqual({ to: '/users', label: 'Open' });
  });

  it('deduplicates ids, tracks read state and dismisses notices', () => {
    const notices = [
      { id: 'a:1', title: 'First' },
      { id: 'a:1', title: 'First duplicate' },
      { id: 'b:2', title: 'Second' },
    ];
    const deduped = dedupeNotices(notices);
    expect(deduped).toHaveLength(2);
    expect(deduped[0].title).toBe('First duplicate');

    let state = normalizeNoticeState({ version: 1, read: ['a:1'], dismissed: ['b:2', 'bogus id'] });
    expect(state.dismissed).toEqual(['b:2']);
    expect(activeNotices(deduped, state).map((item) => item.id)).toEqual(['a:1']);
    expect(unreadNotices(deduped, state)).toHaveLength(0);
    expect(normalizeNoticeState({ version: 99, read: ['a:1'] })).toEqual({
      version: 1,
      read: [],
      dismissed: [],
    });
    state = dismissNotice(markNoticeRead(state, 'b:2'), 'a:1');
    expect(state.read).toContain('b:2');
    expect(state.dismissed).toContain('a:1');
    const all = markAllNoticesRead({ version: 1, read: [], dismissed: [] }, deduped);
    expect(all.read).toEqual(['a:1', 'b:2']);
  });

  it('scopes state keys and persists only allowlisted ids', () => {
    const storage = memoryStorage();
    const scope = { tenantSlug: 'acme', userKey: 'user-1', mode: 'demo' };
    const key = noticeStorageKey(scope);
    expect(key).toBe('tenantos.notices.v1.demo.acme.user-1');
    expect(noticeStorageKey({ ...scope, mode: 'live' })).toBe('tenantos.notices.v1.live.acme.user-1');
    expect(noticeStorageKey({ tenantSlug: 'globex', userKey: 'user-1', mode: 'demo' })).not.toBe(key);
    expect(noticeStorageKey({ tenantSlug: 'acme', userKey: 'user-2', mode: 'demo' })).not.toBe(key);
    expect(noticeStorageKey({ tenantSlug: 'Acme!, ../../', userKey: 'a b' })).toBe(
      'tenantos.notices.v1.demo.workspace.ab'
    );
    expect(noticeStorageKey({ tenantSlug: '../../', userKey: ' ! ' })).toBe(
      'tenantos.notices.v1.demo.workspace.anonymous'
    );

    const state = { version: 1, read: ['a:1'], dismissed: ['b:2'] };
    expect(saveNoticeState({ ...scope, state, storage })).toBe(true);
    const raw = storage.getItem(key);
    expect(JSON.parse(raw)).toEqual({ version: 1, read: ['a:1'], dismissed: ['b:2'] });
    expect(raw).not.toContain('title');
    expect(raw).not.toContain('@');

    expect(loadNoticeState({ ...scope, storage }).state).toEqual(state);
    expect(loadNoticeState({ ...scope, tenantSlug: 'globex', storage }).state).toEqual({
      version: 1,
      read: [],
      dismissed: [],
    });

    storage.setItem(key, '{broken');
    const recovered = loadNoticeState({ ...scope, storage });
    expect(recovered.recovered).toBe(true);
    expect(recovered.state.read).toEqual([]);
    expect(loadNoticeState({ ...scope, storage: null }).available).toBe(false);
    expect(saveNoticeState({ ...scope, state, storage: null })).toBe(false);
  });

  it('derives quota and pending-invite notices honestly', () => {
    expect(quotaNotice(null)).toBeNull();
    expect(quotaNotice({ usedRequests: 50, includedRequests: 100 })).toBeNull();
    expect(quotaNotice({ usedRequests: 10, includedRequests: 0 })).toBeNull();
    const near = quotaNotice(
      { usedRequests: 950, includedRequests: 1000, periodStart: '2026-12-01' },
      { demo: true }
    );
    expect(near.id).toBe('quota:2026-12-01:near');
    expect(near.source).toBe('quota');
    expect(near.label).toBe('Derived · demo data');
    expect(near.action).toEqual({
      to: '/billing',
      label: 'Open billing',
      permission: 'billing.read',
    });
    const over = quotaNotice({ usedRequests: 1200, includedRequests: 1000, periodStart: '2026-12-01' });
    expect(over.id).toBe('quota:2026-12-01:over');
    expect(over.label).toBe('Derived');
    expect(over.title).toMatch(/exceeded/);

    expect(pendingInviteNotice({ pendingInvites: 0 })).toBeNull();
    expect(pendingInviteNotice({ pendingInvites: '4' })).toBeNull();
    expect(pendingInviteNotice({ pendingInvites: 1 }, { demo: true }).title).toMatch(/One invitation/);
    expect(pendingInviteNotice({ pendingInvites: 3 }).title).toMatch(/3 invitations/);
    expect(pendingInviteNotice({ pendingInvites: 4 }).title).toMatch(/4 invitations/);
  });
});

describe('Phase 5 guided tour logic', () => {
  it('skips steps without permission or a visible target', () => {
    const existing = new Set(['[data-tour="overview"]', '[data-tour="command-search"]']);
    const can = (permission) => permission === 'users.read';
    const steps = resolveTourSteps({ can, targetExists: (selector) => existing.has(selector) });
    // Steps without permission or a visible target are skipped.
    expect(steps.map((step) => step.id)).toEqual(['overview', 'search']);
    expect(TOUR_STEPS.some((step) => step.id === 'billing' && step.permission === 'billing.read')).toBe(true);
  });

  it('persists minimal scoped progress and recovers from corruption', () => {
    const storage = memoryStorage();
    const scope = { tenantSlug: 'acme', userKey: 'user-1', mode: 'demo' };
    expect(tourStorageKey(scope)).toBe('tenantos.tour.v1.demo.acme.user-1');
    expect(tourStorageKey({ ...scope, mode: 'live' })).not.toBe(tourStorageKey(scope));
    expect(tourStorageKey({ ...scope, userKey: 'user-2' })).not.toBe(tourStorageKey(scope));

    const state = { version: 1, status: 'in-progress', step: 2, title: 'removed', email: 'x@y.z' };
    expect(saveTourState({ ...scope, state, storage })).toBe(true);
    expect(JSON.parse(storage.getItem(tourStorageKey(scope)))).toEqual({
      version: 1,
      status: 'in-progress',
      step: 2,
    });
    expect(loadTourState({ ...scope, storage }).state).toEqual({ version: 1, status: 'in-progress', step: 2 });
    expect(normalizeTourState({ version: 1, status: 'bogus', step: 999 })).toEqual({
      version: 1,
      status: 'idle',
      step: 0,
    });
    expect(normalizeTourState({ version: 1, status: 'completed', step: 999 }).step).toBe(50);
    expect(normalizeTourState('bad')).toEqual(defaultTourState());

    storage.setItem(tourStorageKey(scope), 'not-json');
    const recovered = loadTourState({ ...scope, storage });
    expect(recovered.recovered).toBe(true);
    expect(recovered.state).toEqual(defaultTourState());
    expect(loadTourState({ ...scope, storage: null }).available).toBe(false);
    expect(clearTourState({ ...scope, storage })).toBe(true);
    expect(storage.map.has(tourStorageKey(scope))).toBe(false);
    expect(tourCompletionMessage()).toMatch(/does not confirm server configuration/);
  });
});

describe('Phase 5 personal preferences', () => {
  it('validates settings, resets one key and never lets user motion override system motion', () => {
    expect(normalizeSettings(null)).toEqual(defaultSettings());
    expect(normalizeSettings({ version: 1, density: 'tiny', motion: 'fast' })).toEqual({
      version: 1,
      density: 'comfortable',
      motion: 'system',
    });
    expect(normalizeSettings({ version: 1, density: 'compact', motion: 'reduce' })).toEqual({
      version: 1,
      density: 'compact',
      motion: 'reduce',
    });
    const reset = resetSetting({ version: 1, density: 'compact', motion: 'reduce' }, 'density');
    expect(reset).toEqual({ version: 1, density: 'comfortable', motion: 'reduce' });
    expect(resetSetting(reset, 'unknown')).toEqual(reset);

    expect(effectiveReducedMotion({ userPreference: 'system', systemPrefersReduced: true })).toBe(true);
    expect(effectiveReducedMotion({ userPreference: 'system', systemPrefersReduced: false })).toBe(false);
    expect(effectiveReducedMotion({ userPreference: 'reduce', systemPrefersReduced: false })).toBe(true);
    expect(effectiveReducedMotion({ userPreference: 'reduce', systemPrefersReduced: true })).toBe(true);
  });

  it('scopes storage by mode, tenant and account and recovers from bad data', () => {
    const storage = memoryStorage();
    const scope = { tenantSlug: 'acme', userKey: 'user-1', mode: 'demo' };
    expect(settingsStorageKey(scope)).toBe('tenantos.preferences.v1.demo.acme.user-1');
    expect(settingsStorageKey({ ...scope, mode: 'live' })).not.toBe(settingsStorageKey(scope));
    expect(settingsStorageKey({ ...scope, tenantSlug: 'globex' })).not.toBe(settingsStorageKey(scope));
    expect(settingsStorageKey({ ...scope, userKey: 'user-2' })).not.toBe(settingsStorageKey(scope));

    const settings = { version: 1, density: 'compact', motion: 'reduce' };
    expect(saveSettings({ ...scope, settings, storage })).toBe(true);
    expect(loadSettings({ ...scope, storage }).settings).toEqual(settings);
    expect(loadSettings({ ...scope, tenantSlug: 'globex', storage }).settings).toEqual(defaultSettings());

    storage.setItem(settingsStorageKey(scope), '{"version":1,"density":"compact"');
    const recovered = loadSettings({ ...scope, storage });
    expect(recovered.recovered).toBe(true);
    expect(recovered.settings).toEqual(defaultSettings());
    expect(loadSettings({ ...scope, storage: null }).available).toBe(false);
    expect(saveSettings({ ...scope, settings, storage: null })).toBe(false);
  });
});

describe('Phase 5 dashboard preference mode isolation', () => {
  it('stores demo and live layouts separately and migrates valid legacy demo layouts', () => {
    const storage = memoryStorage();
    const demo = preferenceKey('acme', 'user-1', 'demo');
    const live = preferenceKey('acme', 'user-1', 'live');
    expect(demo).toBe('tenantos.dashboard.v1.demo.acme.user-1');
    expect(live).toBe('tenantos.dashboard.v1.live.acme.user-1');
    expect(preferenceKey('acme', 'user-1')).toBe(demo);

    const preferences = { ...defaultPreferences(), hidden: ['insights'] };
    expect(savePreferences({ tenantSlug: 'acme', userKey: 'user-1', mode: 'demo', preferences, storage })).toBe(true);
    expect(loadPreferences({ tenantSlug: 'acme', userKey: 'user-1', mode: 'live', storage }).preferences.hidden).toEqual([]);
    expect(loadPreferences({ tenantSlug: 'acme', userKey: 'user-1', mode: 'demo', storage }).preferences.hidden).toEqual(['insights']);

    const legacy = legacyPreferenceKey('acme', 'user-1');
    expect(legacy).toBe('tenantos.dashboard.v1.acme.user-1');
    storage.map.delete(demo);
    storage.setItem(legacy, JSON.stringify({ version: 1, columns: defaultPreferences().columns, hidden: ['setup'] }));
    const migrated = loadPreferences({ tenantSlug: 'acme', userKey: 'user-1', mode: 'demo', storage });
    expect(migrated.migrated).toBe(true);
    expect(migrated.preferences.hidden).toEqual(['setup']);
    expect(storage.map.has(legacy)).toBe(false);
    expect(storage.map.has(demo)).toBe(true);
    // Live mode never reads or migrates the legacy demo key.
    storage.map.delete(live);
    storage.setItem(legacy, JSON.stringify({ version: 1, columns: defaultPreferences().columns, hidden: ['activity'] }));
    const liveLoaded = loadPreferences({ tenantSlug: 'acme', userKey: 'user-1', mode: 'live', storage });
    expect(liveLoaded.preferences.hidden).toEqual([]);
    expect(liveLoaded.migrated).toBeUndefined();

    storage.map.delete(demo);
    storage.setItem(legacy, '{bad');
    const corruptLegacy = loadPreferences({ tenantSlug: 'acme', userKey: 'user-1', mode: 'demo', storage });
    expect(corruptLegacy.recovered).toBe(true);
    expect(clearPreferences({ tenantSlug: 'acme', userKey: 'user-1', mode: 'demo', storage })).toBe(true);
  });
});

describe('Phase 5 help topics and branding contrast', () => {
  it('filters help by route and permission and searches without accents', () => {
    expect(HELP_TOPICS.every((topic) => topic.title && topic.body && topic.summary)).toBe(true);
    const billingContext = contextualHelpTopics('/billing', { can: () => true });
    expect(billingContext.map((topic) => topic.id)).toContain('report');
    expect(contextualHelpTopics('/billing', { can: () => false })).toEqual([]);
    expect(contextualHelpTopics('/dashboard', { can: () => false }).map((topic) => topic.id)).toContain('dashboard');

    const restricted = searchHelpTopics('export', { can: (permission) => permission !== 'billing.read' });
    expect(restricted.some((topic) => topic.id === 'report')).toBe(false);
    const allowed = searchHelpTopics('export', { can: () => true });
    expect(allowed[0].id).toBe('report');
    expect(searchHelpTopics('ánd', { can: () => true }).length).toBeGreaterThan(0);
    expect(searchShortcuts('esc').some((item) => /Esc/.test(item.keys))).toBe(true);
    expect(searchShortcuts('zzzz-no-match')).toEqual([]);
    const helpText = JSON.stringify(HELP_TOPICS);
    expect(helpText).not.toMatch(/support@|live chat|response time/i);
  });

  it('calculates selected colour-pair contrast without claiming full accessibility', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBe(21);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
    expect(contrastRatio('red', '#ffffff')).toBeNull();
    expect(contrastRatio('#000000', null)).toBeNull();
    expect(onAccent('#ffffff')).toBe('#000000');
    expect(onAccent('#000000')).toBe('#ffffff');

    const pairs = brandContrastReport({ primary: '#2563eb', secondary: '#38bdf8' });
    expect(pairs).toHaveLength(6);
    expect(pairs.map((pair) => pair.id)).toContain('action');
    for (const pair of pairs) {
      expect(typeof pair.passes).toBe('boolean');
      expect(pair.ratio).toBeGreaterThan(0);
      expect(pair.label).toBeTruthy();
    }
    expect(brandContrastReport({ primary: 'nope', secondary: null })).toEqual([]);
  });
});
