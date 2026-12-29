import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const rolesService = {
  async list({ tenantId }) {
    const result = await api.get(endpoints.rbac.roles, { tenantSlug: tenantId });
    return result.data?.roles || [];
  },
  async findById({ tenantId, roleId }) {
    const result = await api.get(endpoints.rbac.roleById(roleId), { tenantSlug: tenantId });
    return result.data?.role || null;
  },
  async create({ tenantId, key, name, description }) {
    const result = await api.post(endpoints.rbac.roles, { key, name, description }, { tenantSlug: tenantId });
    return result.data?.role || null;
  },
  async update({ tenantId, roleId, expectedRevision, name, description }) {
    const result = await api.patch(endpoints.rbac.roleById(roleId), { name, description }, { tenantSlug: tenantId });
    return result.data?.role || null;
  },
  async delete({ tenantId, roleId, expectedRevision }) {
    const result = await api.delete(endpoints.rbac.roleById(roleId), { tenantSlug: tenantId });
    return result.data?.role || null;
  },
  async assignPermissions({ tenantId, roleId, permissionIds }) {
    const result = await api.post(endpoints.rbac.assignPermissions(roleId), { permissionIds }, { tenantSlug: tenantId });
    return result.data?.role || null;
  },
  async removePermission({ tenantId, roleId, permissionId }) {
    const result = await api.delete(endpoints.rbac.removePermission(roleId, permissionId), { tenantSlug: tenantId });
    return result.data?.role || null;
  },
};