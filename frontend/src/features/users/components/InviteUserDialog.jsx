import { useEffect, useRef, useState } from 'react';
import Icon from '../../../components/Icon.jsx';
import useDialogFocus from '../../../hooks/useDialogFocus.js';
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
  const containerRef = useRef(null);
  const emailRef = useRef(null);

  useDialogFocus({ open, containerRef, initialFocusRef: emailRef, onClose: saving ? undefined : onClose });

  useEffect(() => {
    if (!open) return;
    setEmail('');
    setError(null);
    setFieldErrors({});
    setRoleId(roles?.find(role => role.id === 'role-viewer')?.id || '');
  }, [open, roles]);

  useEffect(() => {
    if (open && !saving && error) {
      containerRef.current?.querySelector('[aria-invalid="true"]')?.focus();
    }
  }, [open, saving, error, fieldErrors]);

  function clearIssue(field) {
    if (!fieldErrors[field]) return;
    const next = { ...fieldErrors };
    delete next[field];
    setFieldErrors(next);
    if (!Object.keys(next).length) setError(null);
  }

  if (!open) return null;

  const selectedRole = roles?.find((role) => role.id === roleId) || null;

  async function onSubmit(event) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    const nextFieldErrors = {};
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanEmail)) nextFieldErrors.email = 'Enter a valid email address.';
    if (!selectedRole) nextFieldErrors.roleId = 'Pick a role.';
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length) {
      setError('Check the form fields.');
      return;
    }

    setSaving(true);
    try {
      const { user } = await usersService.inviteUser({ email: cleanEmail, roleId, tenantSlug: slug });
      if (!user?.id || user.email !== cleanEmail) throw new Error('Invitation was not confirmed.');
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
      onMouseDown={(event) => !saving && event.target === event.currentTarget && onClose()}
    >
      <div
        ref={containerRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-title"
        tabIndex={-1}
      >
        <div className="modal__header">
          <div className="modal__heading">
            <span className="modal__icon" aria-hidden="true">
              <Icon name="userPlus" size={20} />
            </span>
            <div>
              <h3 id="invite-title" className="modal__title">
                Invite a teammate
              </h3>
              <p className="modal__subtitle">
                Demo only. This records an invitation locally without sending email.
              </p>
            </div>
          </div>
          <button type="button" className="icon-btn" disabled={saving} onClick={onClose} aria-label="Close">
            <Icon name="x" size={18} />
          </button>
        </div>

        {error ? (
          <div className="alert" role="alert">
            <Icon name="alertCircle" size={16} />
            <span>{error}</span>
          </div>
        ) : null}

        <form onSubmit={onSubmit} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="invite-email">
              Email
            </label>
            <div className="auth-input">
              <Icon name="mail" size={16} className="auth-input__icon" />
              <input
                id="invite-email"
                ref={emailRef}
                type="email"
                value={email}
                disabled={saving}
                onChange={(event) => {
                  setEmail(event.target.value);
                  clearIssue('email');
                }}
                placeholder={`name@${slug}.${baseDomain}`}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'invite-email-error' : undefined}
                required
              />
            </div>
            {fieldErrors.email ? (
              <span className="field__error" id="invite-email-error">
                {fieldErrors.email}
              </span>
            ) : null}
          </div>

          <div className="field">
            <label className="field__label" htmlFor="invite-role">
              Role
            </label>
            <select
              id="invite-role"
              value={roleId}
              disabled={saving}
              required
              onChange={(event) => {
                setRoleId(event.target.value);
                clearIssue('roleId');
              }}
              aria-invalid={Boolean(fieldErrors.roleId)}
              aria-describedby={fieldErrors.roleId ? 'invite-role-error' : selectedRole?.description ? 'invite-role-hint' : undefined}
            >
              {roles?.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            {fieldErrors.roleId ? (
              <span className="field__error" id="invite-role-error">
                {fieldErrors.roleId}
              </span>
            ) : selectedRole?.description ? (
              <span className="field__hint" id="invite-role-hint">{selectedRole.description}</span>
            ) : null}
          </div>

          <div className="modal__footer">
            <button type="button" className="btn" disabled={saving} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? (
                <>
                  <span className="btn__spinner" aria-hidden="true" />
                  Sending…
                </>
              ) : (
                <>
                  <Icon name="mail" size={15} />
                  Record invite
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
