import { useSyncExternalStore } from 'react';
import { apiSources } from '../services/apiClient.js';

/** Per-path live/mock source list for the sidebar badge. */
export function useApiSources() {
  return useSyncExternalStore(apiSources.subscribe, apiSources.getSnapshot, apiSources.getSnapshot);
}
