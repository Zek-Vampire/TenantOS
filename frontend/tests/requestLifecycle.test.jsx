import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useApiResource } from '../src/hooks/useApiResource.js';
import StateFeedback from '../src/components/StateFeedback.jsx';
import { ApiError, cancelledError } from '../src/services/apiError.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let resource;
let reloadResource;

function ResourceProbe({ loader, deps }) {
  resource = useApiResource(loader, deps);
  reloadResource = resource.reload;
  return (
    <div>
      <span data-testid="status">{resource.status}</span>
      <span data-testid="data">{resource.data?.name || 'none'}</span>
      <span data-testid="error">{resource.error?.code || 'none'}</span>
    </div>
  );
}

describe('useApiResource request lifecycle', () => {
  it('aborts the old request on reload and ignores an out-of-order response', async () => {
    const first = deferred();
    const second = deferred();
    const signals = [];
    let call = 0;
    const loader = (signal) => {
      signals.push(signal);
      const current = call;
      call += 1;
      return current === 0 ? first.promise : second.promise;
    };

    render(<ResourceProbe loader={loader} deps={['acme']} />);

    await act(async () => {
      reloadResource();
      await Promise.resolve();
    });

    expect(signals[0].aborted).toBe(true);

    await act(async () => {
      second.resolve({ name: 'newest' });
      await second.promise;
    });
    await act(async () => {
      first.resolve({ name: 'stale' });
      await first.promise;
    });

    expect(screen.getByTestId('status').textContent).toBe('ready');
    expect(screen.getByTestId('data').textContent).toBe('newest');
  });

  it('ignores an obsolete error after a newer success', async () => {
    const first = deferred();
    const second = deferred();
    let call = 0;
    const loader = () => {
      const current = call;
      call += 1;
      return current === 0 ? first.promise : second.promise;
    };

    render(<ResourceProbe loader={loader} deps={['acme']} />);

    await act(async () => {
      reloadResource();
      await Promise.resolve();
    });
    await act(async () => {
      second.resolve({ name: 'newest' });
      await second.promise;
    });
    await act(async () => {
      first.reject(new ApiError({ status: 500, code: 'INTERNAL_ERROR', message: 'Old failure' }));
      await first.promise.catch(() => {});
    });

    expect(screen.getByTestId('status').textContent).toBe('ready');
    expect(screen.getByTestId('data').textContent).toBe('newest');
    expect(screen.getByTestId('error').textContent).toBe('none');
  });

  it('aborts the request and skips updates after unmount', async () => {
    const pending = deferred();
    const signals = [];
    const loader = (signal) => {
      signals.push(signal);
      return pending.promise;
    };

    const { unmount } = render(<ResourceProbe loader={loader} deps={['acme']} />);
    await act(async () => {});
    unmount();

    expect(signals[0].aborted).toBe(true);

    await act(async () => {
      pending.resolve({ name: 'late' });
      await pending.promise;
    });
    expect(screen.queryByTestId('data')).toBeNull();
  });

  it('does not turn intentional cancellation into an error state', async () => {
    const loader = () => Promise.reject(cancelledError('live'));

    render(<ResourceProbe loader={loader} deps={['acme']} />);

    await act(async () => {});
    expect(screen.getByTestId('error').textContent).toBe('none');
    expect(screen.getByTestId('status').textContent).not.toBe('error');
  });

  it('clears previous tenant data when the loader dependencies change', async () => {
    const acme = deferred();
    const globex = deferred();
    let call = 0;
    const tenantLoader = () => {
      const current = call;
      call += 1;
      return current === 0 ? acme.promise : globex.promise;
    };

    const { rerender } = render(<ResourceProbe loader={tenantLoader} deps={['acme']} />);
    await act(async () => {
      acme.resolve({ name: 'Acme users' });
      await acme.promise;
    });
    expect(screen.getByTestId('data').textContent).toBe('Acme users');

    rerender(<ResourceProbe loader={tenantLoader} deps={['globex']} />);

    expect(screen.getByTestId('status').textContent).toBe('loading');
    expect(screen.getByTestId('data').textContent).toBe('none');

    await act(async () => {
      globex.resolve({ name: 'Globex users' });
      await globex.promise;
    });
    expect(screen.getByTestId('data').textContent).toBe('Globex users');
  });
});

describe('error feedback and retry eligibility', () => {
  it('shows one alert and hides retry for non-retryable errors', () => {
    const { rerender } = render(
      <StateFeedback
        status="error"
        error={new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'Check the form.' })}
        onRetry={() => {}}
      />
    );

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

    rerender(
      <StateFeedback
        status="error"
        error={new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try later.' })}
        onRetry={() => {}}
      />
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
