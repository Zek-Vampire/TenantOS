import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const billingService = {
  getSubscription: (tenantSlug) => api.get(endpoints.billing.subscription, { tenantSlug }),
  getUsageMetrics: (tenantSlug) => api.get(endpoints.billing.usage, { tenantSlug }),
};
