import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// TenantProvider passes explicit hostname/search props in these tests.
vi.mock('../src/utils/hostname.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    resolveTenantHost: (options = {}) =>
      actual.resolveTenantHost({
        ...options,
        hostname: options.hostname ?? 'localhost',
        search: options.search ?? '',
      }),
  };
});

import { TenantProvider, useTenantContext } from '../src/contexts/TenantContext.jsx';
import { ThemeProvider } from '../src/contexts/ThemeContext.jsx';
import { apiSources } from '../src/services/apiClient.js';

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

function active(slug, name) {
  return jsonResponse({ success: true, data: { slug, name, status: 'active' } });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let current;

function Probe() {
  current = useTenantContext();
  return (
    <div>
      <span data-testid="status">{current.status}</span>
      <span data-testid="slug">{current.tenant?.slug || 'none'}</span>
      <span data-testid="name">{current.tenant?.name || 'none'}</span>
      <span data-testid="error">{current.error?.code || 'none'}</span>
    </div>
  );
}

function renderTenant(hostname) {
  return (
    <ThemeProvider>
      <TenantProvider hostname={hostname} search="">
        <Probe />
      </TenantProvider>
    </ThemeProvider>
  );
}

describe('tenant isolation and stale response handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.title = '';
    apiSources.clear();
  });

  it('shows no tenant content before verification completes', async () => {
    const pending = deferred();
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(pending.promise));

    render(renderTenant('acme.tenantos.local'));

    expect(screen.getByTestId('status').textContent).toBe('loading');
    expect(screen.getByTestId('slug').textContent).toBe('none');
    expect(screen.getByTestId('name').textContent).toBe('none');

    await act(async () => {
      pending.resolve(active('acme', 'Acme Technologies'));
      await pending.promise;
    });
  });

  it('ignores a late Acme response after switching to Globex', async () => {
    const acme = deferred();
    const globex = deferred();
    const fetchMock = vi.fn((url) =>
      url.includes('acme.tenantos.local') ? acme.promise : globex.promise
    );
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(renderTenant('acme.tenantos.local'));
    expect(screen.getByTestId('status').textContent).toBe('loading');

    rerender(renderTenant('globex.tenantos.local'));

    await act(async () => {
      globex.resolve(active('globex', 'Globex Logistics'));
      await globex.promise;
    });
    expect(screen.getByTestId('status').textContent).toBe('ready');
    expect(screen.getByTestId('slug').textContent).toBe('globex');
    expect(screen.getByTestId('name').textContent).toBe('Globex Logistics');

    // The old Acme response arrives late and must not overwrite Globex.
    await act(async () => {
      acme.resolve(active('acme', 'Acme Technologies'));
      await acme.promise;
    });

    expect(screen.getByTestId('status').textContent).toBe('ready');
    expect(screen.getByTestId('slug').textContent).toBe('globex');
    expect(screen.getByTestId('name').textContent).toBe('Globex Logistics');
  });

  it('does not show previous tenant name or title while a new tenant loads', async () => {
    const acme = deferred();
    const globex = deferred();
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => (url.includes('acme.tenantos.local') ? acme.promise : globex.promise))
    );

    const { rerender } = render(renderTenant('acme.tenantos.local'));
    await act(async () => {
      acme.resolve(active('acme', 'Acme Technologies'));
      await acme.promise;
    });
    expect(screen.getByTestId('name').textContent).toBe('Acme Technologies');
    expect(document.title).toContain('Acme Technologies');

    rerender(renderTenant('globex.tenantos.local'));

    expect(screen.getByTestId('status').textContent).toBe('loading');
    expect(screen.getByTestId('name').textContent).toBe('none');
    expect(document.title).toBe('TenantOS');

    await act(async () => {
      globex.resolve(active('globex', 'Globex Logistics'));
      await globex.promise;
    });
    expect(document.title).toContain('Globex Logistics');
  });

  it('ignores a late failure from a previous tenant', async () => {
    const acme = deferred();
    const globex = deferred();
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => (url.includes('acme.tenantos.local') ? acme.promise : globex.promise))
    );

    const { rerender } = render(renderTenant('acme.tenantos.local'));
    rerender(renderTenant('globex.tenantos.local'));

    await act(async () => {
      globex.resolve(active('globex', 'Globex Logistics'));
      await globex.promise;
    });
    await act(async () => {
      acme.reject(new TypeError('Failed to fetch'));
      await acme.promise.catch(() => {});
    });

    expect(screen.getByTestId('status').textContent).toBe('ready');
    expect(screen.getByTestId('slug').textContent).toBe('globex');
    expect(screen.getByTestId('error').textContent).toBe('none');
  });

  it('handles Acme to Globex to Acme transitions without stale data', async () => {
    const firstAcme = deferred();
    const globex = deferred();
    const secondAcme = deferred();
    let acmeCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        if (url.includes('globex.tenantos.local')) return globex.promise;
        acmeCount += 1;
        return acmeCount === 1 ? firstAcme.promise : secondAcme.promise;
      })
    );

    const { rerender } = render(renderTenant('acme.tenantos.local'));
    rerender(renderTenant('globex.tenantos.local'));
    rerender(renderTenant('acme.tenantos.local'));

    await act(async () => {
      secondAcme.resolve(active('acme', 'Acme Technologies'));
      await secondAcme.promise;
    });
    await act(async () => {
      firstAcme.resolve(active('acme', 'Old Acme Response'));
      await firstAcme.promise;
    });
    await act(async () => {
      globex.resolve(active('globex', 'Globex Logistics'));
      await globex.promise;
    });

    expect(screen.getByTestId('slug').textContent).toBe('acme');
    expect(screen.getByTestId('name').textContent).toBe('Acme Technologies');
  });

  it('does not use demo branding in live mode', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(active('acme', 'Acme Technologies'))
    );

    render(renderTenant('acme.tenantos.local'));
    await act(async () => {});

    expect(screen.getByTestId('status').textContent).toBe('ready');
    expect(current.branding).toBeNull();
    expect(current.plan).toBeNull();
    expect(current.featureFlags).toEqual({});
    expect(current.workspaceConfig.source).toBe('none');
  });

  it('clears old tenant source records on workspace change', async () => {
    const acme = deferred();
    const globex = deferred();
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => (url.includes('acme.tenantos.local') ? acme.promise : globex.promise))
    );

    const { rerender } = render(renderTenant('acme.tenantos.local'));
    expect(apiSources.getSnapshot().some((entry) => entry.tenantSlug === 'acme')).toBe(false);

    await act(async () => {
      acme.resolve(active('acme', 'Acme Technologies'));
      await acme.promise;
    });
    expect(apiSources.getSnapshot()).toEqual([
      expect.objectContaining({ tenantSlug: 'acme', path: '/tenant', source: 'live' }),
    ]);

    rerender(renderTenant('globex.tenantos.local'));

    expect(apiSources.getSnapshot().some((entry) => entry.tenantSlug === 'acme')).toBe(false);

    await act(async () => {
      globex.resolve(active('globex', 'Globex Logistics'));
      await globex.promise;
    });
    expect(apiSources.getSnapshot()).toEqual([
      expect.objectContaining({ tenantSlug: 'globex', path: '/tenant', source: 'live' }),
    ]);
  });

  it('aborts a pending tenant request when switching workspaces', async () => {
    const acme = deferred();
    const globex = deferred();
    const signals = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url, options) => {
        signals.push(options?.signal);
        return url.includes('acme.tenantos.local') ? acme.promise : globex.promise;
      })
    );

    const { rerender } = render(renderTenant('acme.tenantos.local'));
    rerender(renderTenant('globex.tenantos.local'));

    expect(signals[0].aborted).toBe(true);

    await act(async () => {
      globex.resolve(active('globex', 'Globex Logistics'));
      await globex.promise;
    });
    await act(async () => {
      acme.resolve(active('acme', 'Acme Technologies'));
      await acme.promise;
    });
    expect(screen.getByTestId('slug').textContent).toBe('globex');
  });
});
