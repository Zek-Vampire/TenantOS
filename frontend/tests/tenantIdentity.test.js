import { describe, expect, it } from 'vitest';
import { validateTenantIdentityResponse } from '../src/utils/tenantIdentity.js';

function envelope(data, extra = {}) {
  return { success: true, data, ...extra };
}

describe('tenant identity response validation (GET /tenant contract)', () => {
  it('accepts a valid active response without id', () => {
    expect(
      validateTenantIdentityResponse(
        envelope({ slug: 'acme', name: 'Acme Technologies', status: 'active' }),
        { requestedSlug: 'acme' }
      )
    ).toEqual({ slug: 'acme', name: 'Acme Technologies', status: 'active' });
  });

  it('rejects a missing slug', () => {
    expect(() =>
      validateTenantIdentityResponse(envelope({ name: 'Acme', status: 'active' }), {
        requestedSlug: 'acme',
      })
    ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
  });

  it('rejects a missing name or blank name', () => {
    for (const name of [undefined, '', '   ', 42, null]) {
      expect(() =>
        validateTenantIdentityResponse(envelope({ slug: 'acme', name, status: 'active' }), {
          requestedSlug: 'acme',
        })
      ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
    }
  });

  it('rejects a missing status instead of defaulting to active', () => {
    expect(() =>
      validateTenantIdentityResponse(envelope({ slug: 'acme', name: 'Acme' }), {
        requestedSlug: 'acme',
      })
    ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
  });

  it('rejects incorrect field types', () => {
    for (const data of [
      { slug: 123, name: 'Acme', status: 'active' },
      { slug: 'acme', name: 'Acme', status: true },
      { slug: 'Bad_Slug', name: 'Acme', status: 'active' },
      { slug: 'www', name: 'Acme', status: 'active' },
    ]) {
      expect(() =>
        validateTenantIdentityResponse(envelope(data), { requestedSlug: data.slug })
      ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
    }
  });

  it('rejects a different returned slug', () => {
    expect(() =>
      validateTenantIdentityResponse(
        envelope({ slug: 'globex', name: 'Globex', status: 'active' }),
        { requestedSlug: 'acme' }
      )
    ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
  });

  it('rejects invalid response envelopes', () => {
    for (const payload of [
      envelope([]),
      envelope(null),
      envelope('acme'),
      { success: false, data: { slug: 'acme', name: 'Acme', status: 'active' } },
      { success: 'true', data: { slug: 'acme', name: 'Acme', status: 'active' } },
      { data: { slug: 'acme', name: 'Acme', status: 'active' } },
      { success: true },
      'ok',
    ]) {
      expect(() =>
        validateTenantIdentityResponse(payload, { requestedSlug: 'acme' })
      ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
    }
  });

  it('rejects a null response and an array response', () => {
    expect(() =>
      validateTenantIdentityResponse(null, { requestedSlug: 'acme' })
    ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
    expect(() =>
      validateTenantIdentityResponse([{ slug: 'acme', name: 'Acme', status: 'active' }], {
        requestedSlug: 'acme',
      })
    ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
  });

  it('rejects an inactive tenant', () => {
    expect(() =>
      validateTenantIdentityResponse(
        envelope({ slug: 'acme', name: 'Acme', status: 'inactive' }),
        { requestedSlug: 'acme' }
      )
    ).toThrowError(expect.objectContaining({ code: 'TENANT_INACTIVE', status: 403 }));
  });

  it('rejects unexpected identity fields such as id, branding or plan', () => {
    for (const extra of [
      { id: 'tenant-acme-001' },
      { tenantId: 'tenant-acme-001' },
      { branding: { primaryColor: '#4f46e5' } },
      { featureFlags: {} },
      { plan: 'growth' },
      { databaseName: 'tenant_acme' },
    ]) {
      expect(() =>
        validateTenantIdentityResponse(
          envelope({ slug: 'acme', name: 'Acme', status: 'active', ...extra }),
          { requestedSlug: 'acme' }
        )
      ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
    }
  });

  it('rejects a non-200 HTTP status', () => {
    expect(() =>
      validateTenantIdentityResponse(
        envelope({ slug: 'acme', name: 'Acme', status: 'active' }),
        { requestedSlug: 'acme', httpStatus: 201 }
      )
    ).toThrowError(expect.objectContaining({ code: 'INVALID_TENANT_RESPONSE' }));
  });
});
