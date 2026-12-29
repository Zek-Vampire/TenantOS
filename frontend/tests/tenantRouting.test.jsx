import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Inject the simulated browser hostname. The real hostname parser still runs.
const host = vi.hoisted(() => ({ hostname: 'acme.tenantos.local', search: '' }));

vi.mock('../src/utils/hostname.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    resolveTenantHost: (options = {}) =>
      actual.resolveTenantHost({ ...options, hostname: host.hostname, search: host.search }),
  };
});

import AppRoutes from '../src/app/router.jsx';
import RootProviders from '../src/app/providers.jsx';
import { runMock } from '../src/services/mock/mockHandlers.js';

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

function tenantSuccess(slug, name) {
  return jsonResponse({
    success: true,
    data: { slug, name, status: 'active' },
  });
}

function renderAt(path = '/login') {
  return render(
    <RootProviders>
      <MemoryRouter
        initialEntries={[path]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <AppRoutes />
      </MemoryRouter>
    </RootProviders>
  );
}

describe('Week 1 tenant routing with verified backend identity', () => {
  beforeEach(() => {
    localStorage.clear();
    host.hostname = 'acme.tenantos.local';
    host.search = '';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('shows the Acme login shell from backend metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue(tenantSuccess('acme', 'Acme'));
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy());
    expect(screen.getByText('Acme')).toBeTruthy();
    expect(screen.getByText('acme.tenantos.local')).toBeTruthy();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('http://acme.tenantos.local:5000/api/v1/tenant');
    expect(options.headers['X-Tenant-Slug']).toBeUndefined();
    expect(url).not.toContain('/tenant/context');
  });

  it('shows the Globex login shell from backend metadata', async () => {
    host.hostname = 'globex.tenantos.local';
    const fetchMock = vi.fn().mockResolvedValue(tenantSuccess('globex', 'Globex'));
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy());
    expect(screen.getByText('Globex')).toBeTruthy();
    expect(screen.getByText('globex.tenantos.local')).toBeTruthy();
    expect(fetchMock.mock.calls[0][0]).toBe('http://globex.tenantos.local:5000/api/v1/tenant');
  });

  it('shows the Acme login shell from acme.localhost in development', async () => {
    host.hostname = 'acme.localhost';
    const fetchMock = vi.fn().mockResolvedValue(tenantSuccess('acme', 'Acme'));
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy());
    expect(screen.getByText('Acme')).toBeTruthy();
    expect(screen.getByText('acme.localhost')).toBeTruthy();
    expect(fetchMock.mock.calls[0][0]).toBe('http://acme.tenantos.local:5000/api/v1/tenant');
    expect(fetchMock.mock.calls[0][1].headers['X-Tenant-Slug']).toBeUndefined();
  });

  it('shows the Globex login shell from globex.localhost in development', async () => {
    host.hostname = 'globex.localhost';
    const fetchMock = vi.fn().mockResolvedValue(tenantSuccess('globex', 'Globex'));
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy());
    expect(screen.getByText('Globex')).toBeTruthy();
    expect(screen.getByText('globex.localhost')).toBeTruthy();
  });

  it('resolves ?tenant=acme on localhost in development', async () => {
    host.hostname = 'localhost';
    host.search = '?tenant=acme';
    const fetchMock = vi.fn().mockResolvedValue(tenantSuccess('acme', 'Acme'));
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy());
    expect(screen.getByText('Acme')).toBeTruthy();
    expect(screen.getByText('acme.localhost')).toBeTruthy();
    expect(screen.getByText(/this slug comes from \?tenant=/)).toBeTruthy();
    expect(fetchMock.mock.calls[0][0]).toBe('http://acme.tenantos.local:5000/api/v1/tenant');
  });

  it('resolves ?tenant=globex on localhost in development', async () => {
    host.hostname = 'localhost';
    host.search = '?tenant=globex';
    const fetchMock = vi.fn().mockResolvedValue(tenantSuccess('globex', 'Globex'));
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy());
    expect(screen.getByText('Globex')).toBeTruthy();
    expect(screen.getByText('globex.localhost')).toBeTruthy();
    expect(fetchMock.mock.calls[0][0]).toBe('http://globex.tenantos.local:5000/api/v1/tenant');
  });

  it('shows Workspace not found for an unknown .localhost tenant', async () => {
    host.hostname = 'unknown.localhost';
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { success: false, error: { code: 'TENANT_NOT_FOUND', message: 'Tenant not found' } },
        404
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText('Workspace not found')).toBeTruthy());
    expect(screen.getByText('TENANT_NOT_FOUND')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('shows the workspace launcher on the bare base domain without a tenant call', () => {
    host.hostname = 'tenantos.local';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    expect(screen.getByText('Choose a workspace')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows Workspace not found for a backend 404 TENANT_NOT_FOUND', async () => {
    host.hostname = 'unknown.tenantos.local';
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { success: false, error: { code: 'TENANT_NOT_FOUND', message: 'Tenant not found' } },
        404
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText('Workspace not found')).toBeTruthy());
    expect(screen.getByText('TENANT_NOT_FOUND')).toBeTruthy();
    expect(screen.getByText('Tenant not found')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows Workspace unavailable for a backend 403 TENANT_INACTIVE', async () => {
    host.hostname = 'suspended.tenantos.local';
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { success: false, error: { code: 'TENANT_INACTIVE', message: 'Tenant is not active' } },
        403
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText('Workspace unavailable')).toBeTruthy());
    expect(screen.getByText('TENANT_INACTIVE')).toBeTruthy();
    expect(screen.getByText('Tenant is not active')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('shows Workspace unavailable for any backend 403', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { success: false, error: { code: 'FORBIDDEN', message: 'Tenant access is forbidden' } },
        403
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText('Workspace unavailable')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('does not confuse a missing endpoint with an unknown tenant', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: { code: 'NOT_FOUND', message: 'Route GET /api/v1/tenant not found' },
        },
        404
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText('Cannot load workspace')).toBeTruthy());
    expect(screen.getByText('TENANT_ENDPOINT_MISSING')).toBeTruthy();
    expect(screen.queryByText('Workspace not found')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('shows a backend error in live mode instead of mock success on connection failure', async () => {
    host.hostname = 'acme.tenantos.local';
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText('Cannot load workspace')).toBeTruthy());
    expect(screen.getByText(/Cannot reach the server/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/tenant');
  });

  it('shows a retry action after a backend connection failure', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(tenantSuccess('acme', 'Acme'));
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    const retry = await screen.findByRole('button', { name: 'Try again' });
    fireEvent.click(retry);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy());
    expect(screen.getByText('Acme')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects an invalid hostname without a tenant shell or request', () => {
    host.hostname = 'bad_slug.tenantos.local';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    expect(screen.getByText('Not a workspace address')).toBeTruthy();
    expect(screen.getByText('INVALID_HOSTNAME')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a nested subdomain without a tenant shell or request', () => {
    host.hostname = 'a.b.tenantos.local';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    expect(screen.getByText('Not a workspace address')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a reserved subdomain without a tenant shell or request', () => {
    host.hostname = 'www.tenantos.local';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    expect(screen.getByText('Not a workspace address')).toBeTruthy();
    expect(screen.getByText('RESERVED_SUBDOMAIN')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an unsupported domain with an unsupported-domain state', () => {
    host.hostname = 'preview.example.com';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    expect(screen.getByText('Unsupported domain')).toBeTruthy();
    expect(screen.getByText('UNSUPPORTED_DOMAIN')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows an invalid workspace response for a mismatched slug and no retry', async () => {
    host.hostname = 'acme.tenantos.local';
    const fetchMock = vi.fn().mockResolvedValue(tenantSuccess('globex', 'Globex'));
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText('Invalid workspace response')).toBeTruthy());
    expect(screen.getByText('INVALID_TENANT_RESPONSE')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('rejects a response with unexpected identity fields such as id', async () => {
    host.hostname = 'acme.tenantos.local';
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        data: { id: 'tenant-acme-001', slug: 'acme', name: 'Acme', status: 'active' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText('Invalid workspace response')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('shows inactive for a valid 200 response with status inactive', async () => {
    host.hostname = 'acme.tenantos.local';
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, data: { slug: 'acme', name: 'Acme', status: 'inactive' } })
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText('Workspace unavailable')).toBeTruthy());
    expect(screen.getByText('TENANT_INACTIVE')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it.each([
    ['TENANT_REQUIRED', 400, 'Choose a workspace'],
    ['UNSUPPORTED_DOMAIN', 400, 'Unsupported domain'],
    ['MISSING_HOSTNAME', 400, 'Hostname missing'],
    ['INVALID_HOSTNAME', 400, 'Not a workspace address'],
    ['RESERVED_SUBDOMAIN', 403, 'Not a workspace address'],
  ])('maps %s to its address error state', async (code, status, title) => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: false, error: { code, message: `Server says ${code}` } }, status)
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText(title)).toBeTruthy());
    expect(screen.getByText(code)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it.each([
    ['TENANT_CONTAINER_UNAVAILABLE', 'Workspace temporarily unavailable'],
    ['TENANT_REPOSITORY_FAILURE', 'Workspace lookup unavailable'],
  ])('maps 503 %s to a retryable service state', async (code, title) => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: false, error: { code, message: `Server says ${code}` } }, 503)
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/login');

    await waitFor(() => expect(screen.getByText(title)).toBeTruthy());
    expect(screen.getByText(code)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });
});

describe('mock GET /tenant fixtures', () => {
  beforeEach(() => localStorage.clear());

  it('returns active Acme and Globex mock tenants', () => {
    expect(runMock({ method: 'GET', path: '/tenant', tenantSlug: 'acme' })).toMatchObject({
      slug: 'acme',
      status: 'active',
    });
    expect(runMock({ method: 'GET', path: '/tenant', tenantSlug: 'globex' })).toMatchObject({
      slug: 'globex',
      status: 'active',
    });
  });

  it('rejects an unknown mock slug with TENANT_NOT_FOUND', () => {
    expect(() => runMock({ method: 'GET', path: '/tenant', tenantSlug: 'unknown' })).toThrowError(
      expect.objectContaining({ status: 404, code: 'TENANT_NOT_FOUND' })
    );
  });

  it('rejects the suspended mock fixture with TENANT_INACTIVE', () => {
    expect(() => runMock({ method: 'GET', path: '/tenant', tenantSlug: 'suspended' })).toThrowError(
      expect.objectContaining({ status: 403, code: 'TENANT_INACTIVE' })
    );
  });
});
