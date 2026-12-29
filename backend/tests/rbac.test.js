'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { tenant } = require('./fixtures/rbac');
const { createServices } = require('../src/services');
const { catalogue, defaultRoles, systemKeys } = require('../src/modules/rbac/policy');
const { createRbacRepositoryProvider } = require('../src/modules/rbac/repositories');

const bases = { tenantRepository: { findBySlug: assert.fail }, brandingRepository: { findByTenantId: assert.fail } };
const tenantId = 'acme';
const principal = Object.freeze({ tenantId, userId: 'u', role: 'manager' });
const request = { principal, resource: 'projects', action: 'create' };
const create = { tenantId, key: 'ops', name: 'Operations' };
const target = { tenantId, roleId: 'acme-ops', expectedRevision: 0 };
const assignment = { tenantId, userId: 'u', roleKey: 'ops', expectedRole: 'manager' };
const denied = { allowed: false };
const operational = { code: 'AUTHORIZATION_SERVICE_ERROR' };

function setup() {
  const acme = tenant('acme');
  const globex = tenant('globex');
  globex.members[0].role = 'viewer';
  const services = createServices({ ...bases, rbacRepositoryProvider: ({ tenantId }) =>
    ({ acme, globex })[tenantId]?.repositories });
  return { ...acme, globex, rolesApi: services.roleService, evaluate: services.permissionService.evaluate };
}

for (const definition of defaultRoles) {
  test(definition.key + ' has exactly the approved tenant-local decisions', async () => {
    const { evaluate, members, grants } = setup();
    members[0].role = definition.key;
    for (const { resource, action, key } of catalogue) {
      assert.deepEqual(await evaluate({ principal, resource, action }), { allowed: definition.permissionKeys.includes(key) });
    }
    grants.get('acme-' + definition.key).clear();
    assert.deepEqual(await evaluate({ ...request, resource: 'users', action: 'read' }), denied);
  });
  test(definition.key + ' is protected even without grants', async () => {
    const { rolesApi, grants } = setup();
    const args = { ...target, roleId: 'acme-' + definition.key };
    grants.get(args.roleId).clear();
    for (const op of [rolesApi.create({ ...create, key: definition.key }), rolesApi.create({ ...create, name: definition.name }),
      rolesApi.update({ ...args, name: 'Changed' }), rolesApi.delete(args),
      rolesApi.assignPermissions({ ...args, permissionIds: ['acme-users.read'] }),
      rolesApi.removePermission({ ...args, permissionId: 'acme-users.read' })]) {
      await assert.rejects(op, { code: 'ROLE_PROTECTED' });
    }
  });
}

test('same Manager principal loses write immediately on Viewer assignment, isolated per tenant', async () => {
  const { rolesApi, evaluate, globex } = setup();
  assert.deepEqual(await evaluate(request), { allowed: true });
  assert.deepEqual(await evaluate({ ...request, principal: { ...principal, tenantId: 'globex' } }), denied);
  await rolesApi.assignRole({ ...assignment, roleKey: 'viewer' });
  assert.deepEqual(await evaluate(request), denied);
  await rolesApi.assignRole({ ...assignment, roleKey: 'manager', expectedRole: 'viewer' });
  assert.deepEqual(await evaluate(request), { allowed: true });
  assert.equal(globex.members[0].role, 'viewer');
});

test('missing and inactive records, stale legacy names and unknown pairs deny', async () => {
  for (const change of [
    f => f.members.pop(), f => { f.members[0].status = 'suspended'; },
    f => { f.members[0].role = 'Manager'; }, f => { f.members[0].role = 'legacy'; },
    f => { f.roles[2].isActive = false; }, f => { f.permissions[10].isActive = false; },
    f => f.permissions.splice(10, 1), f => f.grants.get('acme-manager').clear(),
    f => { f.members[0].role = 'member'; f.grants.get('acme-member').add('acme-projects.create'); },
  ]) {
    const f = setup();
    change(f);
    assert.deepEqual(await f.evaluate(request), denied);
  }
  const { evaluate } = setup();
  for (const input of [null, {}, { ...request, resource: '*' }, { ...request, action: 'unknown' },
    { ...request, principal: { ...principal, tenantId: '' } }, { ...request, tenantId: 'globex' }]) {
    assert.deepEqual(await evaluate(input), denied);
  }
});

test('configuration, scope and malformed storage errors fail closed without driver details', async () => {
  for (const change of [
    r => { r.tenantId = 'globex'; }, r => { delete r.permissionRepository.findByIds; },
    r => { r.roleRepository.findByKey = () => { throw Error('private database'); }; },
    r => { r.membershipRepository.findByUserAndTenant = () => ({ ok: true, data: { userId: 'other' } }); },
    r => { r.rolePermissionRepository.findPermissionsByRoleId = () => ({ ok: true, data: [{}] }); },
    r => { r.permissionRepository.findByIds = () => ({ ok: true, data: [{ tenantId: 'globex' }] }); },
  ]) {
    const f = setup();
    change(f.repositories);
    await assert.rejects(f.evaluate(request), e => e.code === operational.code && !e.cause && !JSON.stringify(e).includes('private'));
  }
  const basic = createServices(bases);
  assert.ok(basic.tenantService && basic.brandingService && basic.tenantConfigService);
  assert.equal(basic.permissionService, undefined);
  await assert.rejects(createServices({ ...bases, rbacRepositoryProvider: null }).permissionService.evaluate(request), operational);
});

test('custom CRUD, immutable key, revision checks, suspended references and permanent reservation', async () => {
  const { rolesApi: api, members } = setup();
  for (const patch of [{ key: 'Ops' }, { key: '*' }, { name: '' }, { isSystem: true }, { permissionKeys: [] }]) {
    await assert.rejects(api.create({ ...create, ...patch }), { code: 'INVALID_RBAC_INPUT' });
  }
  const result = await api.create(create);
  assert.equal(result.ok, true);
  assert.equal(result.data.isSystem, false);
  assert.equal((await api.list({ tenantId })).data.length, 6);
  assert.deepEqual(await api.findById({ tenantId, roleId: target.roleId }), await api.findByKey({ tenantId, key: 'ops' }));
  await assert.rejects(api.create(create), { code: 'DUPLICATE_RECORD' });
  await assert.rejects(api.update({ ...target, name: 'New', key: 'other' }));
  const update = { ...target, name: 'New' };
  assert.equal((await api.update(update)).data.revision, 1);
  await assert.rejects(api.update(update), { code: 'ROLE_REVISION_CONFLICT' });
  const remove = { ...target, expectedRevision: 1 };
  members[0].role = 'ops';
  for (const status of ['active', 'suspended']) {
    members[0].status = status;
    await assert.rejects(api.delete(remove), { code: 'ROLE_IN_USE' });
  }
  members[0] = { userId: 'u', status: 'active', role: 'manager' };
  assert.equal((await api.delete(remove)).data.isActive, false);
  await assert.rejects(api.assignRole(assignment), { code: 'ROLE_NOT_FOUND' });
  await assert.rejects(api.create(create), { code: 'DUPLICATE_RECORD' });
});

test('custom grants are additive, idempotent and removed individually', async () => {
  const { rolesApi: api, evaluate, permissions, grants } = setup();
  await api.create(create);
  await api.assignRole(assignment);
  assert.deepEqual(await evaluate(request), denied);
  const first = 'acme-projects.create';
  const second = 'acme-users.read';
  const add = (expectedRevision, ...permissionIds) => api.assignPermissions({ ...target, expectedRevision, permissionIds });
  for (const ids of [[first, first], ['unknown'], ['globex-users.read'], []]) await assert.rejects(add(0, ...ids));
  permissions[0].status = 'disabled';
  await assert.rejects(add(0, second), { code: 'PERMISSION_NOT_FOUND' });
  permissions[0].status = 'active';
  assert.equal((await add(0, first)).data.revision, 1);
  assert.deepEqual(await evaluate(request), { allowed: true });
  assert.equal((await add(1, first)).data.revision, 1);
  assert.equal((await add(1, second, 'acme-roles.read')).data.revision, 2);
  await assert.rejects(add(1, second), { code: 'ROLE_REVISION_CONFLICT' });
  await api.removePermission({ ...target, expectedRevision: 2, permissionId: first });
  assert.deepEqual(await evaluate(request), denied);
  assert.deepEqual([...grants.get(target.roleId)], [second, 'acme-roles.read']);
});

test('competing writes use the same revision fence', async () => {
  const { rolesApi: api } = setup();
  await api.create(create);
  const outcomes = await Promise.allSettled(['acme-users.read', 'acme-roles.read'].map(permissionId =>
    api.assignPermissions({ ...target, permissionIds: [permissionId] })));
  assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(r => r.status === 'rejected').reason.code, 'ROLE_REVISION_CONFLICT');
});

test('role assignment rejects stale, foreign, inactive, missing, suspended and ownership changes', async () => {
  const { rolesApi: api, members, roles } = setup();
  await api.create(create);
  await assert.rejects(api.assignRole({ ...assignment, tenantId: 'globex', expectedRole: 'viewer' }), { code: 'ROLE_NOT_FOUND' });
  await assert.rejects(api.assignRole({ ...assignment, expectedRole: 'member' }), { code: 'MEMBERSHIP_ROLE_CONFLICT' });
  await assert.rejects(api.assignRole({ ...assignment, roleKey: 'owner' }), { code: 'ROLE_PROTECTED' });
  roles.at(-1).isActive = false;
  await assert.rejects(api.assignRole(assignment), { code: 'ROLE_NOT_FOUND' });
  members[0].status = 'suspended';
  await assert.rejects(api.assignRole(assignment), { code: 'MEMBERSHIP_ROLE_CONFLICT' });
  members[0].role = 'owner';
  members[0].status = 'active';
  await assert.rejects(api.assignRole({ ...assignment, expectedRole: 'owner' }), { code: 'ROLE_PROTECTED' });
  members.length = 0;
  await assert.rejects(api.assignRole(assignment), { code: 'MEMBERSHIP_NOT_FOUND' });
});

test('storage provider resolves active registry scope, binds calls and refuses missing M4 exports', async () => {
  const data = tenant(tenantId);
  const record = { id: tenantId, status: 'active', _internal: { database: 'tenant_acme' } };
  const models = { Membership: {}, Role: {}, RolePermission: {}, Permission: {}, Session: {} };
  const database = {};
  const provider = createRbacRepositoryProvider({ masterName: 'registry', database,
    master: { tenantRepository: { findById: () => record } },
    provider: { getTenantModels: row => { assert.equal(row, record); return models; } } });
  await assert.rejects(provider({ tenantId }), { code: 'DATABASE_OPERATION_FAILED' });
  for (const name of Object.keys(models)) {
    if (name === 'Session') continue;
    database['create' + name + 'Repository'] = args => {
      assert.equal(args[name], models[name]);
      return data.repositories[name[0].toLowerCase() + name.slice(1) + 'Repository'];
    };
  }
  const repos = await provider({ tenantId });
  await assert.rejects(repos.roleRepository.findAll({ tenantId: 'globex' }), { code: 'TENANT_SCOPE_VIOLATION' });
  assert.deepEqual(await createServices({ ...bases, rbacRepositoryProvider: provider }).permissionService.evaluate(request), { allowed: true });
  await assert.rejects(provider({ tenantId, database: 'other' }));
  record.status = 'suspended';
  await assert.rejects(provider({ tenantId }));
  record.status = 'active';
  record._internal.database = 'registry';
  await assert.rejects(provider({ tenantId }));
});

test('demotion during permission lookup cannot release the old authorization', async () => {
  const f = setup();
  const read = f.repositories.permissionRepository.findByIds;
  f.repositories.permissionRepository.findByIds = args => {
    f.members[0].role = 'viewer';
    return read(args);
  };
  assert.deepEqual(await f.evaluate(request), denied);
});

test('legacy membership labels are unchanged by reads and metadata writes', async () => {
  const { members, evaluate, rolesApi } = setup();
  members[0].role = 'Editor';
  await rolesApi.create(create);
  await rolesApi.update({ ...target, name: 'Renamed' });
  assert.deepEqual(await evaluate(request), denied);
  assert.equal(members[0].role, 'Editor');
});

test('concurrent assignment and delete cannot leave a reference in the fenced fixture', async () => {
  const { rolesApi, members, roles } = setup();
  await rolesApi.create(create);
  const results = await Promise.allSettled([rolesApi.delete(target), rolesApi.assignRole(assignment)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.ok(roles.some(r => r.isActive && r.key === members[0].role));
});

test('management rejects scope substitution, malformed receipts and unsafe revisions', async () => {
  const { rolesApi, repositories } = setup();
  await rolesApi.create(create);
  for (const expectedRevision of [-1, undefined, 0.5, 2 ** 53]) {
    await assert.rejects(rolesApi.delete({ ...target, expectedRevision }), { code: 'INVALID_RBAC_INPUT' });
  }
  await assert.rejects(rolesApi.assignRole({ ...assignment, tenant: {} }), { code: 'INVALID_RBAC_INPUT' });
  repositories.roleRepository.update = () => ({ ok: false, error: 'private' });
  await assert.rejects(rolesApi.update({ ...target, name: 'New' }), { code: 'DATABASE_OPERATION_FAILED' });
  repositories.roleRepository.findAll = () => ({ ok: true, data: [{ tenantId: 'globex' }] });
  await assert.rejects(rolesApi.list({ tenantId }), { code: 'TENANT_SCOPE_VIOLATION' });
});
