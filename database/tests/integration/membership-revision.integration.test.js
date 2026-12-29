'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  setupTestDatabase,
  teardownTestDatabase,
  isCleanupComplete,
  getCleanupError,
} = require('../helpers/test-database');

const {
  connectMasterDatabase,
  closeMasterDatabase,
} = require('../../src/database/master-connection');

const {
  createMembershipModel,
} = require('../../src/models/membership.model');

const {
  createMembershipRepository,
} = require('../../src/repositories/membership.repository');

const {
  defaultRoles,
} = require('../../../backend/src/modules/rbac/policy');

let testDbConnection;
let masterConnection;
let Membership;
let membershipRepository;
let tenantId;
let testDbName;

test.before(async () => {
  const ctx = await setupTestDatabase();
  testDbConnection = ctx.mongooseConnection;
  testDbName = ctx.databaseName;

  // Master connection must use a DIFFERENT database name than the tenant
  // database, otherwise rbac-storage's master() rejects with TENANT_SCOPE_VIOLATION
  // because databaseName === current.db.databaseName.
  const masterDbName = `tenantos_test_master_${Date.now().toString(36)}`;
  masterConnection = await connectMasterDatabase({
    uri: process.env.TENANTOS_TEST_MONGODB_URI,
    dbName: masterDbName,
  });

  Membership = createMembershipModel(testDbConnection);

  tenantId = new mongoose.Types.ObjectId().toString();

  // Insert tenant document into master database
  await masterConnection.db.collection('tenants').insertOne({
    _id: new mongoose.Types.ObjectId(tenantId),
    slug: 'test-tenant',
    status: 'active',
    _internal: { database: testDbName },
  });

  // Seed default roles into the roles collection so updateRole can look them up
  const rolesCollection = testDbConnection.db.collection('roles');
  const now = new Date();
  for (const { key, name } of defaultRoles) {
    await rolesCollection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      key,
      name,
      description: '',
      revision: 0,
      isSystem: true,
      isActive: true,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  membershipRepository = createMembershipRepository({
    Membership,
    tenantId,
    masterConnection,
  });
});

test.after(async () => {
  try {
    await testDbConnection.db.collection('memberships').deleteMany({});
    await testDbConnection.db.collection('roles').deleteMany({});
  } catch {}
  try {
    await masterConnection.db.collection('tenants').deleteMany({
      _id: new mongoose.Types.ObjectId(tenantId),
    });
  } catch {}
  try {
    await closeMasterDatabase();
  } catch {}
  await teardownTestDatabase();

  if (!isCleanupComplete()) {
    throw new Error(
      `Test cleanup incomplete: ${getCleanupError() || 'unknown error'}`,
    );
  }
});

async function createMembershipDirectly(userId, role, status = 'active', revision) {
  const doc = {
    userId,
    role,
    status,
  };
  if (revision !== undefined) {
    doc.revision = revision;
  }
  await testDbConnection.db.collection('memberships').insertOne(doc);
  return doc;
}

async function findMembership(userId) {
  return testDbConnection.db.collection('memberships').findOne({ userId });
}

test('membership revision: successful update increments revision exactly once', async () => {
  await createMembershipDirectly('user-rev-1', 'member', 'active', 0);

  const result = await membershipRepository.updateRole({
    userId: 'user-rev-1',
    roleKey: 'manager',
    expectedRole: 'member',
    expectedRevision: 0,
    tenantId,
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.role, 'manager');
  assert.equal(result.data.revision, 1);

  const found = await findMembership('user-rev-1');
  assert.equal(found.role, 'manager');
  assert.equal(found.revision, 1);
});

test('membership revision: stale expected revision is rejected', async () => {
  await createMembershipDirectly('user-rev-2', 'member', 'active', 0);

  await membershipRepository.updateRole({
    userId: 'user-rev-2',
    roleKey: 'manager',
    expectedRole: 'member',
    expectedRevision: 0,
    tenantId,
  });

  await assert.rejects(
    async () => {
      await membershipRepository.updateRole({
        userId: 'user-rev-2',
        roleKey: 'viewer',
        expectedRole: 'manager',
        expectedRevision: 0,
        tenantId,
      });
    },
    { code: 'MEMBERSHIP_REVISION_CONFLICT' }
  );

  const found = await findMembership('user-rev-2');
  assert.equal(found.role, 'manager');
  assert.equal(found.revision, 1);
});

test('membership revision: concurrent updates with same expected revision cannot both succeed', async () => {
  await createMembershipDirectly('user-rev-3', 'member', 'active', 0);

  const outcomes = await Promise.allSettled([
    membershipRepository.updateRole({
      userId: 'user-rev-3',
      roleKey: 'manager',
      expectedRole: 'member',
      expectedRevision: 0,
      tenantId,
    }),
    membershipRepository.updateRole({
      userId: 'user-rev-3',
      roleKey: 'viewer',
      expectedRole: 'member',
      expectedRevision: 0,
      tenantId,
    }),
  ]);

  const successes = outcomes.filter(
    (o) => o.status === 'fulfilled'
  ).length;
  const failures = outcomes.filter(
    (o) => o.status === 'rejected'
  ).length;

  assert.equal(successes, 1);
  assert.equal(failures, 1);

  const found = await findMembership('user-rev-3');
  assert.equal(found.revision, 1);
});

test('membership revision: cross-tenant update is rejected', async () => {
  await createMembershipDirectly('user-rev-4', 'member', 'active', 0);

  const otherTenantId = new mongoose.Types.ObjectId().toString();

  await assert.rejects(
    async () => {
      await membershipRepository.updateRole({
        userId: 'user-rev-4',
        roleKey: 'manager',
        expectedRole: 'member',
        expectedRevision: 0,
        tenantId: otherTenantId,
      });
    },
    { code: 'TENANT_SCOPE_VIOLATION' }
  );

  const found = await findMembership('user-rev-4');
  assert.equal(found.role, 'member');
  assert.equal(found.revision, 0);
});

test('membership revision: missing revision on legacy membership is handled safely', async () => {
  await testDbConnection.db.collection('memberships').insertOne({
    userId: 'user-rev-5',
    role: 'member',
    status: 'active',
  });

  const result = await membershipRepository.updateRole({
    userId: 'user-rev-5',
    roleKey: 'manager',
    expectedRole: 'member',
    expectedRevision: 0,
    tenantId,
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.role, 'manager');
  assert.equal(result.data.revision, 1);

  const found = await findMembership('user-rev-5');
  assert.equal(found.role, 'manager');
  assert.equal(found.revision, 1);
});

test('membership revision: failed updates do not partially modify membership data', async () => {
  await createMembershipDirectly('user-rev-6', 'member', 'active', 0);

  await assert.rejects(
    async () => {
      await membershipRepository.updateRole({
        userId: 'user-rev-6',
        roleKey: 'admin',
        expectedRole: 'viewer',
        expectedRevision: 0,
        tenantId,
      });
    },
    { code: 'MEMBERSHIP_ROLE_CONFLICT' }
  );

  const found = await findMembership('user-rev-6');
  assert.equal(found.role, 'member');
  assert.equal(found.revision, 0);
});

test('membership revision: existing membership creation and role assignment remain compatible', async () => {
  const membership = await Membership.create({
    userId: 'user-rev-7',
    role: 'member',
    status: 'active',
  });

  assert.equal(membership.revision, 0);
  assert.equal(membership.role, 'member');
  assert.equal(membership.status, 'active');

  const result = await membershipRepository.updateRole({
    userId: 'user-rev-7',
    roleKey: 'manager',
    expectedRole: 'member',
    expectedRevision: 0,
    tenantId,
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.role, 'manager');
  assert.equal(result.data.revision, 1);
});
