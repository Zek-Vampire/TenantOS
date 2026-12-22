import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthContext } from '../../../contexts/AuthContext.jsx';
import Icon from '../../../components/Icon.jsx';
import InviteUserDialog from '../components/InviteUserDialog.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useToast } from '../../../components/ToastProvider.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { formatDate } from '../../../utils/format.js';
import { rolesService } from '../../roles/services/roles.service.js';
import { usersService } from '../services/users.service.js';

const STATUS_BADGE = { active: 'badge--active', invited: 'badge--pending', suspended: 'badge--danger' };

function initialsFor(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part[0].toUpperCase()).join('') || '?';
}

export default function UsersPage() {
  const { slug, usingMocks } = useTenant();
  const { user: currentUser } = useAuthContext();
  const canUpdate = usePermission('users.update') && usingMocks;
  const toast = useToast();
  const canInvite = usePermission('users.invite');
  const canAssign = usePermission('roles.assign');
  const canRemove = usePermission('users.remove');

  const searchRef = useRef(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [rowError, setRowError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    if (searchInput.trim() === search) return;
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput, search]);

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

  const { data, status, error, reload } = useApiResource(loader, [slug, search, statusFilter]);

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
    const suspend = user.status === 'active';
    if (!canUpdate || (suspend && !window.confirm('Suspend workspace access for ' + user.email + '?'))) return;
    return updateMember(user,
      () => usersService.updateMembership(user.id, suspend ? 'suspended' : 'active', slug),
      suspend ? 'Membership suspended.' : 'Membership activated.');
  }

  function removeUser(user) {
    if (!canRemove || !window.confirm('Remove ' + user.email + ' from this workspace only?')) return;
    return updateMember(user, () => usersService.removeUser(user.id, slug), 'Membership removed.');
  }

  const filtered = Boolean(search || statusFilter);
  const settled = status === 'ready' && search === searchInput.trim();
  function clearFilters() {
    setSearchInput('');
    setSearch('');
    setStatusFilter('');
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
          <button type="button" className="btn btn--primary" onClick={() => setDialogOpen(true)}>
            <Icon name="plus" size={16} />
            Invite user
          </button>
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
          {Boolean(searchInput || statusFilter || search) && (
            <button type="button" className="btn" onClick={clearFilters}>Clear filters</button>
          )}
          <span className="table-toolbar__meta" role="status" aria-atomic="true">
            {settled && data ? memberCount + (memberCount === 1 ? ' member' : ' members') : ''}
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
                      <th scope="col">User</th>
                      <th scope="col">Role</th>
                      <th scope="col">Status</th>
                      <th scope="col">Last active</th>
                      <th scope="col" className="table__actions">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.users.items.map((user) => (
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
                          <span className={`badge ${STATUS_BADGE[user.status] || ''}`}>
                            <span className="badge__dot" aria-hidden="true" />
                            {user.status}
                          </span>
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
                              onClick={() => removeUser(user)}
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
