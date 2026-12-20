import { featureApi as api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const rolesService = {
  getRoles: (tenantSlug, options = {}) =>
    api.get(endpoints.roles.list, { tenantSlug, signal: options?.signal }),
  createRole: ({ name, description, permissions, tenantSlug }) =>
    api.post(endpoints.roles.list, { name, description, permissions }, { tenantSlug }),
  updateRole: (roleId, payload, tenantSlug) =>
    api.put(endpoints.roles.detail(roleId), payload, { tenantSlug }),
  deleteRole: (roleId, tenantSlug) => api.delete(endpoints.roles.detail(roleId), { tenantSlug }),
};
