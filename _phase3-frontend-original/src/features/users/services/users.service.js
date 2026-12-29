import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const usersService = {
  async list({ tenantId }) {
    const result = await api.get(endpoints.rbac.memberships, { tenantSlug: tenantId });
    return result.data?.memberships || [];
  },
  async findById({ tenantId, userId }) {
    const result = await api.get(endpoints.rbac.memberById(userId), { tenantSlug: tenantId });
    return result.data?.membership || null;
  },
  async updateRole({ tenantId, userId, roleKey, expectedRole }) {
    const result = await api.patch(endpoints.rbac.changeMemberRole(userId), { roleKey }, { tenantSlug: tenantId });
    return result.data?.membership || null;
  },
};