/** Token and user session storage, scoped per tenant slug. */
const TOKEN_PREFIX = 'tenantos.token.';
const USER_PREFIX = 'tenantos.user.';

export const tokenStore = {
  get(slug) {
    if (!slug) return null;
    try {
      return localStorage.getItem(TOKEN_PREFIX + slug);
    } catch {
      return null;
    }
  },
  set(slug, token) {
    if (!slug) return;
    try {
      if (token) localStorage.setItem(TOKEN_PREFIX + slug, token);
      else localStorage.removeItem(TOKEN_PREFIX + slug);
    } catch {
      /* storage blocked */
    }
  },
  clear(slug) {
    this.set(slug, null);
  },
};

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
