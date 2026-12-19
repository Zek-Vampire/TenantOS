import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, sanitizePayload } from '../src/services/apiClient.js';

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

describe('apiClient payload sanitization', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('strips tenantId and databaseName at every depth', () => {
    const input = {
      email: 'ada@acme.local',
      roleId: 'role-admin',
      tenantId: 'ten_acme',
      databaseName: 'tenant_acme',
      meta: { keep: 1, databaseName: 'nested_db', tenant_id: 'ten_2' },
      list: [{ tenantId: 'ten_3', ok: true }],
    };

    expect(sanitizePayload(input)).toEqual({
      email: 'ada@acme.local',
      roleId: 'role-admin',
      meta: { keep: 1 },
      list: [{ ok: true }],
    });
    // The caller's object is never changed.
    expect(input.tenantId).toBe('ten_acme');
    expect(input.meta.databaseName).toBe('nested_db');
  });

  it('sends a clean body on the tenant-specific URL without a tenant header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: { user: { id: 'usr-1' } } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.post(
      '/users/invitations',
      { email: 'ada@acme.local', roleId: 'role-admin', tenantId: 'ten_acme', databaseName: 'tenant_acme' },
      { tenantSlug: 'acme' }
    );

    const [url, options] = fetchMock.mock.calls[0];
    const body = JSON.parse(options.body);
    expect(url).toBe('http://acme.tenantos.local:5000/api/v1/users/invitations');
    expect(body).toEqual({ email: 'ada@acme.local', roleId: 'role-admin' });
    expect(options.headers['X-Tenant-Slug']).toBeUndefined();
    expect(options.headers.Authorization).toBeUndefined();
  });

  it('returns the raw envelope when raw is requested', async () => {
    const envelope = {
      success: true,
      data: { slug: 'acme', name: 'Acme Technologies', status: 'active' },
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(envelope, 200));
    vi.stubGlobal('fetch', fetchMock);

    const result = await api.get('/tenant', { tenantSlug: 'acme', raw: true });

    expect(result).toEqual({ status: 200, payload: envelope });
  });

  it('maps backend validation details onto field errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Some details are not valid',
            details: [{ field: 'email', message: 'Already invited.' }],
          },
        },
        400
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      api.post('/users/invitations', { email: 'ada@acme.local' }, { tenantSlug: 'acme' })
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    try {
      await api.post('/users/invitations', { email: 'ada@acme.local' }, { tenantSlug: 'acme' });
    } catch (error) {
      expect(error.fieldErrors).toEqual({ email: 'Already invited.' });
    }
  });
});
