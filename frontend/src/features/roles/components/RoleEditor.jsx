import { useEffect, useState } from 'react';
import PermissionSelector from '../../permissions/components/PermissionSelector.jsx';

/**
 * Create/edit form for a role. `role` is null when creating.
 * System roles keep their name and cannot be deleted; their permissions stay editable.
 */
export default function RoleEditor({ role, groups, canEdit = true, saving = false, onSave, onDelete }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    setName(role?.name || '');
    setDescription(role?.description || '');
    setSelected(role?.permissions || []);
    setError(null);
  }, [role]);

  const isNew = !role;
  const isSystem = Boolean(role?.isSystem);

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Enter a role name.');
      return;
    }
    try {
      await onSave({ name: name.trim(), description: description.trim(), permissions: selected });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form className="card" onSubmit={onSubmit} aria-labelledby="role-editor-title">
      <h3 id="role-editor-title" className="card__title">
        {isNew ? 'Create custom role' : `Edit role: ${role.name}`}
      </h3>

      {isSystem ? (
        <p className="muted" style={{ marginBottom: 'var(--space-4)' }}>
          System role. The name is fixed and the role cannot be deleted. You can change its permissions.
        </p>
      ) : null}

      {error ? (
        <div className="alert" role="alert">
          {error}
        </div>
      ) : null}

      <div className="field">
        <label className="field__label" htmlFor="role-name">
          Name
        </label>
        <input
          id="role-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={!canEdit || isSystem}
          required
        />
      </div>

      <div className="field">
        <label className="field__label" htmlFor="role-description">
          Description
        </label>
        <input
          id="role-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          disabled={!canEdit}
        />
      </div>

      <PermissionSelector
        groups={groups}
        value={selected}
        onChange={setSelected}
        disabled={!canEdit}
      />

      {canEdit ? (
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="muted">{selected.length} permissions selected</span>
          <div className="row">
            {!isNew && onDelete && !isSystem ? (
              <button type="button" className="btn btn--danger" onClick={onDelete} disabled={saving}>
                Delete role
              </button>
            ) : null}
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? 'Saving…' : isNew ? 'Create role' : 'Save changes'}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
