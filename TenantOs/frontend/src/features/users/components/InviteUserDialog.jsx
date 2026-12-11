import { useEffect, useState } from 'react';
import { useTenant } from '../../../hooks/useTenant.js';
import { usersService } from '../services/users.service.js';

export default function InviteUserDialog({ open, roles, onClose, onInvited }) {
  const { slug } = useTenant();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState(roles?.[0]?.id || '');
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRoleId((current) => current || roles?.[0]?.id || '');
  }, [open, roles]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setSaving(true);
    try {
      const { user } = await usersService.invite({ name: name.trim(), email: email.trim(), roleId, tenantSlug: slug });
      setName('');
      setEmail('');
      setRoleId(roles?.[0]?.id || '');
      onInvited?.(user);
      onClose();
    } catch (err) {
      setError(err.message);
      setFieldErrors(err.fieldErrors || {});
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="invite-title">
        <div className="modal__header">
          <h3 id="invite-title" style={{ fontSize: 16 }}>
            Invite a teammate
          </h3>
          <button type="button" className="btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        {error ? <div className="alert" role="alert">{error}</div> : null}

        <form onSubmit={onSubmit} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="invite-name">
              Name (optional)
            </label>
            <input id="invite-name" value={name} onChange={(event) => setName(event.target.value)} />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="invite-email">
              Email
            </label>
            <input
              id="invite-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={`name@${slug}.tenantos.local`}
              required
            />
            {fieldErrors.email ? <span className="field__error">{fieldErrors.email}</span> : null}
          </div>

          <div className="field">
            <label className="field__label" htmlFor="invite-role">
              Role
            </label>
            <select id="invite-role" value={roleId} onChange={(event) => setRoleId(event.target.value)}>
              {roles?.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            {fieldErrors.roleId ? <span className="field__error">{fieldErrors.roleId}</span> : null}
          </div>

          <div className="modal__footer">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? 'Sending…' : 'Send invite'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
