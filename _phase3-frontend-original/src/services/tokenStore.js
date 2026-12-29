export const tokenStore = {
  store: new Map(),

  get(tenantSlug) {
    if (!tenantSlug) return null;
    return this.store.get(tenantSlug);
  },

  set(tenantSlug, token, expiresIn) {
    if (!tenantSlug || !token) return;
    const expiry = expiresIn ? Date.now() + expiresIn * 1000 : null;
    this.store.set(tenantSlug, { token, expiry });
  },

  isExpired(tenantSlug) {
    if (!tenantSlug) return true;
    const entry = this.store.get(tenantSlug);
    if (!entry || !entry.expiry) return true;
    return Date.now() >= entry.expiry;
  },

  clear(tenantSlug) {
    if (!tenantSlug) return;
    this.store.delete(tenantSlug);
  },

  beginSession(tenantSlug) {
    // No-op placeholder; actual session start happens on token store.
  },

  getGeneration(tenantSlug) {
    const entry = this.store.get(tenantSlug);
    return entry ? entry.expiry || 0 : null;
  },

  onRotation(callback) {
    // No-op for in-memory store
  },
};