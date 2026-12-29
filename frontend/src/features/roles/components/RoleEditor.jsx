import { useEffect, useState, useRef } from 'react';
import Icon from '../../../components/Icon.jsx';
import PermissionSelector from '../../permissions/components/PermissionSelector.jsx';
import ConfirmDialog from '../../../components/ConfirmDialog.jsx';
import { TextField } from '../../../components/FieldFeedback.jsx';
import { keyError, nameError, protectedRole, roleMessage, validRevision } from '../rolePolicy.js';

export default function RoleEditor({
  role: initialRole,
  groups,
  canEdit: permitted = false,
  canGrant = permitted,
  onReload,
  saving = false,
  onSave,
  onDelete,
  onCancel,
}) {
  const [latest, setLatest] = useState(null);
  // A conflict snapshot is only newer until the parent refreshes after a save.
  const role = latest && latest.id === initialRole?.id && latest.revision > initialRole.revision
    ? latest : initialRole;
  const [key, setKey] = useState('');
  const [conflict, setConflict] = useState(false);
  const [review, setReview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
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
  }, [initialRole]);

  const isNew = !role;
  const isSystem = protectedRole(role);
  const locked = isSystem || role?.isActive === false || (role?.id && !validRevision(role.revision));
  const canEdit = permitted && !locked;
  const canDelete = onDelete && !locked && !isNew;
  const frozen = pending || saving || conflict || review;
  const invalidName = invalid && nameError(name);
  const invalidKey = invalid && isNew && keyError(key);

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
    setInvalid(false);
    setReview(false);
    setError(null);
    if (isNew) {
      onCancel?.();
      return;
    }
    setName(role?.name || '');
    setDescription(role?.description || '');
    setSelected(role?.permissions || []);
  }

  async function loadLatest() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const fresh = await onReload();
      // Reapply only explicit edits. Preserve unrelated concurrent changes.
      const grants = new Set(fresh.permissions);
      for (const change of changes) {
        if (change.granted) grants.add(change.key);
        else grants.delete(change.key);
      }
      if (name === role.name) setName(fresh.name);
      if (description === role.description) setDescription(fresh.description);
      setSelected([...grants]);
      setLatest(fresh);
      setConflict(false);
      setReview(true);
    } catch (err) {
      setError(roleMessage(err));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function submit(deleting = false) {
    if (busy.current || frozen || (deleting ? !canDelete : !canEdit)) return;
    setError(null);
    if (!deleting) {
      setInvalid(true);
      if (nameError(name)) return nameRef.current?.focus();
      if (isNew && keyError(key)) return document.getElementById('role-key')?.focus();
    }
    busy.current = true;
    setPending(true);
    let partial = false;
    try {
      const metadata = { name: name.trim(), description: description.trim() };
      if (deleting) await onDelete(role);
      else await onSave(isNew ? { ...metadata, key } : { ...metadata, permissions: selected }, role);
    } catch (err) {
      partial = Boolean(err.confirmed?.length);
      const done = partial ? 'Confirmed changes: ' + err.confirmed.map(step =>
        step.command + ' (revision ' + step.revision + ')').join(', ') + '. ' : '';
      setError(done + roleMessage(err));
      setConflict(partial || err.code === 'ROLE_REVISION_CONFLICT');
    } finally {
      busy.current = false;
      setPending(false);
    }
    if (partial && onReload) await loadLatest();
  }

  return (
    <form
      className="card role-editor"
      data-scroll-reveal="right"
      noValidate
      onSubmit={event => { event.preventDefault(); submit(); }}
      aria-labelledby="role-editor-title"
    >
      <div className="role-editor__head">
        <div>
          <h3 id="role-editor-title" className="card__title">
            {isNew ? 'Create custom role' : canEdit ? `Edit role: ${role.name}` : role.name}
          </h3>
          <p className="card__subtitle">
            {isNew
              ? 'Create the role first. It starts without permissions.'
              : [role.key, role.id, role.isActive === false ? 'Inactive' : 'Active', 'Revision ' + role.revision].join(' · ')}
          </p>
        </div>
        <span className={`badge ${isSystem ? 'badge--neutral' : 'badge--brand'}`}>
          {isNew ? 'New role' : isSystem ? 'System role' : 'Custom role'}
        </span>
      </div>

      {isSystem ? (
        <p className="role-editor__hint">
          <Icon name="lock" size={14} />
          System roles are protected. Their definitions are read-only.
        </p>
      ) : null}

      {!canEdit && !isSystem ? (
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

      {conflict && onReload && <button type="button" className="btn" disabled={pending} onClick={loadLatest}>Load latest role</button>}
      {review && <div className="notice role-review" role="status">
        <div>Latest saved role · {role.name} · {role.description || 'No description'} · {role.permissions.join(', ') || 'No grants'}
          <p>Compare these values with the draft below before retrying.</p>
          <button type="button" className="btn" onClick={() => { setReview(false); setError(null); }}>I reviewed the changes</button>
        </div>
      </div>}
      <div className="form-grid">
        {isNew && <TextField id="role-key" label="Role key" value={key} required disabled={frozen || !canEdit}
          hint="Permanent identifier, for example support_agent." error={invalidKey}
          onChange={event => setKey(event.target.value)} />}
        <div className="field">
          <label className="field__label" htmlFor="role-name">
            Name
          </label>
          <input
            id="role-name"
            ref={nameRef}
            aria-describedby={invalidName ? 'role-name-error' : undefined}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            disabled={frozen || !canEdit || isSystem}
            aria-invalid={Boolean(invalidName)}
            required
          />
          {invalidName && <span id="role-name-error" className="field__error">{invalidName}</span>}
        </div>

        <div className="field">
          <label className="field__label" htmlFor="role-description">
            Description
          </label>
          <input
            id="role-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={frozen || !canEdit}
            placeholder="What is this role for?"
          />
        </div>
      </div>

      {!isNew && <div className="role-editor__section">
        <div className="role-editor__section-head">
          <div>
            <h4 className="role-editor__section-title">Permissions</h4>
            <p className="card__subtitle">{canEdit && canGrant ? 'Choose what members with this role can see and change.' : 'Review what members with this role can see and change.'}</p>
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
          disabled={frozen || !canEdit || !canGrant}
        />
      </div>}

      {canEdit || canDelete ? (
        <div className="role-editor__footer">
          <span className="muted role-editor__count">{selected.length} permissions selected</span>
          <div className="role-editor__actions">
            {canDelete ? (
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => setConfirm(true)}
                disabled={frozen}
              >
                <Icon name="trash" size={15} />
                Delete role
              </button>
            ) : null}
            {canEdit && <><button type="button" className="btn" onClick={resetForm} disabled={frozen}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={frozen}>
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
            </button></>}
          </div>
        </div>
      ) : null}
      {confirm && <ConfirmDialog title="Delete custom role?" action="Delete role"
        onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); submit(true); }}>
        Delete {role.name}? Its key will remain reserved.
      </ConfirmDialog>}
    </form>
  );
}
