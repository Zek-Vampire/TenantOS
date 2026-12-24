import React, { useEffect, useId, useRef, useState } from 'react';
import './quickJump.css';

/** Parent supplies only permitted destinations. Arrow keys move, Enter selects, Escape returns focus. */
export default function QuickJump({ commands, onSelect, disabled = false }) {
  const dialog = useRef(null);
  const input = useRef(null);
  const uid = useId();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const matches = commands.filter(({ label, keywords = '' }) =>
    (label + ' ' + keywords).toLowerCase().includes(query.trim().toLowerCase()));
  const active = Math.min(cursor, matches.length - 1);

  function open() {
    if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
    setQuery('');
    setCursor(0);
    dialog.current.showModal();
    input.current.focus();
  }

  useEffect(() => {
    if (disabled) return;
    function shortcut(event) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!event.repeat) open();
      }
    }
    const node = dialog.current;
    document.addEventListener('keydown', shortcut);
    return () => {
      document.removeEventListener('keydown', shortcut);
      if (node.open) node.close();
    };
  }, [disabled]);

  function select(command) {
    if (!command || disabled) return;
    dialog.current.close();
    onSelect(command);
  }

  function move(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      select(matches[active]);
    }
    if (!matches.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const next = (active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
    setCursor(next);
    document.getElementById(uid + next)?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <>
      <button className="jump-trigger" type="button" onClick={open} disabled={disabled}
        aria-haspopup="dialog" aria-label="Find a page" aria-keyshortcuts="Control+K Meta+K">
        <svg width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.7" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="6" /><path d="M13 13L18 18" />
        </svg>
        <span>Find a page</span><kbd>Ctrl K</kbd>
      </button>
      <dialog className="jump-panel" ref={dialog} aria-label="Find a page">
        <div className="jump-search">
          <input ref={input} role="combobox" aria-label="Search pages" placeholder="Search pages"
            aria-controls={uid} aria-expanded="true" aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? uid + active : undefined}
            value={query} onKeyDown={move}
            onChange={e => { setQuery(e.target.value); setCursor(0); }} />
          <button className="btn" type="button" onClick={() => dialog.current.close()}>Close</button>
        </div>
        <div role="listbox" aria-label="Available pages" id={uid}>
          {matches.map((command, index) => (
            <div key={command.id} role="option" id={uid + index} aria-selected={active === index}
              onClick={() => select(command)}>{command.label}</div>
          ))}
        </div>
        {!matches.length && <p role="status">No matching pages. Try a different name.</p>}
        <p>↑ ↓ to move · Enter to open · Esc to close</p>
      </dialog>
    </>
  );
}
