import { useEffect, useState } from 'react';
import { useTenant } from '../../../hooks/useTenant.js';
import { usersService } from '../services/users.service.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function InviteUserDialog({ open, roles, onClose, onInvited }) {
  const { slug, baseDomain } = useTenant();
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('');
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmail('');
    setError(null);
    setFieldErrors({});
    setRoleId(roles?.[0]?.id || '');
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
    const nextFieldErrors = {};
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanEmail)) nextFieldErrors.email = 'Enter a valid email address.';
    if (!roleId) nextFieldErrors.roleId = 'Pick a role.';
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length) {
      setError('Check the form fields.');
      return;
    }

    setSaving(true);
    try {
      const { user } = await usersService.inviteUser({ email: cleanEmail, roleId, tenantSlug: slug });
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
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="invite-title">
        <div className="modal__header">
          <h3 id="invite-title" className="modal__title">
            Invite a teammate
          </h3>
          <button type="button" className="btn btn--ghost" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        {error ? (
          <div className="alert" role="alert">
            {error}
          </div>
        ) : null}

        <form onSubmit={onSubmit} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="invite-email">
              Email
            </label>
            <input
              id="invite-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={`name@${slug}.${baseDomain}`}
              aria-invalid={Boolean(fieldErrors.email)}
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
