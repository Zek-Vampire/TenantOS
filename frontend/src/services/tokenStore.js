/**
 * Token and user session storage, scoped per tenant slug.
 * The slug in the key keeps acme and globex sessions separate on one origin
 * family, so a token from Tenant A is never sent on Tenant B.
 */
const TOKEN_PREFIX = 'tenantos.token.';
const REFRESH_PREFIX = 'tenantos.refresh.';
const USER_PREFIX = 'tenantos.user.';

function makeStore(prefix) {
  return {
    get(slug) {
      if (!slug) return null;
      try {
        return localStorage.getItem(prefix + slug);
      } catch {
        return null;
      }
    },
    set(slug, token) {
      if (!slug) return;
      try {
        if (token) localStorage.setItem(prefix + slug, token);
        else localStorage.removeItem(prefix + slug);
      } catch {
        /* storage blocked */
      }
    },
    clear(slug) {
      this.set(slug, null);
    },
  };
}

export const tokenStore = makeStore(TOKEN_PREFIX);
export const refreshTokenStore = makeStore(REFRESH_PREFIX);

export const userStore = {
  get(slug) {
    if (!slug) return null;
    try {
      const raw = localStorage.getItem(USER_PREFIX + slug);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  set(slug, user) {
    if (!slug) return;
    try {
      if (user) localStorage.setItem(USER_PREFIX + slug, JSON.stringify(user));
      else localStorage.removeItem(USER_PREFIX + slug);
    } catch {
      /* storage blocked */
    }
  },
};

/** Clears both tokens and the cached user for one tenant. */
export function clearSession(slug) {
  tokenStore.clear(slug);
  refreshTokenStore.clear(slug);
  userStore.set(slug, null);
}
