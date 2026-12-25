import React, { useEffect, useId, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import './quickJump.css';

/**
 * Parent supplies only permitted pages and actions. Arrow keys move, Enter
 * selects, Escape returns focus. Search covers labels, keywords and groups.
 */
export default function QuickJump({ commands = [], onSelect, disabled = false }) {
  const dialog = useRef(null);
  const input = useRef(null);
  const uid = useId();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const normalized = query.trim().toLowerCase();
  const matches = commands.filter(({ label, keywords = '', group = '' }) =>
    `${label} ${keywords} ${group}`.toLowerCase().includes(normalized));
  const active = matches.length ? Math.min(cursor, matches.length - 1) : -1;

  function open() {
    if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
    setQuery('');
    setCursor(0);
    setIsOpen(true);
  }

  // Mount palette content only while open so closed dialog text is not in the
  // accessibility tree or in DOM text queries.
  useEffect(() => {
    if (!isOpen) return;
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    input.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (disabled) {
      if (dialog.current?.open) dialog.current.close();
      setIsOpen(false);
      return undefined;
    }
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
      if (node?.open) node.close();
    };
  }, [disabled]);

  function close() {
    if (dialog.current?.open) dialog.current.close();
    setIsOpen(false);
  }

  function select(command) {
    if (!command || disabled) return;
    close();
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
    document.getElementById(uid + next)?.scrollIntoView?.({ block: 'nearest' });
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
      <dialog className="jump-panel" ref={dialog} aria-label="Command palette"
        onClose={() => setIsOpen(false)} onCancel={() => setIsOpen(false)}>
        {isOpen ? (
          <>
            <div className="jump-search">
              <Icon name="search" size={18} className="jump-search__icon" />
              <input ref={input} role="combobox" aria-label="Search pages and actions"
                placeholder="Search pages and actions"
                aria-controls={uid} aria-expanded="true" aria-autocomplete="list"
                aria-activedescendant={active >= 0 ? uid + active : undefined}
                value={query} onKeyDown={move}
                onChange={e => { setQuery(e.target.value); setCursor(0); }} />
              <kbd className="jump-search__esc">Esc</kbd>
            </div>
            <div className="jump-results" role="listbox" aria-label="Available commands" id={uid}>
              {matches.map((command, index) => (
                <div key={command.id} role="option" id={uid + index} aria-selected={active === index}
                  className={`jump-option${active === index ? ' is-active' : ''}${command.tone === 'danger' ? ' is-danger' : ''}`}
                  onMouseEnter={() => setCursor(index)}
                  onClick={() => select(command)}>
                  <span className="jump-option__icon" aria-hidden="true">
                    <Icon name={command.icon || 'arrowRight'} size={16} />
                  </span>
                  <span className="jump-option__copy">
                    <span className="jump-option__label">{command.label}</span>
                    {command.hint ? <span className="jump-option__hint">{command.hint}</span> : null}
                  </span>
                  <span className="jump-option__group">{command.group || 'Pages'}</span>
                </div>
              ))}
            </div>
            {!matches.length && (
              <p className="jump-empty" role="status">No matching pages or actions. Try a different name.</p>
            )}
            <p className="jump-footer">
              <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
              <span><kbd>Enter</kbd> open</span>
              <span><kbd>Esc</kbd> close</span>
            </p>
          </>
        ) : null}
      </dialog>
    </>
  );
}
