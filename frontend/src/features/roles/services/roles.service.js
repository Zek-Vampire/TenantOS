import { featureApi as api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const rolesService = {
  getRoles: (tenantSlug, options = {}) =>
    api.get(endpoints.roles.list, { tenantSlug, signal: options?.signal }),
  createRole: ({ key, name, description, tenantSlug }) =>
    api.post(endpoints.roles.list, { key, name, description }, { tenantSlug }),
  updateRole: (roleId, { name, description, expectedRevision }, tenantSlug) =>
    api.patch(endpoints.roles.detail(roleId), { name, description, expectedRevision }, { tenantSlug, mockOnly: true }),
  deleteRole: (roleId, expectedRevision, tenantSlug) =>
    api.delete(endpoints.roles.detail(roleId), { tenantSlug, mockOnly: true, query: { expectedRevision: String(expectedRevision) } }),
  assignPermissions: (roleId, permissionIds, expectedRevision, tenantSlug) =>
    api.post(endpoints.roles.assignPermissions(roleId), { permissionIds, expectedRevision }, { tenantSlug, mockOnly: true }),
  removePermission: (roleId, permissionId, expectedRevision, tenantSlug) =>
    api.delete(endpoints.roles.removePermission(roleId, permissionId), { tenantSlug, mockOnly: true, query: { expectedRevision: String(expectedRevision) } }),
};

// Convert one reviewed draft into separate demo commands. Never replay a failed step.
export async function applyRoleDraft(role, draft, permissions, tenantSlug) {
  const commands = [];
  if (role.name !== draft.name || role.description !== draft.description)
    commands.push({ command: 'metadata', name: draft.name, description: draft.description });
  const available = permissions.filter(p => !p.disabled);
  const additions = available.filter(p => draft.permissions.includes(p.key) && !role.permissions.includes(p.key));
  const removals = available.filter(p => role.permissions.includes(p.key) && !draft.permissions.includes(p.key));
  if (additions.length) commands.push({ command: 'add', permissionIds: additions.map(p => p.id) });
  for (const p of removals) commands.push({ command: 'remove', permissionId: p.id });
  let latest = role;
  const confirmed = [];
  for (const command of commands) {
    let result;
    try {
      if (command.command === 'metadata') {
        result = await rolesService.updateRole(role.id, { name: command.name, description: command.description, expectedRevision: latest.revision }, tenantSlug);
      } else if (command.command === 'add') {
        result = await rolesService.assignPermissions(role.id, command.permissionIds, latest.revision, tenantSlug);
      } else {
        result = await rolesService.removePermission(role.id, command.permissionId, latest.revision, tenantSlug);
      }
      if (!result || result.role?.id !== role.id) throw new Error();
      latest = result.role;
      confirmed.push({ ...command, revision: latest.revision });
    } catch (error) {
      throw Object.assign(new Error('Role change interrupted'), { code: error.code, confirmed });
    }
  }
  return latest;
}
