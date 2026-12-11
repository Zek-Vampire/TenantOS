import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const rolesService = {
  list: (tenantSlug) => api.get(endpoints.roles.list, { tenantSlug }),
  create: ({ name, description, permissions, tenantSlug }) =>
    api.post(endpoints.roles.list, { name, description, permissions }, { tenantSlug }),
  update: ({ id, name, description, permissions, tenantSlug }) =>
    api.put(endpoints.roles.detail(id), { name, description, permissions }, { tenantSlug }),
  remove: ({ id, tenantSlug }) => api.delete(endpoints.roles.detail(id), { tenantSlug }),
};
