import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const permissionsService = {
  async list({ tenantId }) {
    const result = await api.get(endpoints.rbac.permissions, { tenantSlug: tenantId });
    return result.data?.permissions || [];
  },
};