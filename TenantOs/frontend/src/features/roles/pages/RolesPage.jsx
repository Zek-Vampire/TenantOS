import { useCallback, useEffect, useState } from 'react';
import RoleEditor from '../components/RoleEditor.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { permissionsService } from '../../permissions/services/permissions.service.js';
import { rolesService } from '../services/roles.service.js';

const NEW_ROLE = 'new';

export default function RolesPage() {
  const { slug } = useTenant();
  const canEdit = usePermission('roles.update') || usePermission('roles.create');
  const [selectedId, setSelectedId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const loader = useCallback(async () => {
    const [roles, permissions] = await Promise.all([rolesService.list(slug), permissionsService.list(slug)]);
    return { roles, permissions };
  }, [slug]);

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
    setSaving(true);
    setNotice(null);
    try {
      if (editingNew) {
        const { role } = await rolesService.create({ ...values, tenantSlug: slug });
        setSelectedId(role.id);
        setNotice(`Role "${role.name}" created.`);
      } else {
        await rolesService.update({ id: selectedRole.id, ...values, tenantSlug: slug });
        setNotice('Role saved.');
      }
      reload();
    } finally {
      setSaving(false);
    }
  }

  async function deleteRole() {
    if (!window.confirm(`Delete the role "${selectedRole.name}"?`)) return;
    setSaving(true);
    setNotice(null);
    try {
      await rolesService.remove({ id: selectedRole.id, tenantSlug: slug });
      setSelectedId(null);
      setNotice('Role deleted.');
      reload();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <h2 className="page__title">Roles & permissions</h2>
          <p className="page__subtitle">A role is a named set of permissions. Users get one role.</p>
        </div>
        {canEdit ? (
          <button type="button" className="btn btn--primary" onClick={() => setSelectedId(NEW_ROLE)}>
            New role
          </button>
        ) : null}
      </div>

      {notice ? <div className="card" role="status">{notice}</div> : null}

      <StateFeedback
        status={data ? 'ready' : status}
        error={error}
        onRetry={reload}
        isEmpty={Boolean(data) && data.roles.items.length === 0}
        emptyTitle="No roles yet"
        loadingLabel="Loading roles…"
      >
        {data ? (
        <div className="grid" style={{ gridTemplateColumns: 'minmax(200px, 260px) 1fr', alignItems: 'start' }}>
          <nav className="card" aria-label="Roles" style={{ display: 'grid', gap: 4, padding: 8 }}>
            {data.roles.items.map((role) => (
              <button
                key={role.id}
                type="button"
                onClick={() => setSelectedId(role.id)}
                className={`app-sidebar__link${role.id === selectedId ? ' is-active' : ''}`}
                style={{ textAlign: 'left', background: 'none', border: 0 }}
              >
                <div>{role.name}</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {role.permissions.length} permissions{role.isSystem ? ' · system' : ''}
                </div>
              </button>
            ))}
            {editingNew ? (
              <div className="app-sidebar__link is-active" aria-current="true">
                <div>New role</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  Not saved yet
                </div>
              </div>
            ) : null}
          </nav>

          {editingNew || selectedRole ? (
            <RoleEditor
              key={editingNew ? NEW_ROLE : selectedRole.id}
              role={editingNew ? null : selectedRole}
              permissions={data.permissions.items}
              canEdit={canEdit}
              saving={saving}
              onSave={saveRole}
              onDelete={deleteRole}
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
