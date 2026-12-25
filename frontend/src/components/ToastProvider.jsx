import React from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';

/**
 * Lightweight toast stack for instant feedback (invites, role saves, branding,
 * feature flag toggles). Call `notify(message, { tone })` from anywhere below
 * the provider. Without a provider the default is a no-op, so pages stay safe
 * to render in isolation (tests, storybook-style previews).
 */
const ToastContext = createContext({ notify: () => {} });

let nextToastId = 0;
const DEFAULT_DURATION = 4000;

export function ToastProvider({ children, paused = false }) {
  const [toasts, setToasts] = useState([]);
  const focused = useRef(null);
  const dismiss = useCallback(id => {
    if (focused.current === id) document.getElementById('workspace-content')?.focus();
    setToasts(current => current.filter(item => item.id !== id));
  }, []);
  const notify = useCallback((message, { tone = 'success', duration = DEFAULT_DURATION } = {}) => {
    if (!message) return;
    const toast = { id: ++nextToastId, message, tone, duration };
    const protectedId = focused.current;
    setToasts(current => {
      const remove = current.length >= 4 ? current.find(item => item.id !== protectedId) : null;
      return [...current.filter(item => item !== remove), toast];
    });
  }, []);

  const value = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack">
        {toasts.map((toast) => (
          <Notification key={toast.id} suspended={paused} toast={toast} focused={focused} dismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

function Notification({ toast, focused, dismiss, suspended }) {
  const [hovered, setHovered] = useState(false);
  const [inside, setInside] = useState(false);
  const remaining = useRef(toast.duration);
  const paused = hovered || inside || suspended;

  useEffect(() => {
    if (paused) return;
    const start = Date.now();
    const timer = setTimeout(() => dismiss(toast.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - start));
    };
  }, [paused, toast.id, dismiss]);

  return (
    <div className={`toast toast--${toast.tone}${paused ? ' is-paused' : ''}`}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => { focused.current = toast.id; setInside(true); }}
      onBlur={() => { focused.current = null; setInside(false); }}>
      <span className="toast__icon" aria-hidden="true">
        <Icon name={toast.tone === 'error' ? 'alertCircle' : 'checkCircle'} size={17} />
      </span>
      <span className="toast__message" role={toast.tone === 'error' ? 'alert' : 'status'}>
        {toast.message}
      </span>
      <button type="button" className="toast__close" onClick={() => dismiss(toast.id)}
        aria-label="Dismiss notification"><Icon name="x" size={14} /></button>
      <span className="toast__progress" aria-hidden="true" style={{ animationDuration: `${toast.duration}ms` }} />
    </div>
  );
}
