'use strict';
const { hasFields } = require('../auth/validation');
const { systemKeys } = require('./policy');
const { scoped, fail, id } = require('./repositories');
const { roleKey, text, revision, list, role, member, permissions, grants } = require('./records');

const ok = data => ({ ok: true, data });
const invalid = () => fail('INVALID_RBAC_INPUT');

function metadata(input) {
  if (!text(input.name) || (input.description !== undefined && typeof input.description !== 'string')) invalid();
  const name = input.name.trim();
  if (systemKeys.includes(name.normalize('NFKC').toLowerCase())) fail('ROLE_PROTECTED');
  return { name, description: input.description };
}

async function lookup(call, query) {
  const byId = Object.hasOwn(query, 'roleId');
  const row = await call('roleRepository', byId ? 'findById' : 'findByKey', query);
  if (row === null) fail('ROLE_NOT_FOUND');
  const result = role(row);
  if (byId ? result._id !== query.roleId : result.key !== query.key) fail();
  if (result.deletedAt) fail('ROLE_NOT_FOUND');
  return result;
}

function createRoleService(provider) {
  function operation(fields, run, optional = []) {
    return async input => {
      if (!hasFields(input, ['tenantId', ...fields], optional, true)) invalid();
      const { tenantId } = input;
      const args = Object.fromEntries([...fields, ...optional].filter(k => Object.hasOwn(input, k))
        .map(k => [k, input[k]]));
      if (Array.isArray(args.permissionIds)) args.permissionIds = [...args.permissionIds];
      if (fields.includes('roleId') && !id(args.roleId)) invalid();
      if (fields.includes('key') && !roleKey(args.key)) invalid();
      return ok(await run(await scoped(provider, tenantId), args));
    };
  }

  // M4 owns the atomic revision predicate and cross-collection fencing.
  function mutate(method, fields = [], optional = []) {
    return operation(['roleId', 'expectedRevision', ...fields], async (call, args) => {
      const { roleId, expectedRevision } = args;
      if (!revision(expectedRevision) || expectedRevision === Number.MAX_SAFE_INTEGER) invalid();
      const before = await lookup(call, { roleId });
      if (before.isSystem) fail('ROLE_PROTECTED');
      if (!before.isActive) fail('ROLE_NOT_FOUND');
      if (before.revision !== expectedRevision) fail('ROLE_REVISION_CONFLICT');
      let repository = 'roleRepository';
      let changed = true;
      if (method === 'update') {
        const values = metadata(args);
        args.name = values.name;
        args.description = values.description ?? before.description;
        // Even a no-op must reach the repository for its atomic revision check.
        changed = args.name !== before.name || args.description !== before.description;
      } else if (method === 'delete') {
        const members = list(await call('membershipRepository', 'findMembersByTenant'));
        if (members.some(row => member(row).role === before.key)) fail('ROLE_IN_USE');
      } else {
        repository = 'rolePermissionRepository';
        const add = method === 'assignPermissions';
        const ids = add ? args.permissionIds : [args.permissionId];
        if (!Array.isArray(ids) || !ids.length || !Array.from(ids).every(id) ||
            new Set(ids).size !== ids.length) invalid();
        const requested = [...ids];
        if (add) args.permissionIds = requested;
        const resolved = await permissions(call, requested);
        if (requested.some(key => !resolved.has(key) || (add && !resolved.get(key)))) fail('PERMISSION_NOT_FOUND');
        const previous = await grants(call, roleId);
        changed = requested.some(key => previous.includes(key) !== add);
      }
      const after = role(await call(repository, method, args));
      if (after._id !== roleId || after.key !== before.key || after.isSystem ||
          after.revision !== expectedRevision + Number(changed) ||
          (method === 'delete' ? !after.deletedAt : !after.isActive) ||
          (method === 'update' && (after.name !== args.name || after.description !== args.description))) fail();
      return after;
    }, optional);
  }

  return Object.freeze({
    findById: operation(['roleId'], lookup),
    findByKey: operation(['key'], lookup),
    list: operation([], async call => list(await call('roleRepository', 'findAll')).map(role).filter(r => !r.deletedAt)),
    create: operation(['key', 'name'], async (call, input) => {
      const { key } = input;
      if (systemKeys.includes(key)) fail('ROLE_PROTECTED');
      const { name, description = '' } = metadata(input);
      const created = role(await call('roleRepository', 'create', { key, name, description }));
      if (created.key !== key || created.name !== name || created.description !== description ||
          created.isSystem || !created.isActive || created.revision !== 0) fail();
      return created;
    }, ['description']),
    update: mutate('update', ['name'], ['description']),
    delete: mutate('delete'),
    assignPermissions: mutate('assignPermissions', ['permissionIds']),
    removePermission: mutate('removePermission', ['permissionId']),
    assignRole: operation(['userId', 'roleKey', 'expectedRole'], async (call, args) => {
      const { userId, roleKey: key, expectedRole } = args;
      if (!id(userId) || !roleKey(key) || !id(expectedRole)) invalid();
      if (key === 'owner') fail('ROLE_PROTECTED');
      const row = await call('membershipRepository', 'findByUserAndTenant', { userId });
      if (row === null) fail('MEMBERSHIP_NOT_FOUND');
      const current = member(row, userId);
      if (current.role === 'owner') fail('ROLE_PROTECTED');
      if (current.status !== 'active' || current.role !== expectedRole) fail('MEMBERSHIP_ROLE_CONFLICT');
      if (!(await lookup(call, { key })).isActive) fail('ROLE_NOT_FOUND');
      const saved = member(await call('membershipRepository', 'updateRole', args), userId);
      if (saved.status !== 'active' || saved.role !== key) fail();
      return saved;
    }),
  });
}
module.exports = { createRoleService };
