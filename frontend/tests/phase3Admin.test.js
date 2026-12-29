import { describe, expect, it, vi, afterEach } from 'vitest';
import { orderMembers } from '../src/features/users/orderMembers.js';
import { normalizeSavedView } from '../src/features/users/pages/UsersPage.jsx';

const rows = [
  { id: '1', name: 'Zoe', role: 'Admin', status: 'active', lastActiveAt: '2026-12-10T10:00:00Z' },
  { id: '2', name: 'Amir', role: 'Viewer', status: 'invited', lastActiveAt: null },
  { id: '3', name: 'Élodie', role: 'Manager', status: 'suspended', lastActiveAt: '2026-12-01T10:00:00Z' },
  { id: '4', name: 'Amir', role: 'Admin', status: 'active', lastActiveAt: '2026-12-05T10:00:00Z' },
];

describe('Phase 3 member ordering', () => {
  it('sorts by role and status with stable ties', () => {
    expect(orderMembers(rows, 'ascending', 'role').map((row) => row.id)).toEqual(['1', '4', '3', '2']);
    expect(orderMembers(rows, 'descending', 'status').map((row) => row.id)).toEqual(['3', '2', '1', '4']);
  });

  it('sorts last-active dates with missing values last in both directions', () => {
    expect(orderMembers(rows, 'ascending', 'lastActiveAt').map((row) => row.id)).toEqual(['3', '4', '1', '2']);
    expect(orderMembers(rows, 'descending', 'lastActiveAt').map((row) => row.id)).toEqual(['1', '4', '3', '2']);
  });

  it('handles mixed-script names deterministically', () => {
    const mixed = [{ name: 'Zoë' }, { name: 'Amir' }, { name: 'Élodie' }, { name: '李' }];
    const first = orderMembers(mixed, 'ascending', 'name').map((row) => row.name);
    const second = orderMembers(mixed, 'ascending', 'name').map((row) => row.name);
    expect(first).toEqual(second);
  });
});

describe('Phase 3 saved-view validation', () => {
  it('rejects malformed values and strips unknown fields', () => {
    expect(normalizeSavedView(null)).toBeNull();
    expect(normalizeSavedView({ id: '', name: 'x' })).toBeNull();
    expect(normalizeSavedView({ id: 'v1', name: 'Active', status: 'bogus', role: 'role-admin', sortField: 'bogus', pageSize: 999, email: 'secret@example.test' })).toEqual({
      id: 'v1',
      name: 'Active',
      status: '',
      role: 'role-admin',
      sortField: 'name',
      sortDirection: '',
      pageSize: 10,
      createdAt: expect.any(Number),
    });
  });
});

describe('Phase 3 cross-tab refresh coordination', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses Web Locks when available and still performs one refresh request', async () => {
    const lockRequest = vi.fn((name, options, callback) => callback());
    vi.stubGlobal('navigator', { locks: { request: lockRequest } });
    const { createApiClient } = await import('../src/services/apiClient.js');
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ success: true, data: { accessToken: 'new-token', tokenType: 'Bearer', expiresIn: 3600 } }),
    });
    const client = createApiClient({
      useMocks: false,
      fetchImpl,
      liveAuth: true,
      baseUrlTemplate: 'https://acme.tenantos.local/api/v1',
      isLiveEndpoint: () => true,
    });
    const result = await client.refreshSession('acme', true);
    expect(result.accessToken).toBe('new-token');
    expect(lockRequest).toHaveBeenCalledWith('tenantos:refresh:acme', expect.any(Object), expect.any(Function));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('falls back safely when Web Locks is missing', async () => {
    vi.stubGlobal('navigator', {});
    const { createApiClient } = await import('../src/services/apiClient.js');
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ success: true, data: { accessToken: 'fallback-token', tokenType: 'Bearer', expiresIn: 3600 } }),
    });
    const client = createApiClient({
      useMocks: false,
      fetchImpl,
      liveAuth: true,
      baseUrlTemplate: 'https://acme.tenantos.local/api/v1',
      isLiveEndpoint: () => true,
    });
    const result = await client.refreshSession('acme', true);
    expect(result.accessToken).toBe('fallback-token');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
