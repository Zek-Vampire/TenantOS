import { useEffect, useState, useRef } from 'react';
import Icon from '../../../components/Icon.jsx';
import PermissionSelector from '../../permissions/components/PermissionSelector.jsx';

/**
 * Create/edit form for a role. `role` is null when creating.
 * System roles keep their name and cannot be deleted; their permissions stay editable.
 */
export default function RoleEditor({
  role,
  groups,
  canEdit = false,
  saving = false,
  onSave,
  onDelete,
  onCancel,
}) {
  const nameRef = useRef(null);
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

  const original = role?.permissions || [];
  const changes = groups.flatMap(group => group.permissions
    .filter(permission => original.includes(permission.key) !== selected.includes(permission.key))
    .map(permission => ({
      key: permission.key,
      label: group.label + ' · ' + permission.label,
      granted: selected.includes(permission.key),
    })));
  const added = changes.filter(change => change.granted).length;

  function resetForm() {
    setError(null);
    if (isNew) {
      onCancel?.();
      return;
    }
    setName(role?.name || '');
    setDescription(role?.description || '');
    setSelected(role?.permissions || []);
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (!canEdit || saving) return;
    setError(null);
    if (!name.trim()) {
      setError('Enter a role name.');
      nameRef.current?.focus();
      return;
    }
    try {
      await onSave({ name: name.trim(), description: description.trim(), permissions: selected });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form className="card role-editor" onSubmit={onSubmit} aria-labelledby="role-editor-title">
      <div className="role-editor__head">
        <div>
          <h3 id="role-editor-title" className="card__title">
            {isNew ? 'Create custom role' : `Edit role: ${role.name}`}
          </h3>
          <p className="card__subtitle">
            {isNew
              ? 'Name the role and choose the permissions it grants.'
              : 'Update the role details and permission access.'}
          </p>
        </div>
        <span className={`badge ${isSystem ? 'badge--neutral' : 'badge--brand'}`}>
          {isNew ? 'New role' : isSystem ? 'System role' : 'Custom role'}
        </span>
      </div>

      {isSystem ? (
        <p className="role-editor__hint">
          <Icon name="lock" size={14} />
          System role. The name is fixed and the role cannot be deleted. You can change its
          permissions.
        </p>
      ) : null}

      {!canEdit ? (
        <p className="role-editor__hint">
          <Icon name="info" size={14} />
          You have read-only access to roles.
        </p>
      ) : null}

      {error ? (
        <div className="alert" id="role-editor-error" role="alert">
          <Icon name="alertCircle" size={16} />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="form-grid">
        <div className="field">
          <label className="field__label" htmlFor="role-name">
            Name
          </label>
          <input
            id="role-name"
            ref={nameRef}
            aria-describedby={error && /role name/i.test(error) ? 'role-editor-error' : undefined}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error && /role name/i.test(error)) setError(null);
            }}
            disabled={saving || !canEdit || isSystem}
            aria-invalid={Boolean(error && /role name/i.test(error))}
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
            disabled={saving || !canEdit}
            placeholder="What is this role for?"
          />
        </div>
      </div>

      <div className="role-editor__section">
        <div className="role-editor__section-head">
          <div>
            <h4 className="role-editor__section-title">Permissions</h4>
            <p className="card__subtitle">Choose what members with this role can see and change.</p>
          </div>
          <span className="badge">{selected.length} selected</span>
        </div>

        {canEdit && changes.length > 0 && (
          <details className="role-changes">
            <summary>
              Review unsaved access changes · {added} added, {changes.length - added} removed
            </summary>
            <ul>
              {changes.map(change => (
                <li key={change.key}>
                  <strong>{change.granted ? 'Grant' : 'Remove'}</strong> {change.label}
                </li>
              ))}
            </ul>
          </details>
        )}
        <PermissionSelector
          groups={groups}
          value={selected}
          onChange={setSelected}
          disabled={saving || !canEdit}
        />
      </div>

      {canEdit ? (
        <div className="role-editor__footer">
          <span className="muted role-editor__count">{selected.length} permissions selected</span>
          <div className="role-editor__actions">
            {!isNew && onDelete && !isSystem ? (
              <button
                type="button"
                className="btn btn--danger"
                onClick={onDelete}
                disabled={saving}
              >
                <Icon name="trash" size={15} />
                Delete role
              </button>
            ) : null}
            <button type="button" className="btn" onClick={resetForm} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? (
                <>
                  <span className="btn__spinner" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                <>
                  <Icon name="check" size={15} />
                  {isNew ? 'Create role' : 'Save changes'}
                </>
              )}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
