import { Button } from './Primitives.jsx';
import { useId, useLayoutEffect, useRef } from 'react';

/**
 * Mount to open. The owner unmounts on either callback. The native dialog
 * contains focus, starts on Cancel and returns focus to the invoking control.
 * @param {{title: string, action: string, children: import('react').ReactNode,
 *   onCancel: () => void, onConfirm: () => void}} props
 */
export default function ConfirmDialog({ title, children, action, onCancel, onConfirm }) {
  const ref = useRef(null);
  const id = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} className="confirm-dialog" aria-labelledby={id}
      aria-describedby={id + '-detail'} onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}>
      <h2 id={id}>{title}</h2>
      <div id={id + '-detail'}>{children}</div>
      <div className="confirm-dialog__actions">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button variant="danger" onClick={onConfirm}>{action}</Button>
      </div>
    </dialog>
  );
}
