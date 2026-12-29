'use strict';

const {
  SYSTEM_ROLE_KEYS,
} = require('../models/role.model');

const {
  createRbacStorage,
  reject,
  success,
  expectedRevision,
  roleKey,
  roleRecord,
} = require('./rbac-storage');

function createMembershipRepository({
  Membership,
  tenantId,
  masterConnection,
} = {}) {
  if (
    !Membership ||
    typeof Membership.findOne !== 'function' ||
    typeof Membership.create !== 'function'
  ) {
    throw new TypeError('A valid Membership model is required');
  }

  if (
    typeof tenantId !== 'string' ||
    !/^\S{1,256}$/u.test(tenantId)
  ) {
    throw new TypeError('A trusted tenant ID is required');
  }

  function validateTenantScope(requestedTenantId) {
    if (
      typeof requestedTenantId !== 'string' ||
      requestedTenantId !== tenantId
    ) {
      reject('TENANT_SCOPE_VIOLATION');
    }
  }

  function validateUserId(userId) {
    if (
      typeof userId !== 'string' ||
      !/^\S{1,256}$/u.test(userId)
    ) {
      throw new TypeError('A valid user ID is required');
    }
  }

  function validateRole(role) {
    if (
      typeof role !== 'string' ||
      !role.trim() ||
      role.trim().length > 64 ||
      /[\x00-\x1f\x7f]/u.test(role)
    ) {
      throw new TypeError('A valid membership role is required');
    }

    return role.trim();
  }

  function validateStatus(status) {
    if (!['active', 'suspended'].includes(status)) {
      throw new TypeError('A valid membership status is required');
    }
  }

  function toMembershipRecord(membership) {
    if (!membership) {
      return null;
    }

    try {
      validateUserId(membership.userId);

      const role = validateRole(membership.role);

      validateStatus(membership.status);

      return {
        tenantId,
        userId: membership.userId,
        role,
        status: membership.status,
        revision: membership.revision ?? 0,
      };
    } catch (cause) {
      const error = new Error('Malformed membership record');
      error.code = 'INVALID_MEMBERSHIP_RECORD';
      error.cause = cause;
      throw error;
    }
  }

  let rbacStorage;

  function getRbacStorage() {
    if (!rbacStorage) {
      rbacStorage = createRbacStorage({
        tenantId,
        models: { Membership },
        masterConnection,
      });
    }

    return rbacStorage;
  }

  function validateRbacUserId(userId) {
    if (
      typeof userId !== 'string' ||
      userId === 'null' ||
      userId === 'undefined' ||
      !/^[^\s\x00-\x1f\x7f]{1,256}$/u.test(userId)
    ) {
      reject('INVALID_RBAC_INPUT');
    }

    return userId;
  }

  async function findByUserAndTenant(input = {}) {
    return getRbacStorage().read(
      input,
      async ({ memberships }) => {
        const userId = validateRbacUserId(
          input.userId
        );

        const row = await memberships.findOne({
          userId,
        });

        return success(toMembershipRecord(row));
      }
    );
  }

  async function findMembersByTenant(input = {}) {
    return getRbacStorage().read(
      input,
      async ({ memberships }) => {
        const rows = await memberships.find({})
          .sort({ userId: 1 })
          .toArray();

        return success(
          rows.map(toMembershipRecord)
        );
      }
    );
  }

  async function updateRole(input = {}) {
    validateTenantScope(input.tenantId);

    const userId = validateRbacUserId(input.userId);

    const targetKey = roleKey(input.roleKey);

    const expected = input.expectedRole;

    if (
      typeof expected !== 'string' ||
      expected.length < 1 ||
      expected.length > 64 ||
      expected.trim() !== expected ||
      /[\x00-\x1f\x7f]/u.test(expected)
    ) {
      reject('INVALID_RBAC_INPUT');
    }

    const expectedRev = expectedRevision(input.expectedRevision);

    // Ownership transfer is a separate restricted workflow.
    if (targetKey === 'owner') {
      reject('ROLE_PROTECTED');
    }

    const memberships = Membership.db.collection('memberships');

    const row = await memberships.findOne({ userId });

    if (!row) {
      reject('MEMBERSHIP_NOT_FOUND');
    }

    const current = toMembershipRecord(row);

    if (current.role === 'owner') {
      reject('ROLE_PROTECTED');
    }

    if (
      current.status !== 'active' ||
      row.role !== expected
    ) {
      reject('MEMBERSHIP_ROLE_CONFLICT');
    }

    const rolesCollection = Membership.db.collection('roles');
    const targetRow = await rolesCollection.findOne({ key: targetKey });

    if (!targetRow || !targetRow.isActive) {
      reject('ROLE_NOT_FOUND');
    }

    const revisionFilter = expectedRev === 0
      ? { $or: [{ revision: 0 }, { revision: { $exists: false } }] }
      : { revision: expectedRev };

    const result = await memberships.findOneAndUpdate(
      {
        userId,
        role: expected,
        status: 'active',
        ...revisionFilter,
      },
      {
        $set: {
          role: targetKey,
          updatedAt: new Date(),
        },
        $inc: {
          revision: 1,
        },
      },
      {
        returnDocument: 'after',
      }
    );

    if (!result) {
      reject('MEMBERSHIP_REVISION_CONFLICT');
    }

    return success(
      toMembershipRecord(result)
    );
  }

  async function findByUserId({
    tenantId: requestedTenantId,
    userId,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateUserId(userId);

    const membership = await Membership.findOne({ userId }).lean();

    return toMembershipRecord(membership);
  }

  async function create({
    tenantId: requestedTenantId,
    userId,
    role,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateUserId(userId);

    const normalizedRole = validateRole(role);

    try {
      if (
        Membership.db?.models?.Role &&
        !SYSTEM_ROLE_KEYS.includes(normalizedRole)
      ) {
        return await getRbacStorage().write(
          { tenantId: requestedTenantId },
          async ({
            memberships,
            roles,
            session,
          }) => {
            const target = roleRecord(
              await roles.findOne(
                { key: roleKey(normalizedRole) },
                { session }
              )
            );

            if (!target || !target.isActive) {
              reject('ROLE_NOT_FOUND');
            }

            const now = new Date();

            const membership = new Membership({
              userId,
              role: normalizedRole,
              status: 'active',
              revision: 0,
              createdAt: now,
              updatedAt: now,
            });

            await membership.validate();

            const record = membership.toObject();

            await memberships.insertOne(
              record,
              { session }
            );

            return toMembershipRecord(record);
          }
        );
      }

      const membership = await Membership.create({
        userId,
        role: normalizedRole,
        status: 'active',
        revision: 0,
      });

      return toMembershipRecord(membership);
    } catch (error) {
      if (
        error?.code === 11000 ||
        error?.code === 'DUPLICATE_RECORD'
      ) {
        const duplicateError = new Error('Membership already exists');
        duplicateError.code = 'DUPLICATE';
        duplicateError.cause = error;
        throw duplicateError;
      }

      throw error;
    }
  }

  async function createForProvisioning({
    tenantId: requestedTenantId,
    userId,
    role,
  } = {}) {
    validateTenantScope(requestedTenantId);
    validateUserId(userId);

    const normalizedRole = validateRole(role);

    try {
      return await create({
        tenantId: requestedTenantId,
        userId,
        role: normalizedRole,
      });
    } catch (error) {
      if (error?.code !== 'DUPLICATE') {
        throw error;
      }

      const existing = await findByUserId({
        tenantId: requestedTenantId,
        userId,
      });

      if (!existing) {
        throw error;
      }

      if (
        existing.role !== normalizedRole ||
        existing.status !== 'active'
      ) {
        const conflictError = new Error(
          'Existing membership conflicts with the provisioning request'
        );

        conflictError.code = 'MEMBERSHIP_PROVISIONING_CONFLICT';
        conflictError.cause = error;

        throw conflictError;
      }

      return existing;
    }
  }

  return {
    findByUserId,
    create,
    createForProvisioning,
    findByUserAndTenant,
    findMembersByTenant,
    updateRole,
  };
}

module.exports = {
  createMembershipRepository,
};
