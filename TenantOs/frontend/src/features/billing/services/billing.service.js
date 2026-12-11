import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const billingService = {
  usage: (tenantSlug) => api.get(endpoints.billing.usage, { tenantSlug }),
  invoices: (tenantSlug) => api.get(endpoints.billing.invoices, { tenantSlug }),
};
