import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const brandingService = {
  getTenant: (tenantSlug) => api.get(endpoints.tenant.current, { tenantSlug }),
  updateBranding: ({ branding, tenantSlug }) =>
    api.patch(endpoints.tenant.branding, branding, { tenantSlug }),
  updateFeatureFlags: ({ flags, tenantSlug }) =>
    api.patch(endpoints.tenant.featureFlags, flags, { tenantSlug }),
};
