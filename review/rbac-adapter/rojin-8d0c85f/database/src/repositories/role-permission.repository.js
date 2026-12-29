'use strict';

const {
  PERMISSION_KEYS,
} = require('../database/rbac-policy');

const {
  createRbacStorage,
  reject,
  success,
  objectId,
  expectedRevision,
  roleRecord,
  permissionRecord,
  mutableRole,
} = require('./rbac-storage');

function createRolePermissionRepository({
  tenantId,
  RolePermission,
  Role,
  Permission,
  masterConnection,
} = {}) {
  const storage = createRbacStorage({
    tenantId,
    models: {
      RolePermission,
      Role,
      Permission,
    },
    masterConnection,
  });

  function associationRecord(row) {
    const roleId = String(row.roleId);
    const permissionId = String(row.permissionId);

    if (
      !/^[a-f0-9]{24}$/u.test(roleId) ||
      !/^[a-f0-9]{24}$/u.test(permissionId)
    ) {
      reject('DATABASE_OPERATION_FAILED');
    }

    return {
      roleId,
      permissionId,
    };
  }

  function validatePermissionIds(values) {
    if (
      !Array.isArray(values) ||
      values.length === 0 ||
      values.length > PERMISSION_KEYS.length ||
      new Set(values).size !== values.length
    ) {
      reject('INVALID_RBAC_INPUT');
    }

    return values.map(objectId);
  }

  async function incrementRevision(
    roles,
    id,
    revision,
    session
  ) {
    const updated = await roles.findOneAndUpdate(
      {
        _id: id,
        isSystem: false,
        isActive: true,
        deletedAt: null,
        revision,
      },
      {
        $inc: {
          revision: 1,
        },
        $set: {
          updatedAt: new Date(),
        },
      },
      {
        session,
        returnDocument: 'after',
      }
    );

    if (!updated) {
      reject('ROLE_REVISION_CONFLICT');
    }

    return roleRecord(updated);
  }

  async function findPermissionsByRoleId(input = {}) {
    return storage.read(input, async ({
      roles,
      grants,
    }) => {
      const id = objectId(input.roleId);

      const row = roleRecord(
        await roles.findOne({ _id: id })
      );

      if (!row || !row.isActive) {
        reject('ROLE_NOT_FOUND');
      }

      const records = await grants.find({
        roleId: id,
      }).sort({ permissionId: 1 }).toArray();

      return success(
        records.map(associationRecord)
      );
    });
  }

  async function assignPermissions(input = {}) {
    return storage.write(input, async ({
      roles,
      permissions,
      grants,
      session,
    }) => {
      const id = objectId(input.roleId);

      const revision = expectedRevision(
        input.expectedRevision
      );

      const permissionIds = validatePermissionIds(
        input.permissionIds
      );

      const current = await mutableRole(
        roles,
        id,
        revision,
        session
      );

      const records = await permissions.find(
        {
          _id: {
            $in: permissionIds,
          },
        },
        { session }
      ).toArray();

      if (records.length !== permissionIds.length) {
        reject('PERMISSION_NOT_FOUND');
      }

      for (const record of records) {
        permissionRecord(record);
      }

      const existing = await grants.find(
        {
          roleId: id,
          permissionId: {
            $in: permissionIds,
          },
        },
        { session }
      ).toArray();

      const existingIds = new Set(
        existing.map(row => String(row.permissionId))
      );

      const missing = permissionIds.filter(
        permissionId =>
          !existingIds.has(String(permissionId))
      );

      // Repeated assignment is a no-op, but the caller's
      // expected revision was still checked first.

      if (missing.length === 0) {
        return success(current);
      }

      const now = new Date();

      await grants.insertMany(
        missing.map(permissionId => ({
          roleId: id,
          permissionId,
          createdAt: now,
          updatedAt: now,
        })),
        { session }
      );

      const updated = await incrementRevision(
        roles,
        id,
        revision,
        session
      );

      return success(updated);
    });
  }

  async function removePermission(input = {}) {
    return storage.write(input, async ({
      roles,
      permissions,
      grants,
      session,
    }) => {
      const id = objectId(input.roleId);

      const permissionId = objectId(
        input.permissionId
      );

      const revision = expectedRevision(
        input.expectedRevision
      );

      const current = await mutableRole(
        roles,
        id,
        revision,
        session
      );

      const permission = await permissions.findOne(
        { _id: permissionId },
        { session }
      );

      if (!permission) {
        reject('PERMISSION_NOT_FOUND');
      }

      permissionRecord(permission);

      const result = await grants.deleteOne(
        {
          roleId: id,
          permissionId,
        },
        { session }
      );

      if (result.deletedCount === 0) {
        return success(current);
      }

      const updated = await incrementRevision(
        roles,
        id,
        revision,
        session
      );

      return success(updated);
    });
  }

  return Object.freeze({
    findPermissionsByRoleId,
    assignPermissions,
    removePermission,
  });
}

module.exports = {
  createRolePermissionRepository,
};
