import { useCallback, useEffect, useState } from 'react';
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
  const { slug } = useTenant();
  const toast = useToast();
  const canInvite = usePermission('users.invite');
  const canAssign = usePermission('roles.assign');
  const canRemove = usePermission('users.remove');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [rowError, setRowError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loader = useCallback(
    async (signal) => {
      const [users, roles] = await Promise.all([
        usersService.getUsers({ search, status: statusFilter, tenantSlug: slug, signal }),
        rolesService.getRoles(slug, { signal }),
      ]);
      return { users, roles };
    },
    [slug, search, statusFilter]
  );

  const { data, status, error, reload } = useApiResource(loader, [slug, search, statusFilter]);

  async function changeRole(user, roleId) {
    setRowError(null);
    setBusyId(user.id);
    try {
      await usersService.updateUserRole(user.id, roleId, slug);
      toast.notify(`Role updated for ${user.email}.`);
      reload();
    } catch (err) {
      setRowError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function removeUser(user) {
    if (!window.confirm(`Remove ${user.email} from this workspace?`)) return;
    setRowError(null);
    setBusyId(user.id);
    try {
      await usersService.removeUser(user.id, slug);
      toast.notify(`${user.email} removed from the workspace.`);
      reload();
    } catch (err) {
      setRowError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const memberCount = data?.users.items.length || 0;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="eyebrow">Team</div>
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
          {data ? (
            <span className="table-toolbar__meta">
              {memberCount} member{memberCount === 1 ? '' : 's'}
            </span>
          ) : null}
        </div>

        <div className="card__body">
          <StateFeedback
            status={data ? 'ready' : status}
            error={error}
            onRetry={reload}
            skeleton
            isEmpty={Boolean(data) && data.users.items.length === 0}
            emptyTitle="No users match these filters"
            emptyDescription="Change the search or status filter."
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
                          {canAssign ? (
                            <select
                              className="table-select"
                              aria-label={`Role for ${user.email}`}
                              value={user.roleId}
                              disabled={busyId === user.id}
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
                          {canRemove ? (
                            <button
                              type="button"
                              className="icon-btn icon-btn--danger"
                              disabled={busyId === user.id}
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
        open={dialogOpen}
        roles={data?.roles.items || []}
        onClose={() => setDialogOpen(false)}
        onInvited={(user) => {
          toast.notify(`Invitation sent to ${user?.email || 'the new teammate'}.`);
          reload();
        }}
      />
    </div>
  );
}
