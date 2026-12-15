import { useCallback, useEffect, useState } from 'react';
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

  const loader = useCallback(async () => {
    const [users, roles] = await Promise.all([
      usersService.getUsers({ search, status: statusFilter, tenantSlug: slug }),
      rolesService.getRoles(slug),
    ]);
    return { users, roles };
  }, [slug, search, statusFilter]);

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

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <h2 className="page__title">Users</h2>
          <p className="page__subtitle">Invite people and give each one a role.</p>
        </div>
        {canInvite ? (
          <button type="button" className="btn btn--primary" onClick={() => setDialogOpen(true)}>
            Invite user
          </button>
        ) : null}
      </div>

      <div className="row">
        <input
          type="search"
          placeholder="Search name or email"
          aria-label="Search users"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          style={{ maxWidth: 280 }}
        />
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          style={{ maxWidth: 180 }}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="invited">Invited</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {rowError ? (
        <div className="alert" role="alert">
          {rowError}
        </div>
      ) : null}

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
          <div className="card" style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Last active</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.users.items.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{user.name}</div>
                      <div className="muted">{user.email}</div>
                    </td>
                    <td>
                      {canAssign ? (
                        <select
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
                    <td>
                      <span className={`badge ${STATUS_BADGE[user.status] || ''}`}>{user.status}</span>
                    </td>
                    <td className="muted">{user.lastActiveAt ? formatDate(user.lastActiveAt) : 'Never'}</td>
                    <td>
                      {canRemove ? (
                        <button
                          type="button"
                          className="btn btn--danger"
                          disabled={busyId === user.id}
                          onClick={() => removeUser(user)}
                        >
                          Remove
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
