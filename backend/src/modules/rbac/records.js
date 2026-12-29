'use strict';
const { hasFields } = require('../auth/validation');
const { catalogue, systemKeys } = require('./policy');
const { fail, id } = require('./repositories');

const roleKey = value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(value);
const revision = value => Number.isSafeInteger(value) && value >= 0;
const text = value => typeof value === 'string' && value.trim() && !/[\x00-\x1f\x7f]/.test(value);
function list(rows) {
  if (!Array.isArray(rows)) fail();
  return Array.from(rows);
}

function role(row) {
  if (!hasFields(row, ['_id', 'key', 'name', 'revision', 'isSystem', 'isActive'],
    ['description', 'deletedAt']) || !id(row._id) || !roleKey(row.key) || !text(row.name) ||
    !revision(row.revision) || typeof row.isActive !== 'boolean' ||
    row.isSystem !== systemKeys.includes(row.key) ||
    (row.description != null && typeof row.description !== 'string') ||
    (row.deletedAt != null && (!(row.deletedAt instanceof Date) || !Number.isFinite(+row.deletedAt) || row.isActive))) fail();
  const { _id, key, name, revision: version, isSystem, isActive, description = '', deletedAt = null } = row;
  const idStr = String(_id);
  if (idStr.length === 24 && !/^[a-f0-9]{24}$/u.test(idStr)) {
    reject('DATABASE_OPERATION_FAILED');
  }
  return { _id, key, name, revision: version, isSystem, isActive, description, deletedAt };
}

function member(row, userId) {
  if (!hasFields(row, ['userId', 'role', 'status'], ['revision']) || !id(row.userId) ||
      !id(row.role) || !id(row.status) || (userId !== undefined && row.userId !== userId)) fail();
  const rev = row.revision !== undefined ? row.revision : 0;
  if (!revision(rev)) fail();
  return { userId: row.userId, role: row.role, status: row.status, revision: rev };
}

async function permissions(call, ids) {
  const rows = list(await call('permissionRepository', 'findByIds', { permissionIds: [...ids] }));
  const found = new Map();
  for (const row of rows) {
    if (!hasFields(row, ['_id', 'key', 'resource', 'action'], ['isActive', 'status']) ||
        !ids.includes(row._id) && !ids.includes(row.key) || found.has(row._id) || !id(row.key) || !id(row.resource) || !id(row.action)) fail();
    const known = catalogue.some(p => p.key === row.key && p.resource === row.resource && p.action === row.action);
    const active = (!Object.hasOwn(row, 'isActive') || row.isActive === true) &&
      (!Object.hasOwn(row, 'status') || row.status === 'active');
    found.set(row.key, known && active ? row.key : null);
  }
  return found;
}

async function grants(call, roleId) {
  const rows = list(await call('rolePermissionRepository', 'findPermissionsByRoleId', { roleId }));
  const ids = new Set();
  for (const row of rows) {
    if (!hasFields(row, ['roleId', 'permissionId']) || row.roleId !== roleId ||
        !id(row.permissionId) || ids.has(row.permissionId)) fail();
    ids.add(row.permissionId);
  }
  return [...ids];
}
module.exports = { roleKey, revision, text, list, role, member, permissions, grants };
