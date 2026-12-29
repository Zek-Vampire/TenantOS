import { useMemo, useSyncExternalStore } from 'react';
import { apiSources } from '../services/apiClient.js';

/**
 * Live/mock source list for the sidebar badge, scoped to the current tenant.
 * Records from another tenant or a previous session are never returned.
 */
export function useApiSources(tenantSlug) {
  const sources = useSyncExternalStore(
    apiSources.subscribe,
    apiSources.getSnapshot,
    apiSources.getSnapshot
  );
  return useMemo(
    () => (tenantSlug ? sources.filter((entry) => entry.tenantSlug === tenantSlug) : []),
    [sources, tenantSlug]
  );
}
