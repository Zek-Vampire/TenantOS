import { useCallback, useEffect, useState } from 'react';
import Icon from '../../../components/Icon.jsx';
import RoleEditor from '../components/RoleEditor.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useToast } from '../../../components/ToastProvider.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { useAuthContext } from '../../../contexts/AuthContext.jsx';
import { roleActions, protectedRole, validRevision } from '../rolePolicy.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { permissionsService } from '../../permissions/services/permissions.service.js';
import { rolesService, applyRoleDraft } from '../services/roles.service.js';

const NEW_ROLE = 'new';

export default function RolesPage() {
  const { slug, featureFlags, usingMocks } = useTenant();
  const toast = useToast();
  const { can } = useAuthContext();
  const actions = roleActions(can, usingMocks, featureFlags?.custom_roles !== false);
  const [query, search] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [saving, setSaving] = useState(false);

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

  const matches = data?.roles.items.filter(role =>
    [role.name, role.key, role.description, role.id].some(value =>
      value?.toLowerCase().includes(query.trim().toLowerCase())));
  const editable = selectedRole && !protectedRole(selectedRole) && selectedRole.isActive &&
    validRevision(selectedRole.revision);

  async function latestRole() {
    const result = await rolesService.getRoles(slug);
    const role = result.items.find(item => item.id === selectedId);
    if (!role) throw Object.assign(new Error(), { code: 'ROLE_NOT_FOUND' });
    return role;
  }

  async function saveRole(values, original) {
    if (saving) return;
    setSaving(true);
    try {
      if (editingNew && actions.create) {
        const { role } = await rolesService.createRole({ ...values, tenantSlug: slug });
        search('');
        setSelectedId(role.id);
        toast.notify('Created ' + role.name + ' without permissions.');
      } else if (editable && actions.update && original?.id === selectedId) {
        await applyRoleDraft(original, values, actions.grants ? data.permissions.items : [], slug);
        toast.notify('Changes saved for ' + values.name + '.');
      } else throw Object.assign(new Error(), { code: 'PERMISSION_DENIED' });
      reload();
    } finally {
      setSaving(false);
    }
  }

  async function deleteRole(original) {
    if (saving || !editable || !actions.delete || original.id !== selectedId) return;
    setSaving(true);
    try {
      await rolesService.deleteRole(original.id, original.revision, slug);
      setSelectedId(null);
      toast.notify('Deleted ' + original.name + '.');
      reload();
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
        {actions.create && !editingNew ? (
          <button type="button" className="btn btn--primary" disabled={saving} onClick={() => setSelectedId(NEW_ROLE)}>
            <Icon name="plus" size={16} />
            Create custom role
          </button>
        ) : null}
      </div>


      <StateFeedback
        status={status}
        error={error}
        onRetry={reload}
        skeleton
        isEmpty={!editingNew && Boolean(data) && data.roles.items.length === 0}
        emptyTitle="No roles yet"
        loadingLabel="Loading roles…"
      >
        {data ? (
          <div className="split">
            <nav className="card role-list" aria-label="Roles" data-scroll-reveal="left">
              <div className="role-list__head">
                <span className="role-list__title">Roles</span>
                <span className="badge">{data.roles.items.length}</span>
              </div>
              <div className="role-search">
                <input type="search" aria-label="Search roles" placeholder="Search roles" value={query}
                  onChange={event => search(event.target.value)} />
                {!matches.length && <p role="status">No matching roles.</p>}
              </div>
              {matches.map((role) => (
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
                    <span className="badge">{protectedRole(role) ? 'System' : 'Custom'}</span>
                  </span>
                  <span className="muted role-list__meta">
                    {role.permissions.length} permissions
                    {Number.isInteger(role.memberCount) && ' · ' + role.memberCount + ' members'}
                    {!role.isActive && ' · Inactive'}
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
                key={slug + ':' + selectedId}
                role={editingNew ? null : selectedRole}
                groups={data.permissions.groups}
                canEdit={editingNew ? actions.create : editable && actions.update}
                canGrant={Boolean(editable && actions.grants)}
                onReload={latestRole}
                saving={saving}
                onSave={saveRole}
                onDelete={editable && actions.delete ? deleteRole : undefined}
                onCancel={() => {
                  setSelectedId(data.roles.items[0]?.id || null);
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
