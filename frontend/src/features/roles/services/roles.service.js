import { featureApi as api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const rolesService = {
  getRoles: (tenantSlug, options = {}) =>
    api.get(endpoints.roles.list, { tenantSlug, signal: options?.signal }),
  createRole: ({ key, name, description, tenantSlug }) =>
    api.post(endpoints.roles.list, { key, name, description }, { tenantSlug, mockOnly: true }),
  updateRole: (roleId, command, tenantSlug) =>
    api.put(endpoints.roles.detail(roleId), command, { tenantSlug, mockOnly: true }),
  deleteRole: (roleId, expectedRevision, tenantSlug) =>
    api.delete(endpoints.roles.detail(roleId), { tenantSlug, mockOnly: true, body: { expectedRevision } }),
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
    try {
      const result = await rolesService.updateRole(role.id, { ...command, expectedRevision: latest.revision }, tenantSlug);
      if (result?.role?.id !== role.id || result.role.revision !== latest.revision + 1) throw new Error();
      latest = result.role;
      confirmed.push({ ...command, revision: latest.revision });
    } catch (error) {
      throw Object.assign(new Error('Role change interrupted'), { code: error.code, confirmed });
    }
  }
  return latest;
}
