'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runtimeFixture } = require('./fixtures/rbac-runtime');

const request = tenantId => ({
  principal: { userId: 'u', tenantId, role: 'manager' }, resource: 'projects', action: 'create',
});
const build = hooks => hooks.buildContainer({ masterConnection: {} });
const unavailable = { code: 'AUTHORIZATION_SERVICE_ERROR', statusCode: 500 };

test('production hooks build frozen services from the shared tenant registry and respect drain', async () => {
  const { a, b, selected, hooks } = runtimeFixture();
  const lifecycle = hooks();
  const container = build(lifecycle);
  const { permissionService, roleService, authService } = container;
  for (const item of [container, permissionService, roleService]) assert.ok(Object.isFrozen(item));
  assert.equal(typeof authService.authenticateAccessToken, 'function');
  assert.deepEqual(Object.keys(permissionService), ['evaluate']);
  assert.deepEqual(Object.keys(container).sort(), ['authService', 'brandingService', 'permissionService',
    'resolveTenantDatabase', 'roleService', 'tenantConfigService', 'tenantService']);
  const tenantId = a.record.id;
  const evaluate = permissionService.evaluate;
  assert.deepEqual(selected, []);
  assert.deepEqual(await Promise.all([evaluate(request(tenantId)), evaluate(request(b.record.id))]),
    [{ allowed: true }, { allowed: false }]);
  assert.deepEqual(selected.sort(), [tenantId, b.record.id]);
  await roleService.assignRole({ tenantId, userId: 'u', expectedRole: 'manager', roleKey: 'viewer' });
  assert.deepEqual(await evaluate(request(tenantId)), { allowed: false });
  lifecycle.stopAcceptingTenantConnections();
  await assert.rejects(evaluate(request(tenantId)), unavailable);
  await assert.rejects(roleService.list({ tenantId }), { code: 'DATABASE_OPERATION_FAILED' });
});

test('runtime rejects foreign role and permission IDs and storage overrides', async () => {
  const { hooks, a, b } = runtimeFixture();
  const { roleService: roles, permissionService } = build(hooks());
  const tenantId = a.record.id;
  const { data } = await roles.create({ tenantId, key: 'ops', name: 'Ops' });
  await assert.rejects(roles.findById({ tenantId: b.record.id, roleId: data._id }), { code: 'ROLE_NOT_FOUND' });
  await assert.rejects(roles.assignPermissions({ tenantId, roleId: data._id, expectedRevision: 0,
    permissionIds: [b.permissions[0]._id] }), { code: 'PERMISSION_NOT_FOUND' });
  assert.equal(a.grants.get(data._id).size, 0);
  await assert.rejects(roles.list({ tenantId, database: 'tenant_b' }), { code: 'INVALID_RBAC_INPUT' });
  assert.deepEqual(await permissionService.evaluate({ ...request(tenantId), tenantId: b.record.id }), { allowed: false });
  a.grants.get(tenantId + '-manager').clear();
  assert.deepEqual(await permissionService.evaluate(request(tenantId)), { allowed: false });
});

test('injected provider is private and reachable only after active registry assignment', async () => {
  const { hooks, a, b, selected } = runtimeFixture();
  const tenantId = a.record.id;
  const calls = [];
  const lifecycle = hooks(scope => { calls.push(scope); return a.repositories; });
  const { permissionService: { evaluate }, roleService } = build(lifecycle);
  assert.deepEqual(await evaluate(request(tenantId)), { allowed: true });
  assert.deepEqual(calls, [{ tenantId }]);
  assert.deepEqual(selected, []);
  await assert.rejects(roleService.list({ tenantId: b.record.id }), { code: 'TENANT_SCOPE_VIOLATION' });
  a.record.status = 'suspended';
  await assert.rejects(evaluate(request(tenantId)), unavailable);
  a.record.status = 'active';
  a.record._internal.database = 'registry';
  await assert.rejects(evaluate(request(tenantId)), unavailable);
  await assert.rejects(evaluate(request('unknown')), unavailable);
  assert.equal(calls.length, 2);
});

test('production refuses absent, incomplete or malformed RBAC dependencies', () => {
  for (const change of [
    db => { db.authModelDefinitions.length = 2; },
    db => { db.authModelDefinitions.push(db.authModelDefinitions[2]); },
    db => { delete db.createRoleRepository; },
    db => { delete db.createPermissionRepository; },
    db => { delete db.createRolePermissionRepository; },
  ]) {
    const { database, hooks } = runtimeFixture();
    change(database);
    assert.throws(() => build(hooks()), { code: 'RBAC_CONFIGURATION_ERROR' });
  }
  const { hooks } = runtimeFixture();
  assert.throws(() => build(hooks(null)), { code: 'RBAC_CONFIGURATION_ERROR' });
});

test('tenant-only test configuration omits both services and partial wiring fails closed', () => {
  const { database, hooks } = runtimeFixture();
  const settings = { isTest: true, mongoDbName: 'registry' };
  assert.throws(() => build(hooks(undefined, settings)), { code: 'RBAC_CONFIGURATION_ERROR' });
  delete database.createRoleRepository;
  delete database.createPermissionRepository;
  delete database.createRolePermissionRepository;
  database.authModelDefinitions.length = 2;
  assert.throws(() => build(hooks()), { code: 'RBAC_CONFIGURATION_ERROR' });
  const container = build(hooks(undefined, settings));
  assert.equal(container.permissionService, undefined);
  assert.equal(container.roleService, undefined);
});

test('runtime rejects missing models, incomplete methods and private driver failures', async () => {
  for (const change of [
    a => { delete a.models.Permission; },
    a => { delete a.repositories.membershipRepository.updateRole; },
    a => { a.repositories.roleRepository.findByKey = () => { throw Error('private driver'); }; },
  ]) {
    const { hooks, a } = runtimeFixture();
    const container = build(hooks());
    change(a);
    await assert.rejects(container.permissionService.evaluate(request(a.record.id)), error =>
      error.code === unavailable.code && !error.cause && !JSON.stringify(error).includes('private'));
  }
});

test('draining during registry or membership lookup prevents subsequent RBAC storage calls', async () => {
  const { hooks, master, a } = runtimeFixture();
  const input = request(a.record.id);
  let calls = 0;
  const injected = hooks(() => { calls++; return a.repositories; });
  const lookup = master.tenantRepository.findById;
  master.tenantRepository.findById = args => {
    injected.stopAcceptingTenantConnections();
    return lookup(args);
  };
  await assert.rejects(build(injected).permissionService.evaluate(input), unavailable);
  assert.equal(calls, 0);
  master.tenantRepository.findById = lookup;
  for (const provider of [undefined, () => a.repositories]) {
    const lifecycle = hooks(provider);
    a.repositories.membershipRepository.findByUserAndTenant = () => {
      lifecycle.stopAcceptingTenantConnections();
      return { ok: true, data: a.members[0] };
    };
    a.repositories.roleRepository.findByKey = () => { calls++; return { ok: true, data: null }; };
    await assert.rejects(build(lifecycle).permissionService.evaluate(input), unavailable);
    assert.equal(calls, 0);
  }
});

test('shutdown during repository construction stops the next factory', async () => {
  const { database, hooks, a } = runtimeFixture();
  const lifecycle = hooks();
  const container = build(lifecycle);
  let calls = 0;
  database.createRoleRepository = async () => {
    lifecycle.stopAcceptingTenantConnections();
    return a.repositories.roleRepository;
  };
  database.createPermissionRepository = () => { calls++; return a.repositories.permissionRepository; };
  await assert.rejects(container.permissionService.evaluate(request(a.record.id)), unavailable);
  assert.equal(calls, 0);
});
