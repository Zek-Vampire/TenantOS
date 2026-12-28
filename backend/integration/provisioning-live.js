'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const db = require('../../database/src');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const execute = require('node:util').promisify(require('node:child_process').execFile);
const { createPasswordService } = require('../src/modules/auth/password');

test('approved provisioning creates exact memberships and replays safely', async t => {
  const uri = process.env.TENANTOS_TEST_MONGODB_URI;
  assert.equal(uri, 'mongodb://127.0.0.1:27018');
  const slug = 'pilot-' + randomBytes(8).toString('hex');
  const dbName = slug.replace('-', '_');
  await db.connectMasterDatabase({ uri, dbName });
  const masterConnection = db.getMasterConnection();
  const provider = db.createTenantDatabaseProvider({
    connectionManager: db.createTenantConnectionManager({ uri }),
    modelRegistry: db.createTenantAuthModelRegistry(),
  });
  t.after(async () => {
    try {
      if (masterConnection.name === dbName) await masterConnection.dropDatabase();
    } finally {
      await provider.closeAll();
      await db.closeMasterDatabase();
    }
  });
  const master = db.createMasterDatabaseProvider({ masterConnection });
  async function checkIndexes(model, expected) {
    await model.init();
    const indexes = await model.listIndexes();
    for (const [key, unique] of expected) {
      const index = indexes.find(item => JSON.stringify(item.key) === JSON.stringify(key));
      assert.ok(index, model.modelName + ' missing ' + JSON.stringify(key));
      assert.equal(Boolean(index.unique), unique);
    }
    return indexes;
  }
  await checkIndexes(master.Identity, [[{ email: 1 }, true], [{ registrationOperationId: 1 }, true]]);
  await checkIndexes(master.Tenant, [[{ slug: 1 }, true], [{ '_internal.database': 1 }, true],
    [{ provisioningOperationId: 1 }, true]]);
  await t.test('provisioning indexes initialize without conflicting declarations', async t => {
    try {
      await checkIndexes(master.ProvisioningOperation, [
        [{ operationId: 1 }, true], [{ idempotencyKey: 1 }, true],
        [{ status: 1, updatedAt: 1 }, false], [{ status: 1, leaseExpiresAt: 1 }, false],
      ]);
    } finally {
      const indexes = await master.ProvisioningOperation.listIndexes();
      t.diagnostic('Provisioning indexes observed ' + JSON.stringify(indexes.map(index => index.name)));
      t.diagnostic('Provisioning TTL count ' +
        indexes.filter(index => Object.hasOwn(index, 'expireAfterSeconds')).length);
    }
  });
  await t.test('restart after membership write, replay and invitation', async t => {
    const directory = await mkdtemp(join(tmpdir(), 'tenantos-grants-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    async function approve(record) {
      await writeFile(join(directory, record.approvalId + '.json'), JSON.stringify({
        ...record, database: dbName, expiresAt: Date.now() + 60000,
      }), { mode: 0o600 });
    }
    async function provision(id, preload = []) {
      const { stdout } = await execute(process.execPath, [...preload, join(__dirname, '../src/provision-worker.js'), id], {
        env: { MONGO_URI: uri, MONGO_DB_NAME: dbName, TENANTOS_APPROVAL_DIR: directory },
        timeout: 20000,
      });
      return JSON.parse(stdout);
    }
    const passwordHash = await createPasswordService().hash(randomBytes(24).toString('hex'));
    const grant = { approvalId: slug, approved: true, kind: 'verified-creator', slug,
      tenantName: 'Pilot', frontendOrigin: 'https://pilot.example', name: 'Creator',
      email: 'creator@example.org', passwordHash };
    await approve(grant);
    // Stop only the child, after MongoDB acknowledges membership but before
    // the Saga checkpoints it. Keep the real persistence and lease predicates.
    const interrupt = join(directory, 'interrupt.cjs');
    await writeFile(interrupt, `
      const registration = require(${JSON.stringify(require.resolve('../../database/src/database/registration'))});
      const compose = registration.createRegistrationService;
      registration.createRegistrationService = options => compose({
        ...options, leaseDurationMs: 5000,
        createMembershipRepository(scope) {
          const repo = options.createMembershipRepository(scope);
          return { ...repo, async createForProvisioning(input) {
            await repo.createForProvisioning(input);
            process.exit(77);
          } };
        },
      });
    `, { mode: 0o600 });
    await assert.rejects(provision(slug, ['--require', interrupt]), { code: 77 });
    const pending = await master.tenantRepository.findBySlug(slug);
    assert.equal(pending.status, 'provisioning');
    const operation = await master.ProvisioningOperation.findOne({ idempotencyKey: slug }).lean();
    assert.ok(operation.leaseExpiresAt instanceof Date);
    assert.equal(operation.retentionUntil, undefined);
    const models = await provider.getProvisioningTenantModels(pending);
    await checkIndexes(models.Membership, [[{ userId: 1 }, true]]);
    assert.equal(await models.Membership.countDocuments({ role: 'owner' }), 1);
    await require('node:timers/promises').setTimeout(Math.max(0, +operation.leaseExpiresAt - Date.now() + 50));
    const owner = await provision(slug);
    assert.equal(owner.tenantId, pending.id);
    assert.deepEqual(await provision(slug), owner);
    const tenant = await master.tenantRepository.findBySlug(slug);
    assert.equal(tenant.id, owner.tenantId);
    assert.equal(tenant.frontendOrigin, grant.frontendOrigin);
    const { Membership } = await provider.getTenantModels(tenant);
    try {
      await approve({ approvalId: 'invite', approved: true, kind: 'invited-member',
        tenantId: owner.tenantId, email: 'invite@example.org', name: 'Member', passwordHash });
      const member = await provision('invite');
      assert.deepEqual(await provision('invite'), member);
      for (const [account, role] of [[owner, 'owner'], [member, 'member']]) {
        assert.equal((await Membership.findOne({ userId: account.userId })).role, role);
      }
      await approve({ ...grant, name: 'Changed' });
      await assert.rejects(provision(slug));
      assert.equal(await Membership.countDocuments(), 2);
    } finally {
      assert.equal(Membership.db.name, tenant._internal.database);
      await Membership.db.dropDatabase();
    }
  });
});

test('upgrade from legacy unnamed provisioning indexes preserves uniqueness', async t => {
  const uri = process.env.TENANTOS_TEST_MONGODB_URI;
  assert.equal(uri, 'mongodb://127.0.0.1:27018');
  const mongoose = require('node:module').createRequire(require.resolve('../../database/package.json'))('mongoose');
  const dbName = 'upgrade_' + randomBytes(10).toString('hex');
  const connection = await mongoose.createConnection(uri, { dbName, autoIndex: false }).asPromise();
  t.after(async () => {
    try { if (connection.name === dbName) await connection.dropDatabase(); }
    finally { await connection.close(); }
  });
  const model = db.createMasterDatabaseProvider({ masterConnection: connection }).ProvisioningOperation;
  for (const key of ['operationId', 'idempotencyKey']) {
    await model.collection.createIndex({ [key]: 1 }, { unique: true });
  }
  await model.createIndexes();
  const indexes = await model.listIndexes();
  for (const key of ['operationId', 'idempotencyKey']) {
    assert.ok(indexes.some(index => index.unique && index.key[key] === 1));
  }
});
