'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  SYSTEM_ROLE_KEYS,
  roleSchema,
  createRoleModel,
} = require('../../src/models/role.model');

const {
  permissionSchema,
  createPermissionModel,
} = require('../../src/models/permission.model');

const {
  rolePermissionSchema,
  createRolePermissionModel,
} = require('../../src/models/role-permission.model');

const connection = mongoose.createConnection();

const Role = createRoleModel(connection);

const Permission =
  createPermissionModel(connection);

const RolePermission =
  createRolePermissionModel(connection);

test.after(async () => {
  await connection.close();
});

test('custom role has safe defaults', async () => {
  const record = new Role({
    key: 'project_editor',
    name: 'Project Editor',
  });

  await record.validate();

  assert.equal(record.isSystem, false);
  assert.equal(record.isActive, true);
  assert.equal(record.revision, 0);
  assert.equal(record.description, '');
  assert.equal(record.deletedAt, null);
});

test('accepts all five system roles', async () => {
  assert.deepEqual(
    SYSTEM_ROLE_KEYS,
    ['owner', 'admin', 'manager', 'viewer', 'member']
  );

  for (const key of SYSTEM_ROLE_KEYS) {
    const record = new Role({
      key,
      name: key,
      isSystem: true,
    });

    await record.validate();
  }
});

test('rejects custom use of a system role key', async () => {
  const record = new Role({
    key: 'owner',
    name: 'Invalid Owner',
    isSystem: false,
  });

  await assert.rejects(record.validate());
});

test('rejects false system classification', async () => {
  const record = new Role({
    key: 'custom_role',
    name: 'Custom Role',
    isSystem: true,
  });

  await assert.rejects(record.validate());
});

test('rejects malformed role keys', async () => {
  for (const key of [
    'Admin',
    'role with spaces',
    '',
    'a'.repeat(65),
  ]) {
    const record = new Role({
      key,
      name: 'Invalid Role',
    });

    await assert.rejects(record.validate());
  }
});

test('rejects malformed role revisions', async () => {
  for (const revision of [-1, 1.5, Infinity]) {
    const record = new Role({
      key: 'custom_role',
      name: 'Custom Role',
      revision,
    });

    await assert.rejects(record.validate());
  }
});

test('rejects an active deleted role', async () => {
  const record = new Role({
    key: 'custom_role',
    name: 'Custom Role',
    isActive: true,
    deletedAt: new Date(),
  });

  await assert.rejects(record.validate());
});

test('allows logical deletion of a custom role', async () => {
  const record = new Role({
    key: 'custom_role',
    name: 'Custom Role',
    isActive: false,
    deletedAt: new Date(),
  });

  await record.validate();
});

test('rejects inactive system role records', async () => {
  const record = new Role({
    key: 'admin',
    name: 'Admin',
    isSystem: true,
    isActive: false,
  });

  await assert.rejects(record.validate());
});

test('role key remains immutable and unique', () => {
  assert.equal(
    roleSchema.path('key').options.immutable,
    true
  );

  const index = roleSchema.indexes().find(
    ([keys, options]) =>
      keys.key === 1 && options.unique === true
  );

  assert.ok(index);
  assert.equal(index[1].partialFilterExpression, undefined);
});

test('accepts a matching resource action permission', async () => {
  const record = new Permission({
    key: 'users.invite',
    resource: 'users',
    action: 'invite',
  });

  await record.validate();
});

test('rejects mismatched permission keys', async () => {
  const record = new Permission({
    key: 'users.read',
    resource: 'users',
    action: 'invite',
  });

  await assert.rejects(record.validate());
});

test('rejects malformed permission identifiers', async () => {
  const record = new Permission({
    key: 'Users.Read',
    resource: 'Users',
    action: 'Read',
  });

  await assert.rejects(record.validate());
});

test('permission has both unique indexes', () => {
  const indexes = permissionSchema.indexes();

  assert.ok(
    indexes.some(
      ([keys, options]) =>
        keys.key === 1 &&
        options.unique === true
    )
  );

  assert.ok(
    indexes.some(
      ([keys, options]) =>
        keys.resource === 1 &&
        keys.action === 1 &&
        options.unique === true
    )
  );

  for (const field of ['key', 'resource', 'action']) {
    assert.equal(
      permissionSchema.path(field).options.immutable,
      true
    );
  }
});

test('accepts an ObjectId role permission association', async () => {
  const record = new RolePermission({
    roleId: new mongoose.Types.ObjectId(),
    permissionId: new mongoose.Types.ObjectId(),
  });

  await record.validate();
});

test('requires both association identifiers', async () => {
  const record = new RolePermission({
    roleId: new mongoose.Types.ObjectId(),
  });

  await assert.rejects(record.validate());
});

test('prevents duplicate association indexes', () => {
  assert.ok(
    rolePermissionSchema.indexes().some(
      ([keys, options]) =>
        keys.roleId === 1 &&
        keys.permissionId === 1 &&
        options.unique === true
    )
  );
});

test('models reuse the same tenant connection registry', () => {
  assert.equal(createRoleModel(connection), Role);

  assert.equal(
    createPermissionModel(connection),
    Permission
  );

  assert.equal(
    createRolePermissionModel(connection),
    RolePermission
  );
});

test('models remain isolated on different connections', async () => {
  const anotherConnection =
    mongoose.createConnection();

  try {
    assert.notEqual(
      createRoleModel(anotherConnection),
      Role
    );

    assert.notEqual(
      createPermissionModel(anotherConnection),
      Permission
    );

    assert.notEqual(
      createRolePermissionModel(anotherConnection),
      RolePermission
    );
  } finally {
    await anotherConnection.close();
  }
});

test('rejects invalid tenant connection dependencies', () => {
  for (const factory of [
    createRoleModel,
    createPermissionModel,
    createRolePermissionModel,
  ]) {
    assert.throws(() => factory(), TypeError);
  }
});
