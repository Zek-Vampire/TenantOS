import { useCallback, useEffect, useRef, useState } from 'react';

function isCancellation(error) {
  return Boolean(error?.isCancelled || error?.code === 'CANCELLED' || error?.name === 'AbortError');
}

/**
 * Small fetch helper for pages: gives status, data, error and a reload().
 * `loader` must be stable (wrap it in useCallback in the page). The loader
 * receives an AbortSignal for the current request.
 *
 * - Unmount and dependency changes abort the in-flight request.
 * - Old responses and old errors are ignored (no updates after unmount and no
 *   stale tenant data overwriting newer data).
 * - Data is cleared when the loader dependencies change (for example a tenant
 *   or filter change), but kept during an explicit reload of the same query.
 * - Intentional cancellation does not become an error state.
 */
export function useApiResource(loader, deps = []) {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [nonce, setNonce] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const depsKey = JSON.stringify(deps);
  const previousDepsKey = useRef(depsKey);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    if (previousDepsKey.current !== depsKey) {
      previousDepsKey.current = depsKey;
      setData(null);
    }

    setStatus('loading');
    setError(null);

    Promise.resolve()
      .then(() => loaderRef.current(controller.signal))
      .then((result) => {
        if (!active) return;
        setData(result);
        setStatus('ready');
      })
      .catch((err) => {
        if (!active || isCancellation(err)) return;
        setError(err);
        setStatus('error');
      });

    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((count) => count + 1), []);

  // Effects run after rendering. Hide the previous query during that first render.
  if (previousDepsKey.current !== depsKey) {
    return { data: null, status: 'loading', error: null, reload };
  }
  return { data, status, error, reload };
}
