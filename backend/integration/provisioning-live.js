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
  const directory = await mkdtemp(join(tmpdir(), 'tenantos-grants-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  async function approve(record) {
    await writeFile(join(directory, record.approvalId + '.json'), JSON.stringify({
      ...record, database: dbName, expiresAt: Date.now() + 60000,
    }), { mode: 0o600 });
  }
  async function provision(id) {
    const { stdout } = await execute(process.execPath, [join(__dirname, '../src/provision-worker.js'), id], {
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
  const owner = await provision(slug);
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
