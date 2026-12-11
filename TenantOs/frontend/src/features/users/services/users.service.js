import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const usersService = {
  list: ({ search, status, tenantSlug } = {}) =>
    api.get(endpoints.users.list, { query: { search, status }, tenantSlug }),
  invite: ({ name, email, roleId, tenantSlug }) =>
    api.post(endpoints.users.invite, { name, email, roleId }, { tenantSlug }),
  update: ({ id, tenantSlug, ...patch }) =>
    api.patch(endpoints.users.detail(id), patch, { tenantSlug }),
  remove: ({ id, tenantSlug }) => api.delete(endpoints.users.detail(id), { tenantSlug }),
};
