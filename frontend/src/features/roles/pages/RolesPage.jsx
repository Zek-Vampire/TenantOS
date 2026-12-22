import { useCallback, useEffect, useState } from 'react';
import Icon from '../../../components/Icon.jsx';
import RoleEditor from '../components/RoleEditor.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useToast } from '../../../components/ToastProvider.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { permissionsService } from '../../permissions/services/permissions.service.js';
import { rolesService } from '../services/roles.service.js';

const NEW_ROLE = 'new';

export default function RolesPage() {
  const { slug, featureFlags, usingMocks } = useTenant();
  const toast = useToast();
  const canManage = usePermission('roles.manage') && usingMocks && featureFlags?.custom_roles !== false;
  const [selectedId, setSelectedId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const loader = useCallback(
    async (signal) => {
      const [roles, permissions] = await Promise.all([
        rolesService.getRoles(slug, { signal }),
        permissionsService.getPermissions(slug, { signal }),
      ]);
      return { roles, permissions };
    },
    [slug]
  );

  const { data, status, error, reload } = useApiResource(loader, [slug]);

  useEffect(() => {
    if (!data) return;
    setSelectedId((current) => {
      if (current === NEW_ROLE) return current;
      const exists = data.roles.items.some((role) => role.id === current);
      return exists ? current : data.roles.items[0]?.id || null;
    });
  }, [data]);

  const selectedRole = data?.roles.items.find((role) => role.id === selectedId) || null;
  const editingNew = selectedId === NEW_ROLE;

  async function saveRole(values) {
    if (!canManage || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      if (editingNew) {
        const { role } = await rolesService.createRole({ ...values, tenantSlug: slug });
        setSelectedId(role.id);
        setNotice({ type: 'ok', message: `Role "${role.name}" created.` });
        toast.notify(`Role "${role.name}" created.`);
      } else {
        await rolesService.updateRole(selectedRole.id, values, slug);
        setNotice({ type: 'ok', message: 'Role saved.' });
        toast.notify(`Changes to "${values.name}" saved.`);
      }
      reload();
    } finally {
      setSaving(false);
    }
  }

  async function deleteRole() {
    if (saving || !canManage || !selectedRole || selectedRole.isSystem) return;
    if (!window.confirm(`Delete the role "${selectedRole.name}"?`)) return;
    setSaving(true);
    setNotice(null);
    try {
      await rolesService.deleteRole(selectedRole.id, slug);
      setSelectedId(null);
      setNotice({ type: 'ok', message: `Role "${selectedRole.name}" deleted.` });
      toast.notify(`Role "${selectedRole.name}" deleted.`);
      reload();
    } catch (err) {
      setNotice({ type: 'error', message: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="eyebrow">Access control</div>
          {usingMocks && <span className="badge">Demo roles</span>}
          <h2 className="page__title">Roles &amp; permissions</h2>
          <p className="page__subtitle">
            A role is a named set of permissions. Each member gets one role.
          </p>
        </div>
        {canManage && !editingNew ? (
          <button type="button" className="btn btn--primary" onClick={() => setSelectedId(NEW_ROLE)}>
            <Icon name="plus" size={16} />
            Create custom role
          </button>
        ) : null}
      </div>

      {notice ? (
        <div
          className={notice.type === 'error' ? 'alert' : 'notice'}
          role={notice.type === 'error' ? 'alert' : undefined}
        >
          <Icon name={notice.type === 'error' ? 'alertCircle' : 'checkCircle'} size={16} />
          <span>{notice.message}</span>
        </div>
      ) : null}

      <StateFeedback
        status={status}
        error={error}
        onRetry={reload}
        skeleton
        isEmpty={Boolean(data) && data.roles.items.length === 0}
        emptyTitle="No roles yet"
        loadingLabel="Loading roles…"
      >
        {data ? (
          <div className="split">
            <nav className="card role-list" aria-label="Roles">
              <div className="role-list__head">
                <span className="role-list__title">Roles</span>
                <span className="badge">{data.roles.items.length}</span>
              </div>
              {data.roles.items.map((role) => (
                <button
                  key={role.id}
                  type="button"
                  disabled={saving}
                  onClick={() => setSelectedId(role.id)}
                  aria-pressed={role.id === selectedId}
                  className={`role-list__item${role.id === selectedId ? ' is-active' : ''}`}
                >
                  <span className="role-list__name">
                    <span className="role-list__icon" aria-hidden="true">
                      <Icon name={role.isSystem ? 'lock' : 'key'} size={14} />
                    </span>
                    <span className="role-list__label">{role.name}</span>
                    {role.isSystem ? <span className="badge">system</span> : null}
                  </span>
                  <span className="muted role-list__meta">
                    {role.permissions.length} permissions · {role.memberCount} members
                  </span>
                </button>
              ))}
              {editingNew ? (
                <div className="role-list__item is-active" aria-current="true">
                  <span className="role-list__name">
                    <span className="role-list__icon" aria-hidden="true">
                      <Icon name="plus" size={14} />
                    </span>
                    <span className="role-list__label">New role</span>
                  </span>
                  <span className="muted role-list__meta">Not saved yet</span>
                </div>
              ) : null}
            </nav>

            {editingNew || selectedRole ? (
              <RoleEditor
                key={editingNew ? NEW_ROLE : selectedRole.id}
                role={editingNew ? null : selectedRole}
                groups={data.permissions.groups}
                canEdit={canManage}
                saving={saving}
                onSave={saveRole}
                onDelete={deleteRole}
                onCancel={() => {
                  setSelectedId(data.roles.items[0]?.id || null);
                  setNotice(null);
                }}
              />
            ) : (
              <div className="state">Select a role.</div>
            )}
          </div>
        ) : null}
      </StateFeedback>
    </div>
  );
}
