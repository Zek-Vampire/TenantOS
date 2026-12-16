import { describe, expect, it } from 'vitest';
import {
  BASE_DOMAIN,
  classifyHost,
  resolveTenantHost,
  resolveTenantSlug,
} from '../src/utils/hostname.js';

describe('resolveTenantSlug / classifyHost (Week 1 hostname rules)', () => {
  it('resolves Acme and Globex hostnames', () => {
    expect(resolveTenantSlug({ hostname: 'acme.tenantos.local' })).toBe('acme');
    expect(resolveTenantSlug({ hostname: 'globex.tenantos.local' })).toBe('globex');
    expect(classifyHost('acme.tenantos.local')).toMatchObject({ type: 'tenant', slug: 'acme' });
    expect(classifyHost('globex.tenantos.local')).toMatchObject({ type: 'tenant', slug: 'globex' });
  });

  it('returns no tenant on the bare base domain', () => {
    expect(BASE_DOMAIN).toBe('tenantos.local');
    expect(resolveTenantSlug({ hostname: 'tenantos.local' })).toBeNull();
    expect(classifyHost('tenantos.local')).toMatchObject({ type: 'root' });
  });

  it('normalizes case, a port and a trailing root dot', () => {
    expect(resolveTenantSlug({ hostname: 'ACME.tenantos.local:5173' })).toBe('acme');
    expect(resolveTenantSlug({ hostname: 'globex.tenantos.local:3000' })).toBe('globex');
    expect(resolveTenantSlug({ hostname: 'acme.tenantos.local.' })).toBe('acme');
    expect(resolveTenantSlug({ hostname: ' acme.tenantos.local ' })).toBe('acme');
  });

  it('rejects nested subdomains like the backend parser', () => {
    expect(resolveTenantSlug({ hostname: 'a.b.tenantos.local' })).toBeNull();
    expect(classifyHost('a.b.tenantos.local')).toMatchObject({
      type: 'invalid',
      code: 'INVALID_HOSTNAME',
    });
  });

  it('rejects reserved labels', () => {
    for (const label of ['www', 'api', 'admin', 'app']) {
      expect(resolveTenantSlug({ hostname: `${label}.tenantos.local` })).toBeNull();
      expect(classifyHost(`${label}.tenantos.local`)).toMatchObject({
        type: 'invalid',
        code: 'RESERVED_SUBDOMAIN',
      });
    }
  });

  it('rejects invalid hostnames and labels', () => {
    for (const hostname of [
      '',
      'localhost:5173',
      '127.0.0.1:5173',
      '[::1]:5173',
      'bad_slug.tenantos.local',
      '-acme.tenantos.local',
      'acme-.tenantos.local',
      'acme.tenantos.local:abc',
      'acme.tenantos.local:99999',
      'http://acme.tenantos.local',
      'acme.tenantos.local/path',
      'acme..tenantos.local',
    ]) {
      expect(resolveTenantSlug({ hostname })).toBeNull();
    }
    expect(classifyHost('bad_slug.tenantos.local')).toMatchObject({
      type: 'invalid',
      code: 'INVALID_HOSTNAME',
    });
    expect(classifyHost('127.0.0.1:5173')).toMatchObject({
      type: 'invalid',
      code: 'INVALID_HOSTNAME',
    });
  });

  it('treats localhost and foreign preview hosts as unsupported, not tenants', () => {
    expect(classifyHost('localhost:3000')).toMatchObject({ type: 'unsupported' });
    expect(classifyHost('preview.example.com')).toMatchObject({ type: 'unsupported' });
    expect(resolveTenantSlug({ hostname: 'localhost:3000' })).toBeNull();
    expect(resolveTenantSlug({ hostname: 'preview.example.com' })).toBeNull();
  });

  it('allows ?tenant= only when explicitly enabled for development', () => {
    expect(
      resolveTenantSlug({ hostname: 'preview.example.com', search: '?tenant=acme' })
    ).toBeNull();
    expect(
      resolveTenantSlug({
        hostname: 'preview.example.com',
        search: '?tenant=acme',
        allowDevOverride: true,
      })
    ).toBe('acme');
    expect(
      resolveTenantHost({
        hostname: 'tenantos.local',
        search: '?tenant=Globex',
        allowDevOverride: true,
      })
    ).toMatchObject({ slug: 'globex', devOverride: true, source: 'dev-override' });
  });

  it('never lets ?tenant= override a hostname tenant or an invalid host', () => {
    expect(
      resolveTenantHost({
        hostname: 'acme.tenantos.local',
        search: '?tenant=globex',
        allowDevOverride: true,
      })
    ).toMatchObject({ slug: 'acme', devOverride: false, source: 'hostname' });
    expect(
      resolveTenantSlug({
        hostname: 'a.b.tenantos.local',
        search: '?tenant=globex',
        allowDevOverride: true,
      })
    ).toBeNull();
    expect(
      resolveTenantSlug({
        hostname: 'www.tenantos.local',
        search: '?tenant=globex',
        allowDevOverride: true,
      })
    ).toBeNull();
    expect(
      resolveTenantSlug({
        hostname: 'tenantos.local',
        search: '?tenant=Bad_Slug',
        allowDevOverride: true,
      })
    ).toBeNull();
  });
});
