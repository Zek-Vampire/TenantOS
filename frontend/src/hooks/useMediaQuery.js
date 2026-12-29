import { useCallback, useMemo, useSyncExternalStore } from 'react';

const fallback = () => false;

export function useMediaQuery(query) {
  const media = useMemo(() => typeof window === 'undefined' ? null : window.matchMedia?.(query), [query]);
  const subscribe = useCallback(listener => {
    media?.addEventListener('change', listener);
    return () => media?.removeEventListener('change', listener);
  }, [media]);
  return useSyncExternalStore(subscribe, () => media?.matches ?? false, fallback);
}
