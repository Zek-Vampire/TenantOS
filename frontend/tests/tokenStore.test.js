import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEMO_ACCOUNT_PREFIX,
  clearSession,
  demoAccountStore,
  migrateLegacyAuthStorage,
  tokenStore,
} from '../src/services/tokenStore.js';

describe('Phase 3A token storage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    tokenStore.clearAll();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    tokenStore.clearAll();
  });

  it('keeps access tokens in memory per tenant and never in localStorage', () => {
    const acmeGeneration = tokenStore.set('acme', 'access-acme');
    const globexGeneration = tokenStore.set('globex', 'access-globex');

    expect(tokenStore.get('acme')).toBe('access-acme');
    expect(tokenStore.get('globex')).toBe('access-globex');
    expect(tokenStore.get('other')).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(acmeGeneration).toBe(1);
    expect(globexGeneration).toBe(1);

    const nextGeneration = tokenStore.set('acme', 'access-acme-2');
    expect(nextGeneration).toBe(2);
    expect(tokenStore.getGeneration('acme')).toBe(2);
    expect(tokenStore.getGeneration('globex')).toBe(1);
  });

  it('starts sessions explicitly and clears only the affected tenant', () => {
    tokenStore.set('acme', 'access-acme');
    tokenStore.set('globex', 'access-globex');
    demoAccountStore.set('acme', 'admin@acme.tenantos.local');
    demoAccountStore.set('globex', 'admin@globex.tenantos.local');
    localStorage.setItem('tenantos.theme', 'dark');

    const before = tokenStore.getGeneration('acme');
    const generation = clearSession('acme');

    expect(generation).toBe(before + 1);
    expect(tokenStore.get('acme')).toBeNull();
    expect(demoAccountStore.get('acme')).toBeNull();
    expect(tokenStore.get('globex')).toBe('access-globex');
    expect(demoAccountStore.get('globex')).toBe('admin@globex.tenantos.local');
    expect(localStorage.getItem('tenantos.theme')).toBe('dark');
    expect(tokenStore.beginSession('acme')).toBe(generation + 1);
    expect(tokenStore.get('acme')).toBeNull();
  });

  it('stores only a validated demo email reference under the demo namespace', () => {
    demoAccountStore.set('acme', JSON.stringify({ email: 'admin@acme.local' }));
    expect(localStorage.getItem(`${DEMO_ACCOUNT_PREFIX}acme`)).toBeNull();
    demoAccountStore.set('acme', '  admin@acme.tenantos.local ');
    expect(localStorage.getItem(`${DEMO_ACCOUNT_PREFIX}acme`)).toBe('admin@acme.tenantos.local');
    expect(demoAccountStore.get('acme')).toBe('admin@acme.tenantos.local');
    expect(localStorage.getItem('tenantos.demo.account.globex')).toBeNull();

    localStorage.setItem(`${DEMO_ACCOUNT_PREFIX}acme`, '{"email":"admin@acme.local","permissions":["billing.read"]}');
    expect(demoAccountStore.get('acme')).toBeNull();
    expect(localStorage.getItem(`${DEMO_ACCOUNT_PREFIX}acme`)).toBeNull();

    localStorage.setItem(`${DEMO_ACCOUNT_PREFIX}acme`, '{"token":"leak"}');
    expect(demoAccountStore.get('acme')).toBeNull();
  });

  it('removes legacy auth keys idempotently and preserves unrelated preferences', () => {
    localStorage.setItem('tenantos.token.acme', 'old-access');
    localStorage.setItem('tenantos.refresh.acme', 'old-refresh');
    localStorage.setItem('tenantos.user.acme', '{"id":"u1"}');
    localStorage.setItem('tenantos.token.globex', 'old-access-globex');
    localStorage.setItem('tenantos.theme', 'dark');
    localStorage.setItem('tenantos.sidebar.collapsed', 'true');
    localStorage.setItem('tenantos.mockdb.v2', '{"acme":{}}');
    sessionStorage.setItem('tenantos.token.acme', 'old-session-access');
    sessionStorage.setItem('tenantos.user.acme', 'old-profile');
    sessionStorage.setItem('unrelated.session', 'keep');

    migrateLegacyAuthStorage();
    migrateLegacyAuthStorage();

    expect(localStorage.getItem('tenantos.token.acme')).toBeNull();
    expect(localStorage.getItem('tenantos.refresh.acme')).toBeNull();
    expect(localStorage.getItem('tenantos.user.acme')).toBeNull();
    expect(localStorage.getItem('tenantos.token.globex')).toBeNull();
    expect(sessionStorage.getItem('tenantos.token.acme')).toBeNull();
    expect(sessionStorage.getItem('tenantos.user.acme')).toBeNull();
    expect(localStorage.getItem('tenantos.theme')).toBe('dark');
    expect(localStorage.getItem('tenantos.sidebar.collapsed')).toBe('true');
    expect(localStorage.getItem('tenantos.mockdb.v2')).toBe('{"acme":{}}');
    expect(sessionStorage.getItem('unrelated.session')).toBe('keep');
  });

  it('clears demo references only when requested (live mode migration)', () => {
    demoAccountStore.set('acme', 'admin@acme.tenantos.local');
    localStorage.setItem('tenantos.token.acme', 'old');

    migrateLegacyAuthStorage({ clearDemoAccounts: false });
    expect(demoAccountStore.get('acme')).toBe('admin@acme.tenantos.local');
    expect(localStorage.getItem('tenantos.token.acme')).toBeNull();

    migrateLegacyAuthStorage({ clearDemoAccounts: true });
    expect(demoAccountStore.get('acme')).toBeNull();
  });

  it('cleans session storage even when the local storage getter throws', () => {
    sessionStorage.setItem('tenantos.token.acme', 'legacy');
    tokenStore.set('acme', 'memory');
    vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    migrateLegacyAuthStorage();
    expect(sessionStorage.getItem('tenantos.token.acme')).toBeNull();
    clearSession('acme');
    expect(tokenStore.get('acme')).toBeNull();
  });

  it('handles blocked or failing storage without throwing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(() => demoAccountStore.set('acme', 'admin@acme.tenantos.local')).not.toThrow();
    expect(demoAccountStore.get('acme')).toBeNull();
    expect(() => demoAccountStore.clear('acme')).not.toThrow();
    expect(() => migrateLegacyAuthStorage({ clearDemoAccounts: true })).not.toThrow();
    expect(() => clearSession('acme')).not.toThrow();

    // In-memory credentials still work when persistent storage is unavailable.
    tokenStore.set('acme', 'in-memory-token');
    expect(tokenStore.get('acme')).toBe('in-memory-token');
  });
});
