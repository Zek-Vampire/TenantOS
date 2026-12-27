import { featureApi as api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const usersService = {
  getUsers: ({ search, status, tenantSlug, signal } = {}) =>
    api.get(endpoints.users.list, { query: { search, status }, tenantSlug, signal }),
  inviteUser: ({ email, roleId, tenantSlug }) =>
    api.post(endpoints.users.invite, { email, roleId }, { tenantSlug }),
  updateUserRole: (userId, roleId, tenantSlug, expectedRole) =>
    api.patch(endpoints.users.detail(userId), { roleId, expectedRole }, { tenantSlug, mockOnly: true }),
  updateMembership: (userId, status, tenantSlug) =>
    api.patch(endpoints.users.detail(userId), { status }, { tenantSlug, mockOnly: true }),
  removeUser: (userId, tenantSlug) => api.delete(endpoints.users.detail(userId), { tenantSlug }),
};
