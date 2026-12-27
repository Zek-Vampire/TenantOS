/**
 * Tenant-scoped authentication session storage.
 *
 * - Live access tokens are held in memory only, keyed by verified tenant slug.
 *   They are never written to localStorage, sessionStorage, IndexedDB or cookies.
 * - Only the browser handles the HttpOnly refresh cookie.
 * - Demo continuity uses a separate, demo-only reference (the demo account
 *   email) under `tenantos.demo.account.<slug>`. It is resolved against the
 *   current tenant's synthetic mock database and can never authorize a live
 *   session.
 * - Each tenant has a session generation number. Setting, beginning or clearing
 *   a session increments it, so older responses can be recognised and ignored.
 * - Legacy auth keys (`tenantos.token.*`, `tenantos.refresh.*`,
 *   `tenantos.user.*`) are removed safely. Unrelated preferences are preserved.
 */

const LEGACY_AUTH_PREFIXES = Object.freeze([
  'tenantos.token.',
  'tenantos.refresh.',
  'tenantos.user.',
]);

export const DEMO_ACCOUNT_PREFIX = 'tenantos.demo.account.';

const memoryTokens = new Map();
const generations = new Map();
const sessionStartedAt = new Map();
const rotationListeners = new Set();
const signedOut = new Set();

// A non-secret per-tab preference prevents a lingering cookie undoing logout.
export function suppressRestore(slug, blocked = true) {
  if (!slug) return;
  if (blocked) signedOut.add(slug);
  else signedOut.delete(slug);
  try {
    const key = 'tenantos.signedOut.' + slug;
    if (blocked) sessionStorage.setItem(key, '1');
    else sessionStorage.removeItem(key);
  } catch { /* memory fallback for this document */ }
}

export function restoreSuppressed(slug) {
  if (signedOut.has(slug)) return true;
  try { return sessionStorage.getItem('tenantos.signedOut.' + slug) === '1'; }
  catch { return true; }
}

function bumpGeneration(slug) {
  const next = (generations.get(slug) || 0) + 1;
  generations.set(slug, next);
  return next;
}

export const tokenStore = {
  /** Current in-memory access token for a tenant, or null. */
  get(slug) {
    if (!slug) return null;
    const entry = memoryTokens.get(slug);
    return entry && !this.isExpired(slug) ? entry.token : null;
  },
  deadline(slug) {
    return memoryTokens.get(slug)?.expiresAt ?? null;
  },
  isExpired(slug) {
    const deadline = this.deadline(slug);
    return deadline !== null && deadline <= Date.now();
  },
  /** Sets an in-memory access token and returns the new session generation. */
  set(slug, token, expiresIn) {
    if (!slug) return 0;
    const expiresAt = expiresIn === undefined ? null : Date.now() + expiresIn * 1000;
    if (typeof token === 'string' && token.trim() && (expiresAt === null ||
        (Number.isSafeInteger(expiresIn) && expiresIn > 0 && Number.isSafeInteger(expiresAt)))) {
      memoryTokens.set(slug, { token, expiresAt });
      sessionStartedAt.set(slug, Date.now());
    } else {
      memoryTokens.delete(slug);
      sessionStartedAt.delete(slug);
    }
    return bumpGeneration(slug);
  },
  // A rotation replaces a credential inside the same login generation.
  rotate(slug, generation, { accessToken, expiresIn }) {
    if (!slug || this.getGeneration(slug) !== generation) return false;
    const revision = this.revision(slug) + 1;
    if (!sessionStartedAt.has(slug)) sessionStartedAt.set(slug, Date.now());
    memoryTokens.set(slug, { token: accessToken, expiresAt: Date.now() + expiresIn * 1000, revision });
    rotationListeners.forEach(listener => listener(slug));
    return true;
  },
  revision(slug) {
    return memoryTokens.get(slug)?.revision ?? 0;
  },
  onRotation(listener) {
    rotationListeners.add(listener);
    return () => rotationListeners.delete(listener);
  },
  /** Clears the tenant token and invalidates the current session generation. */
  clear(slug) {
    if (!slug) return 0;
    memoryTokens.delete(slug);
    sessionStartedAt.delete(slug);
    return bumpGeneration(slug);
  },
  /** Starts a new session instance without an access token (for example demo). */
  beginSession(slug) {
    if (!slug) return 0;
    memoryTokens.delete(slug);
    sessionStartedAt.set(slug, Date.now());
    return bumpGeneration(slug);
  },
  /** Local time when the current session started, used to reject stale logout messages. */
  sessionStartedAt(slug) {
    return slug ? sessionStartedAt.get(slug) ?? null : null;
  },
  /** Current session generation for a tenant. Never derived from the token value. */
  getGeneration(slug) {
    if (!slug) return 0;
    return generations.get(slug) || 0;
  },
  /** Clears all in-memory tokens and invalidates every generation. */
  clearAll() {
    const slugs = new Set([...memoryTokens.keys(), ...generations.keys(), ...sessionStartedAt.keys()]);
    memoryTokens.clear();
    sessionStartedAt.clear();
    slugs.forEach((slug) => bumpGeneration(slug));
  },
};

function removeItemSafe(storage, key) {
  if (!storage || typeof key !== 'string') return;
  try {
    storage.removeItem(key);
  } catch {
    /* storage blocked */
  }
}

function validDemoEmail(value) {
  return value.length <= 254 && /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value);
}

function writeDemoAccount(slug, email) {
  if (!slug) return;
  try {
    const value = typeof email === 'string' ? email.trim() : '';
    if (validDemoEmail(value)) localStorage.setItem(DEMO_ACCOUNT_PREFIX + slug, value);
    else localStorage.removeItem(DEMO_ACCOUNT_PREFIX + slug);
  } catch {
    /* storage blocked: demo continuity is simply unavailable */
  }
}

/**
 * Demo-only account reference. Stores only the demo email, never a token,
 * password, permission array or serialized user profile.
 */
export const demoAccountStore = {
  get(slug) {
    if (!slug) return null;
    try {
      const raw = localStorage.getItem(DEMO_ACCOUNT_PREFIX + slug);
      if (!raw) return null;
      const value = String(raw).trim();
      if (!validDemoEmail(value)) {
        removeItemSafe(localStorage, DEMO_ACCOUNT_PREFIX + slug);
        return null;
      }
      return value;
    } catch {
      return null;
    }
  },
  set(slug, email) {
    writeDemoAccount(slug, email);
  },
  clear(slug) {
    writeDemoAccount(slug, null);
  },
};

function availableStorage(name) {
  try {
    return globalThis[name];
  } catch {
    // Browsers may reject access to the storage property itself.
    return null;
  }
}

function purgePrefixes(storage, prefixes) {
  if (!storage || !prefixes.length) return;
  try {
    const keys = [];
    const length = Number(storage.length) || 0;
    for (let index = 0; index < length; index += 1) {
      let key = null;
      try {
        key = storage.key(index);
      } catch {
        key = null;
      }
      if (typeof key === 'string' && prefixes.some((prefix) => key.startsWith(prefix))) {
        keys.push(key);
      }
    }
    keys.forEach((key) => removeItemSafe(storage, key));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Removes obsolete persisted authentication records without clearing unrelated
 * data (theme, sidebar preference, mock database, workspace settings).
 * Idempotent and safe when storage is blocked or malformed.
 * Old tokens are never migrated; a one-time sign-in is required.
 */
export function migrateLegacyAuthStorage({ clearDemoAccounts = false } = {}) {
  const storagePrefixes = clearDemoAccounts
    ? [...LEGACY_AUTH_PREFIXES, DEMO_ACCOUNT_PREFIX]
    : [...LEGACY_AUTH_PREFIXES];
  purgePrefixes(availableStorage('localStorage'), storagePrefixes);
  purgePrefixes(availableStorage('sessionStorage'), storagePrefixes);
}

/**
 * Clears all local authentication state for one tenant: in-memory token,
 * demo account reference and any legacy keys left for that tenant.
 * Unrelated tenants and application preferences are untouched.
 */
export function clearSession(slug) {
  if (!slug) return 0;
  const generation = tokenStore.clear(slug);
  const storages = [availableStorage('localStorage'), availableStorage('sessionStorage')];
  storages.forEach((storage) => {
    removeItemSafe(storage, DEMO_ACCOUNT_PREFIX + slug);
    LEGACY_AUTH_PREFIXES.forEach((prefix) => removeItemSafe(storage, prefix + slug));
  });
  return generation;
}
