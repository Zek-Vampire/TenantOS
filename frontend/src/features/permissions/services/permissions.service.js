import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const permissionsService = {
  /** Catalogue grouped by resource: { items, groups: [{ resource, label, permissions }] }. */
  getPermissions: (tenantSlug) => api.get(endpoints.permissions.list, { tenantSlug }),
};
