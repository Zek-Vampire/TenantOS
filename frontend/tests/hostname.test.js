import { describe, expect, it } from 'vitest';
import { resolveTenantSlug, BASE_DOMAIN } from '../src/utils/hostname.js';

describe('resolveTenantSlug', () => {
  it('reads a tenant from a single-label subdomain', () => {
    expect(resolveTenantSlug({ hostname: 'acme.tenantos.local' })).toBe('acme');
    expect(resolveTenantSlug({ hostname: 'globex.tenantos.local' })).toBe('globex');
  });

  it('returns null on the bare base domain', () => {
    expect(BASE_DOMAIN).toBe('tenantos.local');
    expect(resolveTenantSlug({ hostname: 'tenantos.local' })).toBeNull();
  });

  it('rejects nested subdomains like the backend parser', () => {
    expect(resolveTenantSlug({ hostname: 'a.b.tenantos.local' })).toBeNull();
  });

  it('accepts a custom port and lowercases the host', () => {
    expect(resolveTenantSlug({ hostname: 'ACME.tenantos.local:5173' })).toBe('acme');
    expect(resolveTenantSlug({ hostname: 'globex.tenantos.local:3000' })).toBe('globex');
  });

  it('rejects reserved labels, localhost and IP addresses', () => {
    expect(resolveTenantSlug({ hostname: 'www.tenantos.local' })).toBeNull();
    expect(resolveTenantSlug({ hostname: 'api.tenantos.local' })).toBeNull();
    expect(resolveTenantSlug({ hostname: 'localhost:5173' })).toBeNull();
    expect(resolveTenantSlug({ hostname: '127.0.0.1:5173' })).toBeNull();
  });

  it('prefers ?tenant= for preview hosts', () => {
    expect(resolveTenantSlug({ hostname: 'preview.example.com', search: '?tenant=Acme' })).toBe('acme');
    expect(resolveTenantSlug({ hostname: 'a.b.tenantos.local', search: '?tenant=globex' })).toBe('globex');
  });
});
