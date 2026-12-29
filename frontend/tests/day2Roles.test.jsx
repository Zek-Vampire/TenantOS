import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import RoleEditor from '../src/features/roles/components/RoleEditor.jsx';
import PermissionSelector from '../src/features/permissions/components/PermissionSelector.jsx';
import { catalogue, seed, roleActions, keyError, nameError, assignable } from '../src/features/roles/rolePolicy.js';
import { applyRoleDraft, rolesService } from '../src/features/roles/services/roles.service.js';
import { runMock } from '../src/services/mock/mockHandlers.js';
import { getTenantDb, saveTenantDb } from '../src/services/mock/mockDb.js';

const request = (method, path, body, tenantSlug = 'acme') => runMock({ method, path, body, tenantSlug });
const create = () => request('POST', '/rbac/roles', { key: 'support_agent', name: 'Support' }).role;
const update = (role, values) => request('PATCH', '/rbac/roles/' + role.id, { expectedRevision: role.revision, ...values }).role;
const add = (...permissionIds) => ({ command: 'add', permissionIds });
const remove = permissionId => ({ command: 'remove', permissionId });
const read = 'acme:users.read';
const failWith = (operation, code) => expect(operation).toThrow(expect.objectContaining({ code }));

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('uses one canonical catalogue, seven groups and a disabled demo-only legacy key', () => {
  const { items, groups } = request('GET', '/rbac/permissions');
  expect(groups.map(g => g.label)).toEqual(['Users','Roles','Projects','Branding','Billing','Audit Logs','Tenant Settings']);
  expect(items.filter(p => !p.disabled).map(p => p.key)).toEqual(catalogue);
  expect(items.filter(p => p.disabled).map(p => p.key)).toEqual(['roles.manage']);
  expect(Object.keys(seed)).toEqual(['owner','admin','manager','viewer','member']);
  expect(Object.values(seed).map(a => a.length)).toEqual([20,20,6,4,0]);
});

it('validates literal keys and normalized reserved display names without rewriting identity', () => {
  for (const key of [...Object.keys(seed), '', 'A', ' a', 'a ', '1a', 'a.b', 'x'.repeat(65)]) expect(keyError(key)).toBeTruthy();
  expect(keyError('a_0-' + 'x'.repeat(60))).toBeUndefined();
  expect(nameError(' ＡＤＭＩＮ ')).toBeTruthy();
  expect(nameError('Member support')).toBeUndefined();
});

it('separates action gates, limits legacy access to demo and never implies delegation', () => {
  const actions = (...keys) => roleActions(k => keys.includes(k), true, true);
  expect(actions('roles.read')).toMatchObject({ read:true, create:false, update:false, delete:false, grants:false });
  expect(actions('roles.read','roles.create')).toMatchObject({ create:true, update:false, delete:false });
  expect(actions('roles.read','roles.update')).toMatchObject({ update:true, grants:false, assign:false });
  expect(actions('roles.read','roles.delete')).toMatchObject({ update:false, delete:true });
  expect(actions('roles.read','unknown').create).toBe(false);
  expect(actions('roles.read','roles.manage')).toMatchObject({ grants:true, assign:false });
  expect(Object.values(roleActions(() => true, false, true)).some(Boolean)).toBe(false);
});

it('creates empty roles, rejects key mutation and reserves deleted keys', () => {
  const role = create();
  expect(role).toMatchObject({ key:'support_agent', revision:0, permissions:[], isActive:true });
  failWith(() => update(role,{ name:'Sales', key:'sales' }), 'INVALID_RBAC_INPUT');
  failWith(() => update(role,{ name:'Sales', expectedRevision:-1 }), 'INVALID_RBAC_INPUT');
  failWith(() => update(role,{ name:'Sales', expectedRevision:2 ** 53 }), 'INVALID_RBAC_INPUT');
  const saved = update(role,{ name:'Support Team' });
  expect(saved).toMatchObject({ key:role.key, revision:1 });
  failWith(() => request('DELETE','/rbac/roles/'+role.id,{expectedRevision:0}), 'ROLE_REVISION_CONFLICT');
  request('DELETE','/rbac/roles/'+role.id,{expectedRevision:1});
  failWith(create, 'DUPLICATE_RECORD');
  failWith(() => update(saved,{name:'Retry'}), 'ROLE_NOT_FOUND');
});

it('validates tenant-local IDs and applies additive and explicit revocation commands with revision checks', () => {
  const role = create();
  for (const ids of [[read,read], ['globex:users.read'], ['acme:roles.manage'], [], ['acme:unknown']])
    failWith(() => update(role,add(...ids)), 'INVALID_RBAC_INPUT');
  const a = update(role,add(read,'acme:users.invite'));
  expect(a.revision).toBe(1);
  expect(update(a,add(read)).revision).toBe(1);
  failWith(() => update(role,add(read)), 'ROLE_REVISION_CONFLICT');
  const b = update(a,add('acme:billing.read'));
  expect(b.permissions).toHaveLength(3);
  const c = update(b,remove(read));
  expect(c.permissions).toEqual(['users.invite','billing.read']);
  expect(update(c,remove(read)).revision).toBe(3);
});

it('protects system role writes and counts suspended references', () => {
  failWith(() => request('PATCH','/rbac/roles/role-admin',{name:'Changed',expectedRevision:0}), 'ROLE_PROTECTED');
  const db = getTenantDb('acme');
  db.users.find(user => user.roleId === 'role-billing').status = 'suspended';
  saveTenantDb('acme',db);
  failWith(() => request('DELETE','/rbac/roles/role-billing',{expectedRevision:0}), 'ROLE_IN_USE');
});

it('excludes inactive and ownership targets and refuses stale membership assignments', () => {
  expect(assignable({ key:'owner', isActive:true })).toBe(false);
  expect(assignable({ key:'editor', isActive:false })).toBe(false);
  const db = getTenantDb('acme');
  db.roles.find(r => r.key === 'manager').isActive = false;
  saveTenantDb('acme',db);
  failWith(() => request('PATCH','/rbac/memberships/usr-3/role',{roleKey:'manager',expectedRole:'admin'}),'MEMBERSHIP_ROLE_CONFLICT');
  expect(() => request('PATCH','/rbac/memberships/usr-3/role',{roleKey:'manager',expectedRole:'viewer'})).toThrow();
  expect(getTenantDb('acme').users.find(u => u.id === 'usr-3').roleId).toBe('role-viewer');
});

it('never offers protected, inactive or read-only role mutations', () => {
  for (const key of Object.keys(seed)) {
    const role = { ...createFixture(), key, isSystem:true };
    const view = render(<RoleEditor role={role} groups={[]} canEdit onDelete={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
    view.unmount();
  }
  const view = render(<RoleEditor role={{ ...createFixture(), isActive:false }} groups={[]} canEdit onDelete={vi.fn()} />);
  expect(screen.queryByRole('button')).toBeNull();
  view.rerender(<RoleEditor role={createFixture()} groups={[]} />);
  expect(screen.queryByRole('button')).toBeNull();
});

function createFixture() {
  return { id:'r', name:'Support', key:'support', isActive:true, revision:2, description:'', permissions:[] };
}

it('limits group selection to eligible keys and shows a mixed group', () => {
  const group = request('GET','/rbac/permissions').groups[0];
  group.permissions[2].disabled = true;
  group.permissions.push({ key:'unapproved', label:'Unknown' });
  const change = vi.fn();
  render(<PermissionSelector groups={[group]} value={['users.read']} onChange={change}/>);
  const [all,,,disabled,,unknown] = screen.getAllByRole('checkbox');
  expect(all.indeterminate).toBe(true);
  expect(disabled.disabled && unknown.disabled).toBe(true);
  fireEvent.click(all);
  expect(change).toHaveBeenCalledWith(['users.invite','users.read','users.remove']);
});

it('preserves a draft on conflict and requires review before retrying with the latest revision', async () => {
  const save = vi.fn().mockRejectedValueOnce({code:'ROLE_REVISION_CONFLICT'}).mockResolvedValueOnce({});
  const fresh = { ...createFixture(), revision:3, description:'Concurrent' };
  const view = render(<RoleEditor role={createFixture()} groups={[]} canEdit onSave={save} onReload={async () => fresh}/>);
  fireEvent.change(screen.getByLabelText('Name'), {target:{value:'Draft'}});
  const submit = screen.getByText('Save changes').closest('button');
  fireEvent.click(submit);
  fireEvent.click(await screen.findByText('Load latest role'));
  const review = await screen.findByText('I reviewed the changes');
  expect(submit.disabled).toBe(true);
  expect(screen.getByLabelText('Name').value).toBe('Draft');
  expect(screen.getByLabelText('Description').value).toBe('Concurrent');
  expect(save).toHaveBeenCalledTimes(1);
  fireEvent.click(review);
  fireEvent.click(submit);
  await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({name:'Draft'}),fresh));
  view.rerender(<RoleEditor role={{ ...fresh, name:'Draft', revision:4 }} groups={[]} canEdit onSave={save}/>);
  expect(screen.getByText(/Revision 4/)).toBeTruthy();
  expect(screen.getByLabelText('Name').value).toBe('Draft');
});

it('reports confirmed operations and stops after the first partial failure', async () => {
  const role = { ...createFixture(), permissions:['users.read','users.update'], id:'r', revision:2 };
  const addSpy = vi.spyOn(rolesService,'assignPermissions')
    .mockResolvedValueOnce({role:{...role,revision:3}});
  const removeSpy = vi.spyOn(rolesService,'removePermission')
    .mockRejectedValueOnce({code:'DATABASE_OPERATION_FAILED'});
  await expect(applyRoleDraft(role,{...role, permissions:['billing.read']},request('GET','/rbac/permissions').items,'acme'))
    .rejects.toMatchObject({code:'DATABASE_OPERATION_FAILED',confirmed:[{command:'add',revision:3}]});
  expect(addSpy).toHaveBeenCalledTimes(1);
  expect(removeSpy).toHaveBeenCalledTimes(1);
  expect(addSpy.mock.calls[0][2]).toBe(2);
});

it('keeps creation metadata separate, rejects reserved keys and prevents double submission', async () => {
  const save = vi.fn().mockResolvedValue({});
  const { container } = render(<RoleEditor groups={[]} canEdit onSave={save}/>);
  fireEvent.change(screen.getByLabelText('Name'),{target:{value:'Support'}});
  fireEvent.change(screen.getByLabelText('Role key'),{target:{value:'owner'}});
  fireEvent.submit(container.querySelector('form'));
  expect(screen.getByLabelText('Role key').getAttribute('aria-invalid')).toBe('true');
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Role key'),{target:{value:'support_agent'}});
  fireEvent.submit(container.querySelector('form'));
  fireEvent.submit(container.querySelector('form'));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(save.mock.calls[0][0]).toEqual({name:'Support',key:'support_agent',description:''});
});

it('shows safe failure guidance without leaking driver messages or clearing the draft', async () => {
  const cases = [
    ['INVALID_RBAC_INPUT', /Check the role fields/],
    ['PERMISSION_DENIED', /no longer have access/],
    ['ROLE_PROTECTED', /Protected roles/],
    ['ROLE_NOT_FOUND', /no longer available/],
    ['ROLE_IN_USE', /still assigned/],
    ['DUPLICATE_RECORD', /key or name is taken/],
    ['DATABASE_OPERATION_FAILED', /could not be saved/],
  ];
  for (const [code, expected] of cases) {
    const save = vi.fn().mockRejectedValue({code, message:'private driver detail'});
    const view = render(<RoleEditor role={createFixture()} groups={[]} canEdit onSave={save}/>);
    fireEvent.change(screen.getByLabelText('Name'), {target:{value:'Support team'}});
    fireEvent.submit(view.container.querySelector('form'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(expected);
    expect(alert.textContent).not.toContain('private driver detail');
    expect(screen.getByLabelText('Name').value).toBe('Support team');
    expect(save).toHaveBeenCalledTimes(1);
    view.unmount();
  }
});
