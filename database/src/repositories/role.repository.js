'use strict';

const {
  SYSTEM_ROLE_KEYS,
} = require('../models/role.model');

const {
  createRbacStorage,
  reject,
  success,
  objectId,
  roleKey,
  expectedRevision,
  metadata,
  roleRecord,
  mutableRole,
} = require('./rbac-storage');

function createRoleRepository({
  tenantId,
  Role,
  masterConnection,
} = {}) {
  const storage = createRbacStorage({
    tenantId,
    models: { Role },
    masterConnection,
  });

  async function findById(input = {}) {
    return storage.read(input, async ({ roles }) => {
      const row = await roles.findOne({
        _id: objectId(input.roleId),
      });

      return success(roleRecord(row));
    });
  }

  async function findByKey(input = {}) {
    return storage.read(input, async ({ roles }) => {
      const row = await roles.findOne({
        key: roleKey(input.key),
      });

      return success(roleRecord(row));
    });
  }

  async function findAll(input = {}) {
    return storage.read(input, async ({ roles }) => {
      const rows = await roles.find({
        deletedAt: null,
      }).sort({ key: 1 }).toArray();

      return success(rows.map(roleRecord));
    });
  }

  async function create(input = {}) {
    return storage.write(input, async ({
      roles,
      session,
    }) => {
      const key = roleKey(input.key);

      if (SYSTEM_ROLE_KEYS.includes(key)) {
        reject('ROLE_PROTECTED');
      }

      const values = metadata(
        input.name,
        input.description
      );

      const now = new Date();

      const document = new Role({
        key,
        ...values,
        isSystem: false,
        isActive: true,
        revision: 0,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      });

      await document.validate();

      const row = document.toObject();

      await roles.insertOne(row, { session });

      return success(roleRecord(row));
    });
  }

  async function update(input = {}) {
    return storage.write(input, async ({
      roles,
      session,
    }) => {
      const id = objectId(input.roleId);

      const revision = expectedRevision(
        input.expectedRevision
      );

      const current = await mutableRole(
        roles,
        id,
        revision,
        session
      );

      const values = metadata(
        input.name,
        input.description === undefined
          ? current.description
          : input.description
      );

      const row = await roles.findOneAndUpdate(
        {
          _id: id,
          isSystem: false,
          isActive: true,
          deletedAt: null,
          revision,
        },
        {
          $set: {
            ...values,
            updatedAt: new Date(),
          },
          $inc: {
            revision: 1,
          },
        },
        {
          session,
          returnDocument: 'after',
        }
      );

      if (!row) {
        reject('ROLE_REVISION_CONFLICT');
      }

      return success(roleRecord(row));
    });
  }

  async function remove(input = {}) {
    return storage.write(input, async ({
      roles,
      memberships,
      session,
    }) => {
      const id = objectId(input.roleId);

      const revision = expectedRevision(
        input.expectedRevision
      );

      const current = await mutableRole(
        roles,
        id,
        revision,
        session
      );

      // Include suspended members. A role must not be
      // deleted while any membership references it.

      const assigned = await memberships.findOne(
        { role: current.key },
        { session }
      );

      if (assigned) {
        reject('ROLE_IN_USE');
      }

      const now = new Date();

      const row = await roles.findOneAndUpdate(
        {
          _id: id,
          isSystem: false,
          isActive: true,
          deletedAt: null,
          revision,
        },
        {
          $set: {
            isActive: false,
            deletedAt: now,
            updatedAt: now,
          },
          $inc: {
            revision: 1,
          },
        },
        {
          session,
          returnDocument: 'after',
        }
      );

      if (!row) {
        reject('ROLE_REVISION_CONFLICT');
      }

      // Keep the role document and its unique key.
      // A deleted role cannot be created again.

      return success(roleRecord(row));
    });
  }

  return Object.freeze({
    findById,
    findByKey,
    findAll,
    create,
    update,
    delete: remove,
  });
}

module.exports = {
  createRoleRepository,
};
