'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createProvisioner } = require('../src/modules/auth/provisioning');

test('provisioning requires a trusted approval and rejects role or target injection before writes', async () => {
  let writes = 0;
  const write = () => { writes++; };
  let approval;
  const provision = createProvisioner({
    registration: { registerNewTenant: write, registerExistingTenant: write },
    tenantRepository: { findBySlug: () => null },
    resolveApproval: () => approval,
    normalizeFrontendOrigin: value => value,
  });
  const grant = { approvalId: 'id', approved: true, kind: 'invited-member',
    tenantId: 'a'.repeat(24), name: 'Alex', email: 'alex@example.org', passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$' + 'A'.repeat(22) + '$' + 'A'.repeat(43) };
  await assert.rejects(provision(grant), { code: 'AUTH_INVALID_CREDENTIALS' });
  for (approval of [null, { ...grant, approved: false }, { ...grant, approvalId: 'other' },
    { ...grant, role: 'owner' }, { ...grant, kind: 'admin' }, { ...grant, tenantId: '' },
    { ...grant, passwordHash: 'plaintext' }, { ...grant, kind: 'verified-creator' },
    { ...grant, slug: 'other' }]) {
    await assert.rejects(provision('id'), { code: 'AUTH_INVALID_CREDENTIALS' });
  }
  assert.equal(writes, 0);
});

test('missing provisioning dependencies fail closed', () => {
  assert.throws(() => createProvisioner(), { code: 'AUTH_CONFIGURATION_ERROR' });
});

test('only verified creators become owners and invitations always yield members', async () => {
  const tenant = { id: '1'.repeat(24), status: 'active', frontendOrigin: 'https://pilot.example' };
  const common = { approved: true, email: 'test@example.org', name: 'Test', passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$' + 'A'.repeat(22) + '$' + 'A'.repeat(43) };
  const grants = new Map([
    ['create', { ...common, approvalId: 'create', kind: 'verified-creator',
      slug: 'pilot', tenantName: 'Pilot', frontendOrigin: tenant.frontendOrigin }],
    ['invite', { ...common, approvalId: 'invite', kind: 'invited-member', tenantId: tenant.id }],
  ]);
  const writes = [];
  const capture = path => request => {
    writes.push([path, request.role]);
    const completedAt = new Date();
    return { completed: true, identity: { id: 'user' }, tenant, operation: {
      status: 'completed', type: path + '_tenant', completedAt,
      retentionUntil: new Date(+completedAt + 90 * 86400000),
      tenantId: tenant.id, identityId: 'user', idempotencyKey: request.idempotencyKey,
      requestFingerprint: request.requestFingerprint,
    } };
  };
  const provision = createProvisioner({
    registration: { registerNewTenant: capture('new'), registerExistingTenant: capture('existing') },
    tenantRepository: { findBySlug: () => tenant },
    normalizeFrontendOrigin: value => value,
    resolveApproval: id => grants.get(id),
  });
  for (const id of ['create', 'invite']) {
    assert.deepEqual(await provision(id), { tenantId: tenant.id, userId: 'user' });
    grants.delete(id);
    await assert.rejects(provision(id), { code: 'AUTH_INVALID_CREDENTIALS' });
  }
  assert.deepEqual(writes, [['new', 'owner'], ['existing', 'member']]);
});

test('operator approvals are private, unexpired, database-bound regular files', async t => {
  const { readApproval } = require('../src/provision-worker');
  const { mkdtemp, writeFile, rm, chmod, symlink } = require('node:fs/promises');
  const { join } = require('node:path');
  const directory = await mkdtemp(join(require('node:os').tmpdir(), 'approval-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'grant.json');
  const write = expiresAt => writeFile(file, JSON.stringify({
    database: 'master', expiresAt, approvalId: 'grant', approved: true,
  }), { mode: 0o600 });
  const read = (id = 'grant', db = 'master') => readApproval(directory, id, db);

  // Platforms without process.getuid (for example Windows) cannot verify
  // file ownership. readApproval fails closed before any file-level check.
  if (typeof process.getuid !== 'function') {
    await assert.rejects(read(), /ownership verification is not supported/);
    await assert.rejects(read('grant', 'wrong'), /ownership verification is not supported/);
    return;
  }

  await write(Date.now() - 1);
  await assert.rejects(read());
  await write(Date.now() + 60000);
  assert.deepEqual(await read(), { approvalId: 'grant', approved: true });
  await assert.rejects(read('grant', 'wrong'));
  await assert.rejects(read('../grant'));
  await symlink(file, join(directory, 'alias.json'));
  await assert.rejects(read('alias'), { code: 'ELOOP' });
  await chmod(file, 0o644);
  await assert.rejects(read());
  await chmod(file, 0o600);
  await chmod(directory, 0o755);
  await assert.rejects(read());
});
