import { featureApi as api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const brandingService = {
  /** @param {{primaryColor?: string, secondaryColor?: string, logoUrl?: string, workspaceName?: string}} payload */
  updateBranding: ({ tenantSlug, ...payload }) =>
    api.patch(endpoints.tenant.branding, payload, { tenantSlug }),
  getFeatureFlags: (tenantSlug, options = {}) =>
    api.get(endpoints.tenant.featureFlags, { tenantSlug, signal: options?.signal }),
  toggleFeatureFlag: (flagKey, enabled, tenantSlug) =>
    api.patch(endpoints.tenant.featureFlag(flagKey), { enabled }, { tenantSlug }),
};
