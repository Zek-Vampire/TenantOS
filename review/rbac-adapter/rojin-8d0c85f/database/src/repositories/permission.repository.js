'use strict';

const {
  PERMISSION_KEYS,
} = require('../database/rbac-policy');

const {
  createRbacStorage,
  reject,
  success,
  objectId,
  permissionRecord,
} = require('./rbac-storage');

function createPermissionRepository({
  tenantId,
  Permission,
  masterConnection,
} = {}) {
  const storage = createRbacStorage({
    tenantId,
    models: { Permission },
    masterConnection,
  });

  function validateKey(key) {
    if (!PERMISSION_KEYS.includes(key)) {
      reject('INVALID_RBAC_INPUT');
    }

    return key;
  }

  async function findByKey(input = {}) {
    return storage.read(
      input,
      async ({ permissions }) => {
        const row = await permissions.findOne({
          key: validateKey(input.key),
        });

        return success(permissionRecord(row));
      }
    );
  }

  async function findByResourceAndAction(input = {}) {
    return storage.read(
      input,
      async ({ permissions }) => {
        const { resource, action } = input;

        if (
          typeof resource !== 'string' ||
          typeof action !== 'string'
        ) {
          reject('INVALID_RBAC_INPUT');
        }

        validateKey(resource + '.' + action);

        const row = await permissions.findOne({
          resource,
          action,
        });

        return success(permissionRecord(row));
      }
    );
  }

  async function findAll(input = {}) {
    return storage.read(
      input,
      async ({ permissions }) => {
        const records = await permissions.find({})
          .sort({ key: 1 })
          .toArray();

        return success(
          records.map(permissionRecord)
        );
      }
    );
  }

  async function findByIds(input = {}) {
    return storage.read(
      input,
      async ({ permissions }) => {
        const { permissionIds } = input;

        if (
          !Array.isArray(permissionIds) ||
          permissionIds.length > PERMISSION_KEYS.length ||
          new Set(permissionIds).size !== permissionIds.length
        ) {
          reject('INVALID_RBAC_INPUT');
        }

        const ids = permissionIds.map(objectId);

        if (ids.length === 0) {
          return success([]);
        }

        const records = await permissions.find({
          _id: { $in: ids },
        }).toArray();

        return success(
          records.map(permissionRecord)
        );
      }
    );
  }

  return Object.freeze({
    findByKey,
    findByResourceAndAction,
    findAll,
    findByIds,
  });
}

module.exports = {
  createPermissionRepository,
};
