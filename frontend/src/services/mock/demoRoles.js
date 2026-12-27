import { ApiError } from '../apiError.js';
import { getTenantDb, saveTenantDb, PERMISSIONS, RESOURCE_LABELS } from './mockDb.js';
import { catalogue, keyError, nameError, protectedRole, validRevision, messages } from '../../features/roles/rolePolicy.js';

const labels = {
  ...RESOURCE_LABELS, projects: 'Projects', audit_logs: 'Audit Logs', tenant_settings: 'Tenant Settings',
};

export function demoCatalogue({ tenantSlug }) {
  const items = [...catalogue, 'roles.manage'].map(key => {
    const [resource, action] = key.split('.');
    const legacy = key === 'roles.manage';
    const label = legacy ? 'Legacy role management · demo only'
      : PERMISSIONS.find(p => p.key === key)?.label ?? action[0].toUpperCase() + action.slice(1) + ' ' + labels[resource].toLowerCase();
    return { id: tenantSlug + ':' + key, key, label, resource, disabled: legacy };
  });
  return { items, groups: [...new Set(items.map(p => p.resource))].map(resource => ({
    resource, label: labels[resource], permissions: items.filter(p => p.resource === resource),
  })) };
}

function fail(code = 'INVALID_RBAC_INPUT', status = 400, message = messages[code]) {
  throw new ApiError({ code, status, message });
}

function metadata(db, body, current) {
  const error = nameError(body.name);
  if (error) fail('INVALID_RBAC_INPUT', 400, error);
  if (body.description !== undefined && typeof body.description !== 'string') fail();
  const name = body.name.trim();
  if (db.roles.some(r => r !== current && r.name.toLowerCase() === name.toLowerCase()))
    fail('DUPLICATE_RECORD', 409);
  return { name, description: body.description ?? current?.description ?? '' };
}

// Browser-local command simulation. Every call re-reads this tenant's saved state.
export function mutateDemoRole(kind, { tenantSlug, params, body = {} }) {
  const db = getTenantDb(tenantSlug);
  const reserved = db.retiredRoleKeys ?? [];
  if (kind === 'create') {
    if (keyError(body.key) || Object.keys(body).some(k => !['key','name','description'].includes(k))) fail();
    if (reserved.includes(body.key) || db.roles.some(r => r.key === body.key)) fail('DUPLICATE_RECORD', 409);
    const role = { id: 'role-' + crypto.randomUUID(), key: body.key, ...metadata(db, body),
      isSystem: false, isActive: true, revision: 0, permissions: [] };
    db.roles.push(role);
    saveTenantDb(tenantSlug, db);
    return { role };
  }

  const role = db.roles.find(item => item.id === params[0]);
  if (!role || !role.isActive) fail('ROLE_NOT_FOUND', 404);
  if (protectedRole(role)) fail('ROLE_PROTECTED', 403);
  const command = kind === 'delete' ? 'delete' : body.command ?? 'metadata';
  if (kind !== 'delete' && command === 'delete') fail();
  const fields = { metadata: ['name','description'], add: ['permissionIds'], remove: ['permissionId'], delete: [] };
  if (!Object.hasOwn(fields, command) ||
      Object.keys(body).some(k => !['command','expectedRevision',...fields[command]].includes(k))) fail();
  const next = command === 'metadata' ? metadata(db, body, role) : null;
  if (!validRevision(body.expectedRevision)) fail();
  if (role.revision !== body.expectedRevision) fail('ROLE_REVISION_CONFLICT', 409);
  if (command === 'delete') {
    if (db.users.some(user => user.roleId === role.id)) fail('ROLE_IN_USE', 409);
    db.retiredRoleKeys = [...reserved, role.key];
    db.roles = db.roles.filter(r => r !== role);
  } else if (next) {
    if (role.name === next.name && role.description === next.description) return { role };
    Object.assign(role, next);
    for (const user of db.users) if (user.roleId === role.id) user.role = role.name;
  } else {
    const ids = command === 'add' ? body.permissionIds : [body.permissionId];
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) fail();
    const available = demoCatalogue({ tenantSlug }).items.filter(p => !p.disabled);
    const grants = new Set(role.permissions);
    const before = grants.size;
    for (const id of ids) {
      const permission = available.find(p => p.id === id);
      if (!permission) fail();
      if (command === 'add') grants.add(permission.key);
      else grants.delete(permission.key);
    }
    if (before === grants.size) return { role };
    role.permissions = [...grants];
  }
  if (!validRevision(role.revision + 1)) fail();
  role.revision++;
  saveTenantDb(tenantSlug, db);
  return { role };
}
