import { useEffect, useRef } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal behaviour for a dialog: focus the primary field on open, keep Tab
 * inside the dialog, close on Escape, and return focus to the opener on close.
 * `onClose` is read through a ref so an inline handler does not re-run the effect.
 */
export default function useDialogFocus({ open, containerRef, initialFocusRef, onClose }) {
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const container = containerRef.current;
    const previous = document.activeElement;
    const firstTarget = initialFocusRef?.current || container?.querySelector(FOCUSABLE);
    let frame = null;
    const deadline = performance.now() + 500;
    function focusWhenVisible() {
      if (!firstTarget || document.activeElement !== previous) return;
      if (getComputedStyle(firstTarget).visibility === 'hidden' && performance.now() < deadline) {
        frame = requestAnimationFrame(focusWhenVisible);
      } else {
        firstTarget.focus();
      }
    }
    focusWhenVisible();

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current?.();
        return;
      }
      if (event.key !== 'Tab' || !container) return;

      const items = Array.from(container.querySelectorAll(FOCUSABLE)).filter(
        (element) => !element.disabled && getComputedStyle(element).display !== 'none'
      );
      if (items.length === 0) return;

      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown, true);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [open, containerRef, initialFocusRef]);
}
