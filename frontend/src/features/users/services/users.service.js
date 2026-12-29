import { featureApi as api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const usersService = {
  getUsers: ({ search, status, tenantSlug, signal } = {}) =>
    api.get(endpoints.users.list, { query: { search, status }, tenantSlug, signal }),
  inviteUser: ({ email, roleKey, tenantSlug }) =>
    api.post(endpoints.users.invite, { email, roleKey }, { tenantSlug }),
  updateUserRole: (userId, roleKey, tenantSlug, expectedRole) =>
    api.patch(endpoints.users.changeRole(userId), { roleKey, expectedRole }, { tenantSlug, mockOnly: true }),
  updateMembership: (userId, status, tenantSlug) =>
    api.patch(endpoints.users.detail(userId), { status }, { tenantSlug, mockOnly: true }),
  removeUser: (userId, tenantSlug) => api.delete(endpoints.users.detail(userId), { tenantSlug }),
};
