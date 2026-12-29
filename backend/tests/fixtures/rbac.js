'use strict';
const { catalogue, defaultRoles } = require('../../src/modules/rbac/policy');

function reject(code) { throw Object.assign(Error('private fixture detail'), { code }); }
function tenant(tenantId) {
  const roles = defaultRoles.map(({ key, name }) => ({
    _id: tenantId + '-' + key, key, name, description: '', revision: 0,
    isActive: true, isSystem: true, deletedAt: null,
  }));
  const permissions = catalogue.map(p => ({ ...p, _id: tenantId + '-' + p.key }));
  const grants = new Map(roles.map((r, i) => [r._id,
    new Set(defaultRoles[i].permissionKeys.map(key => tenantId + '-' + key))]));
  const members = [{ userId: 'u', role: 'manager', status: 'active' }, { userId: 'admin', role: 'admin', status: 'active' }, { userId: 'owner', role: 'owner', status: 'active' }];
  const byId = id => roles.find(r => r._id === id);
  const byKey = key => roles.find(r => r.key === key);
  const edit = ({ roleId, expectedRevision }, apply) => {
    const r = byId(roleId);
    if (!r?.isActive) reject('ROLE_NOT_FOUND');
    if (r.isSystem) reject('ROLE_PROTECTED');
    if (r.revision !== expectedRevision) reject('ROLE_REVISION_CONFLICT');
    if (apply(r)) r.revision++;
    return r;
  };
  function wrap(operations) {
    return Object.fromEntries(Object.entries(operations).map(([method, fn]) => [method, args => {
      if (args.tenantId !== tenantId) reject('TENANT_SCOPE_VIOLATION');
      return { ok: true, data: structuredClone(fn(args) ?? null) };
    }]));
  }
  const repositories = {
    tenantId,
    roleRepository: wrap({
      findById: a => byId(a.roleId), findByKey: a => byKey(a.key), findAll: () => roles,
      create({ key, name, description }) {
        if (byKey(key)) reject('DUPLICATE_RECORD');
        const r = { _id: tenantId + '-' + key, key, name, description, revision: 0,
          isActive: true, isSystem: false, deletedAt: null };
        roles.push(r);
        grants.set(r._id, new Set());
        return r;
      },
      update: a => edit(a, r => Object.assign(r, { name: a.name, description: a.description })),
      delete: a => edit(a, r => {
        if (members.some(m => m.role === r.key)) reject('ROLE_IN_USE');
        return Object.assign(r, { deletedAt: new Date(1), isActive: false });
      }),
    }),
    permissionRepository: wrap({
      findByKey: a => permissions.find(p => p.key === a.key),
      findByResourceAndAction: a => permissions.find(p => p.resource === a.resource && p.action === a.action),
      findAll: () => permissions,
      findByIds: a => permissions.filter(p => a.permissionIds.includes(p._id) || a.permissionIds.includes(tenantId + '-' + p.key) || a.permissionIds.includes(p.key)),
    }),
    rolePermissionRepository: wrap({
      findPermissionsByRoleId: ({ roleId }) => [...grants.get(roleId)].map(permissionId => ({ roleId, permissionId })),
      assignPermissions: a => edit(a, r => {
        const set = grants.get(r._id);
        const size = set.size;
        for (const key of a.permissionIds) set.add(key);
        return set.size !== size;
      }),
      removePermission: a => edit(a, r => grants.get(r._id).delete(a.permissionId)),
    }),
    membershipRepository: wrap({
      findMembersByTenant: () => members,
      findByUserAndTenant: a => members.find(m => m.userId === a.userId),
      updateRole({ userId, roleKey, expectedRole }) {
        const m = members.find(row => row.userId === userId);
        if (!byKey(roleKey)?.isActive) reject('ROLE_NOT_FOUND');
        if (m?.role !== expectedRole || m.status !== 'active') reject('MEMBERSHIP_ROLE_CONFLICT');
        m.role = roleKey;
        return m;
      },
    }),
  };
  return { repositories, roles, permissions, grants, members };
}
module.exports = { tenant };
