/**
 * Guided onboarding tour. Steps resolve against real targets in the current
 * layout and permissions. Progress is browser-local and minimal.
 */

export const TOUR_VERSION = 1;
const STORAGE_PREFIX = 'tenantos.tour';
const MAX_STEP = 50;
const STATUSES = Object.freeze(['idle', 'in-progress', 'completed', 'dismissed']);

export const TOUR_STEPS = Object.freeze([
  {
    id: 'overview',
    title: 'Your workspace home',
    body: 'The dashboard shows workspace records, demo statistics and browser-local layout controls.',
    target: '[data-tour="overview"]',
    permission: null,
  },
  {
    id: 'layout',
    title: 'Arrange your dashboard',
    body: 'Use Edit layout to show, hide or reorder widgets. Changes stay in this browser.',
    target: '[data-tour="layout"]',
    permission: null,
  },
  {
    id: 'setup',
    title: 'Workspace launch checklist',
    body: 'Track local setup tasks here. Checklist progress is a browser reminder, not proof of server setup.',
    target: '.setup-checklist',
    permission: null,
  },
  {
    id: 'search',
    title: 'Find pages and actions',
    body: 'Press Ctrl+K or use Find a page to jump to pages and actions allowed for your role.',
    target: '[data-tour="command-search"]',
    permission: null,
  },
  {
    id: 'members',
    title: 'Manage members',
    body: 'Open Users to invite teammates and review membership. Demo changes stay in this browser.',
    target: '[data-tour="nav:/users"]',
    permission: 'users.read',
  },
  {
    id: 'roles',
    title: 'Review roles',
    body: 'Use Roles to inspect the permissions each workspace role grants.',
    target: '[data-tour="nav:/roles"]',
    permission: 'roles.read',
  },
  {
    id: 'branding',
    title: 'Workspace branding',
    body: 'Branding & features holds the workspace name, colours, logo preview and feature flags.',
    target: '[data-tour="nav:/settings"]',
    permission: 'branding.update',
  },
  {
    id: 'billing',
    title: 'Plan and usage',
    body: 'Billing shows subscription records, metered usage and the browser-local usage report.',
    target: '[data-tour="nav:/billing"]',
    permission: 'billing.read',
  },
  {
    id: 'account',
    title: 'Account and preferences',
    body: 'The account menu shows the current session, and opens Preferences and Help.',
    target: '[data-tour="account-menu"]',
    permission: null,
  },
]);

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function tourStorageKey({ tenantSlug, userKey, mode } = {}) {
  const tenant = String(tenantSlug || '').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'workspace';
  const account = String(userKey || '').replace(/[^a-zA-Z0-9._@-]/g, '').slice(0, 80) || 'anonymous';
  const safeMode = mode === 'live' ? 'live' : 'demo';
  return `${STORAGE_PREFIX}.v${TOUR_VERSION}.${safeMode}.${tenant}.${account}`;
}

export function defaultTourState() {
  return { version: TOUR_VERSION, status: 'idle', step: 0 };
}

export function normalizeTourState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.version !== TOUR_VERSION) {
    return defaultTourState();
  }
  const status = STATUSES.includes(raw.status) ? raw.status : 'idle';
  const step = Number.isSafeInteger(raw.step) ? Math.min(Math.max(raw.step, 0), MAX_STEP) : 0;
  return { version: TOUR_VERSION, status, step: status === 'idle' ? 0 : step };
}

export function loadTourState({ tenantSlug, userKey, mode, storage = defaultStorage() } = {}) {
  if (!storage) return { state: defaultTourState(), available: false, recovered: false };
  try {
    const raw = storage.getItem(tourStorageKey({ tenantSlug, userKey, mode }));
    if (!raw) return { state: defaultTourState(), available: true, recovered: false };
    const parsed = JSON.parse(raw);
    const state = normalizeTourState(parsed);
    return {
      state,
      available: true,
      recovered: JSON.stringify(parsed) !== JSON.stringify(state),
    };
  } catch {
    return { state: defaultTourState(), available: true, recovered: true };
  }
}

export function saveTourState({ tenantSlug, userKey, mode, state, storage = defaultStorage() } = {}) {
  if (!storage) return false;
  try {
    storage.setItem(
      tourStorageKey({ tenantSlug, userKey, mode }),
      JSON.stringify(normalizeTourState(state))
    );
    return true;
  } catch {
    return false;
  }
}

export function clearTourState({ tenantSlug, userKey, mode, storage = defaultStorage() } = {}) {
  if (!storage) return false;
  try {
    storage.removeItem(tourStorageKey({ tenantSlug, userKey, mode }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Select steps that are allowed by permission and have a visible target.
 * `targetExists(selector)` runs against the current DOM when called by the UI.
 */
export function resolveTourSteps({ can, targetExists, steps = TOUR_STEPS } = {}) {
  const canUse = typeof can === 'function' ? can : () => true;
  const exists = typeof targetExists === 'function' ? targetExists : () => false;
  return steps.filter((step) => {
    if (step.permission && !canUse(step.permission)) return false;
    return Boolean(exists(step.target));
  });
}

/** Tutorial progress is not proof that server configuration was completed. */
export function tourCompletionMessage() {
  return 'Tutorial viewed. This does not confirm server configuration.';
}
