import React, { forwardRef } from 'react';

const intents = { primary: 'btn--primary', secondary: '', danger: 'btn--danger', ghost: 'btn--ghost' };
const tones = { neutral: 'neutral', success: 'active', warning: 'pending', danger: 'danger', info: 'brand' };

/**
 * Native activation and disabled behavior. Icon-only callers must supply an accessible name.
 * @type {React.ForwardRefExoticComponent<React.ButtonHTMLAttributes<HTMLButtonElement> &
 * {variant?: keyof typeof intents} & React.RefAttributes<HTMLButtonElement>>}
 */
export const Button = forwardRef(function Button({
  variant = 'primary', className, type = 'button', ...props
}, ref) {
  const intent = Object.hasOwn(intents, variant) ? intents[variant] : intents.secondary;
  return <button ref={ref} type={type} className={['btn', intent, className].filter(Boolean).join(' ')} {...props} />;
});

/** @param {{tone?: keyof typeof tones, children: React.ReactNode, dot?: boolean}} props */
export function Badge({ tone = 'neutral', children, dot = false }) {
  const name = Object.hasOwn(tones, tone) ? tones[tone] : tones.neutral;
  return (
    <span className={'badge badge--' + name}>
      {dot && <span className="badge__dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
