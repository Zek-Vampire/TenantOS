import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const permissionsService = {
  list: (tenantSlug) => api.get(endpoints.permissions.list, { tenantSlug }),
};
