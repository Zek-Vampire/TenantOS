import { featureApi as api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const dashboardService = {
  getStats: (tenantSlug, options = {}) =>
    api.get(endpoints.dashboard.stats, { tenantSlug, signal: options?.signal }),
  getActivity: (tenantSlug, options = {}) =>
    api.get(endpoints.dashboard.activity, { tenantSlug, signal: options?.signal }),
};
