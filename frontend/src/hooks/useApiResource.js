import { useCallback, useEffect, useRef, useState } from 'react';

function isCancellation(error) {
  return Boolean(error?.isCancelled || error?.code === 'CANCELLED' || error?.name === 'AbortError');
}

/**
 * @template T
 * @typedef {{status:'loading',data:T|null,error:null} |
 *           {status:'ready',data:T,error:null} |
 *           {status:'error',data:T|null,error:unknown}} LoadState
 */

/**
 * @template T
 * @param {(signal: AbortSignal) => Promise<T>} loader
 * @param {unknown[]} deps
 * @returns {LoadState<T> & {reload: () => void}}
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
  /** @type {[LoadState<T>, import('react').Dispatch<import('react').SetStateAction<LoadState<T>>>]} */
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [nonce, setNonce] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const depsKey = JSON.stringify(deps);
  const previousDepsKey = useRef(depsKey);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const changed = previousDepsKey.current !== depsKey;
    previousDepsKey.current = depsKey;
    setState(previous => ({
      status: 'loading', data: changed ? null : previous.data, error: null,
    }));

    Promise.resolve()
      .then(() => loaderRef.current(controller.signal))
      .then((result) => {
        if (!active) return;
        setState({ status: 'ready', data: result, error: null });
      })
      .catch((err) => {
        if (!active || isCancellation(err)) return;
        setState(previous => ({ status: 'error', data: previous.data, error: err }));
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
  return { ...state, reload };
}
