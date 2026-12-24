import { orderMembers } from '../orderMembers';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import FilterChips from '../../../components/FilterChips.jsx';
import { Button, Badge } from '../../../components/Primitives.jsx';
import { useSearchParams } from 'react-router-dom';
import ConfirmDialog from '../../../components/ConfirmDialog.jsx';
import { useCallback, useRef, useState } from 'react';
import { useAuthContext } from '../../../contexts/AuthContext.jsx';
import Icon from '../../../components/Icon.jsx';
import InviteUserDialog from '../components/InviteUserDialog.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useToast } from '../../../components/ToastProvider.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { formatDate, formatMemberCount } from '../../../utils/format.js';
import { rolesService } from '../../roles/services/roles.service.js';
import { usersService } from '../services/users.service.js';

const STATUS_BADGE = { active: 'success', invited: 'warning', suspended: 'danger' };

function initialsFor(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part[0].toUpperCase()).join('') || '?';
}

// Only the status is shareable. Keep names and email searches out of history.
export function UsersRoute() {
  const [params, navigate] = useSearchParams();
  const requested = params.get('status');
  const status = Object.hasOwn(STATUS_BADGE, requested) ? requested : '';
  function changeStatus(next) {
    const updated = new URLSearchParams(params);
    if (next) updated.set('status', next);
    else updated.delete('status');
    navigate(updated);
  }
  return <UsersPage filter={status} onFilter={changeStatus} />;
}

export default function UsersPage({ filter, onFilter } = {}) {
  const { slug, usingMocks } = useTenant();
  const { user: currentUser } = useAuthContext();
  const canUpdate = usePermission('users.update') && usingMocks;
  const toast = useToast();
  const canInvite = usePermission('users.invite');
  const canAssign = usePermission('roles.assign');
  const canRemove = usePermission('users.remove');

  const [pending, setPending] = useState(null);
  const searchRef = useRef(null);
  const [order, setOrder] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput.trim(), searchInput.trim() ? 300 : 0);
  const [localFilter, setLocalFilter] = useState('');
  const statusFilter = filter ?? localFilter;
  const setStatusFilter = onFilter ?? setLocalFilter;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [rowError, setRowError] = useState(null);
  const [busyId, setBusyId] = useState(null);



  const loader = useCallback(
    async (signal) => {
      const [users, roles] = await Promise.all([
        usersService.getUsers({ search, status: statusFilter, tenantSlug: slug, signal }),
        canAssign || canInvite ? rolesService.getRoles(slug, { signal }) : { items: [] },
      ]);
      return { users, roles };
    },
    [slug, search, statusFilter, canAssign, canInvite]
  );

  const { data, status, error, reload } = useApiResource(loader, [slug, search, statusFilter, canAssign, canInvite]);

  const member = pending && pending.slug === slug && pending.actor === currentUser?.email
    ? data?.users.items.find(item => item.id === pending.id && item.email === pending.email &&
      item.status === pending.status && item.email !== currentUser?.email)
    : null;
  const removing = pending?.action === 'remove';

  function requestConfirmation(user, action) {
    setPending({ id: user.id, email: user.email, status: user.status, slug, actor: currentUser?.email, action });
  }

  function confirmChange() {
    setPending(null);
    if (!member || busyId || status !== 'ready') return;
    searchRef.current?.focus();
    if (removing && canRemove) {
      return updateMember(member, () => usersService.removeUser(member.id, slug), 'Membership removed.');
    }
    if (!removing && canUpdate && member.status === 'active') {
      return updateMember(member, () => usersService.updateMembership(member.id, 'suspended', slug),
        'Membership suspended.');
    }
  }

  async function updateMember(user, operation, message) {
    if (busyId || user.email === currentUser?.email) return;
    setRowError(null);
    setBusyId(user.id);
    try {
      const result = await operation();
      if (!result?.ok && result?.user?.id !== user.id) throw new Error('Change was not confirmed.');
      toast.notify(message);
      reload();
    } catch (err) {
      setRowError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  function changeRole(user, roleId) {
    if (canAssign) return updateMember(user,
      () => usersService.updateUserRole(user.id, roleId, slug), 'Role updated for ' + user.email);
  }

  function toggleMembership(user) {
    if (!canUpdate) return;
    if (user.status === 'active') return requestConfirmation(user, 'suspend');
    if (user.status === 'suspended') {
      return updateMember(user, () => usersService.updateMembership(user.id, 'active', slug),
        'Membership activated.');
    }
  }

  const filtered = Boolean(search || statusFilter);
  const settled = status === 'ready' && search === searchInput.trim();
  function clearFilters() {
    setSearchInput('');
    if (statusFilter) setStatusFilter('');
    searchRef.current?.focus();
  }

  const memberCount = data?.users.items.length || 0;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="eyebrow">Team {usingMocks && '(demo)'}</div>
          <h2 className="page__title">Users</h2>
          <p className="page__subtitle">Invite people and give each one a role.</p>
        </div>
        {canInvite ? (
          <Button onClick={() => setDialogOpen(true)}>
            <Icon name="plus" size={16} />
            Invite user
          </Button>
        ) : null}
      </div>

      {rowError ? (
        <div className="alert" role="alert">
          <Icon name="alertCircle" size={16} />
          <span>{rowError}</span>
        </div>
      ) : null}

      <div className="card card--flush">
        <div className="table-toolbar">
          <div className="search-field">
            <Icon name="search" size={16} className="search-field__icon" />
            <input
              ref={searchRef}
              type="search"
              placeholder="Search name or email"
              aria-label="Search users"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          <div className="select-field">
            <Icon name="layers" size={15} className="select-field__icon" />
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="invited">Invited</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
          <div className="select-field">
            <span className="select-field__icon" aria-hidden="true">⇅</span>
            <select aria-label="Sort members" value={order} onChange={event => setOrder(event.target.value)}>
              <option value="">Default order</option>
              <option value="ascending">Name A–Z</option>
              <option value="descending">Name Z–A</option>
            </select>
          </div>
          {statusFilter && searchInput.trim() ? (
            <FilterChips
              filters={[
                { id: 'status', label: 'Status · ' + statusFilter },
                { id: 'search', label: 'Search · ' + searchInput.trim() },
              ]}
              onRemove={id => {
                if (id === 'status') setStatusFilter('');
                else {
                  setSearchInput('');
                }
                searchRef.current?.focus();
              }}
              onClear={clearFilters}
            />
          ) : Boolean(searchInput || statusFilter || search) && (
            <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
          )}
          <span className="table-toolbar__meta" role="status" aria-atomic="true">
            {settled && data ? formatMemberCount(memberCount) : ''}
          </span>
        </div>

        <div className="card__body">
          <StateFeedback
            status={status}
            error={error}
            onRetry={reload}
            skeleton
            isEmpty={Boolean(data) && data.users.items.length === 0}
            emptyTitle={filtered ? 'No users match these filters' : 'No members yet'}
            emptyDescription={filtered ? 'Change the search or status filter.' : undefined}
            emptyAction={filtered && (
              <button type="button" className="btn" onClick={clearFilters}>Show all members</button>
            )}
            loadingLabel="Loading users…"
          >
            {data ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col" aria-sort={order || undefined}>User</th>
                      <th scope="col">Role</th>
                      <th scope="col">Status</th>
                      <th scope="col">Last active</th>
                      <th scope="col" className="table__actions">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderMembers(data.users.items, order).map((user) => (
                      <tr key={user.id}>
                        <td data-label="User">
                          <div className="user-cell">
                            <span className="user-avatar user-avatar--soft" aria-hidden="true">
                              {initialsFor(user.name)}
                            </span>
                            <div className="user-cell__text">
                              <div className="user-cell__name">{user.name}</div>
                              <div className="user-cell__email">{user.email}</div>
                            </div>
                          </div>
                        </td>
                        <td data-label="Role">
                          {canAssign && user.email !== currentUser?.email ? (
                            <select
                              className="table-select"
                              aria-label={`Role for ${user.email}`}
                              value={user.roleId}
                              disabled={Boolean(busyId)}
                              onChange={(event) => changeRole(user, event.target.value)}
                            >
                              {data.roles.items.map((role) => (
                                <option key={role.id} value={role.id}>
                                  {role.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            user.role
                          )}
                        </td>
                        <td data-label="Status">
                          <Badge tone={STATUS_BADGE[user.status]} dot>{user.status}</Badge>
                        </td>
                        <td className="table__muted" data-label="Last active">
                          {user.lastActiveAt ? formatDate(user.lastActiveAt) : 'Never'}
                        </td>
                        <td className="table__actions" data-label="Actions">
                          {canUpdate && user.email !== currentUser?.email && user.status !== 'invited' && (
                            <button type="button" className="btn" disabled={Boolean(busyId)}
                              onClick={() => toggleMembership(user)}>
                              {user.status === 'active' ? 'Suspend' : 'Activate'}
                            </button>
                          )}
                          {canRemove && user.email !== currentUser?.email ? (
                            <button
                              type="button"
                              className="icon-btn icon-btn--danger"
                              disabled={Boolean(busyId)}
                              onClick={() => requestConfirmation(user, 'remove')}
                              aria-label={`Remove ${user.email}`}
                              title="Remove from workspace"
                            >
                              <Icon name="trash" size={16} />
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </StateFeedback>
        </div>
      </div>

      {member && status === 'ready' && (removing ? canRemove : canUpdate) && (
        <ConfirmDialog
          title={removing ? 'Remove member?' : 'Suspend access?'}
          action={removing ? 'Remove member' : 'Suspend access'}
          onCancel={() => setPending(null)}
          onConfirm={confirmChange}
        >
          <p><strong>{member.email}</strong> · {slug}</p>
          <p>{removing
            ? 'This removes membership in this workspace only. Returning requires a new invitation.'
            : 'This member loses access to this workspace until you activate their membership again.'}</p>
        </ConfirmDialog>
      )}

      <InviteUserDialog
        open={canInvite && dialogOpen}
        roles={data?.roles.items || []}
        onClose={() => setDialogOpen(false)}
        onInvited={(user) => {
          toast.notify(`Demo invitation recorded for ${user?.email || 'the new teammate'}.`);
          reload();
        }}
      />
    </div>
  );
}
