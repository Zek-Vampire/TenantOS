import { featureApi as api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const billingService = {
  getSubscription: (tenantSlug, options = {}) =>
    api.get(endpoints.billing.subscription, { tenantSlug, signal: options?.signal }),
  getUsageMetrics: (tenantSlug, options = {}) =>
    api.get(endpoints.billing.usage, { tenantSlug, signal: options?.signal }),
};
