import React, { useId } from 'react';

/** One associated description, with validation errors taking precedence over the hint. */
export function TextField({ id, label, hint, error, ...input }) {
  const generated = useId();
  const field = id || generated;
  const note = field + '-note';
  return (
    <div className="field">
      <label className="field__label" htmlFor={field}>{label}</label>
      <input {...input} id={field} aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? note : undefined} />
      {(error || hint) && (
        <span id={note} className={error ? 'field__error' : 'field__hint'}>{error || hint}</span>
      )}
    </div>
  );
}

/** Only errors interrupt. Important actions keep their own persistent field feedback. */
export function Alert({ tone = 'info', title, children }) {
  const error = tone === 'error';
  const variant = ['info', 'warning'].includes(tone) ? ' notice--' + tone : '';
  return (
    <div className={error ? 'alert' : 'notice' + variant} role={error ? 'alert' : 'status'}>
      <div>{title && <strong>{title} </strong>}{children}</div>
    </div>
  );
}
