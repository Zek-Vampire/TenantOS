import { featureApi as api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const billingService = {
  getSubscription: (tenantSlug, options = {}) =>
    api.get(endpoints.billing.subscription, { tenantSlug, signal: options?.signal }),
  getUsageMetrics: (tenantSlug, options = {}) =>
    api.get(endpoints.billing.usage, { tenantSlug, signal: options?.signal }),
  getInvoices: (tenantSlug, options = {}) =>
    api.get(endpoints.billing.invoices, {
      tenantSlug,
      query: {
        ...(options?.status ? { status: options.status } : {}),
        ...(Number.isSafeInteger(options?.limit) ? { limit: options.limit } : {}),
        ...(Number.isSafeInteger(options?.skip) ? { skip: options.skip } : {}),
      },
      signal: options?.signal,
    }),
};
