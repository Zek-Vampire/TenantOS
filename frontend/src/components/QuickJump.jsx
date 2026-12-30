import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useOriginTransition } from '../hooks/useOriginTransition.js';
import './quickJump.css';

/**
 * Parent supplies only permitted pages and actions. Arrow keys move, Enter
 * selects, Escape returns focus. Search covers labels, keywords and groups.
 */
function readRecentIds(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

function writeRecentId(key, id) {
  try {
    const next = [id, ...readRecentIds(key).filter((item) => item !== id)].slice(0, 8);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* storage blocked */
  }
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function scoreCommand(command, query, recentIds) {
  const label = normalizeText(command.label);
  const keywords = normalizeText(command.keywords);
  const group = normalizeText(command.group);
  const keywordTokens = keywords.split(/\s+/).filter(Boolean);
  let score = 0;
  if (label === query) score = 100;
  else if (label.startsWith(query)) score = 80;
  else if (keywordTokens.includes(query)) score = 70;
  else if (label.includes(query)) score = 60;
  else if (keywords.includes(query)) score = 45;
  else if (group.includes(query)) score = 25;
  else return 0;
  if (recentIds.includes(command.id)) score += 10;
  return score;
}

export default function QuickJump({ commands = [], onSelect, disabled = false, recentKey = 'tenantos.recentCommands' }) {
  const triggerRef = useRef(null);
  const dialog = useRef(null);
  const input = useRef(null);
  const closingRef = useRef(false);
  const uid = useId();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [isEntering, setIsEntering] = useState(false);
  const { animateOpen, animateClose, cancel: cancelPortal } = useOriginTransition();
  const normalized = normalizeText(query.trim());
  const recentIds = readRecentIds(recentKey);
  const matches = normalized
    ? commands
        .map((command) => ({ command, score: scoreCommand(command, normalized, recentIds) }))
        .filter((entry) => entry.score > 0)
        .sort((left, right) => right.score - left.score)
        .map((entry) => entry.command)
    : commands;
  const active = matches.length ? Math.min(cursor, matches.length - 1) : -1;

  const finalizeClose = useCallback(() => {
    closingRef.current = false;
    const node = dialog.current;
    if (node) {
      delete node.dataset.portalClosing;
      if (node.open) node.close();
    }
    setIsOpen(false);
    setIsEntering(false);
    if (triggerRef.current && triggerRef.current.isConnected) {
      triggerRef.current.focus();
    }
  }, []);

  const closeAnimated = useCallback(() => {
    const node = dialog.current;
    if (!node?.open || closingRef.current) {
      cancelPortal();
      finalizeClose();
      return;
    }
    closingRef.current = true;
    node.dataset.portalClosing = 'true';
    const started = animateClose(triggerRef.current, node, finalizeClose);
    if (!started) finalizeClose();
  }, [animateClose, cancelPortal, finalizeClose]);

  function open() {
    if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
    closingRef.current = false;
    setQuery('');
    setCursor(0);
    setIsEntering(true);
    setIsOpen(true);
  }

  // Mount palette content only while open so closed dialog text is not in the
  // accessibility tree or in DOM text queries.
  useEffect(() => {
    if (!isOpen) return undefined;
    const node = dialog.current;
    if (node) {
      delete node.dataset.portalClosing;
      if (!node.open) node.showModal();
      animateOpen(triggerRef.current, node);
    }
    input.current?.focus();
    // Clear one-shot entrance stagger so typing never replays it.
    const timer = window.setTimeout(() => setIsEntering(false), 520);
    return () => {
      window.clearTimeout(timer);
      cancelPortal();
    };
  }, [isOpen, animateOpen, cancelPortal]);

  useEffect(() => {
    if (disabled) {
      cancelPortal();
      if (dialog.current?.open) dialog.current.close();
      setIsOpen(false);
      setIsEntering(false);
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
      cancelPortal();
      if (node?.open) node.close();
    };
  }, [disabled, cancelPortal]);

  function closeImmediate() {
    cancelPortal();
    finalizeClose();
  }

  function select(command) {
    if (!command || disabled) return;
    try {
      writeRecentId(recentKey, command.id);
    } catch {
      /* ignore storage failures */
    }
    closeImmediate();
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
      <button ref={triggerRef} className="jump-trigger" type="button" onClick={open} disabled={disabled}
        data-tour="command-search"
        aria-haspopup="dialog" aria-label="Find a page" aria-keyshortcuts="Control+K Meta+K">
        <svg width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.7" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="6" /><path d="M13 13L18 18" />
        </svg>
        <span>Find a page</span><kbd>Ctrl K</kbd>
      </button>
      <dialog className="jump-panel" ref={dialog} aria-label="Command palette"
        onClick={(event) => {
          if (event.target === dialog.current) closeAnimated();
        }}
        onClose={() => {
          closingRef.current = false;
          setIsOpen(false);
          setIsEntering(false);
          if (triggerRef.current && triggerRef.current.isConnected) {
            triggerRef.current.focus();
          }
        }}
        onCancel={(event) => {
          event.preventDefault();
          if (closingRef.current) closeImmediate();
          else closeAnimated();
        }}>
        {isOpen ? (
          <>
            <div className="jump-search">
              <Icon name="search" size={18} className="jump-search__icon" />
              <input ref={input} role="combobox" aria-label="Search pages and actions"
                placeholder="Search pages and actions"
                aria-controls={uid} aria-expanded="true" aria-autocomplete="list"
                aria-activedescendant={active >= 0 ? uid + active : undefined}
                value={query} onKeyDown={move}
                onChange={e => { setQuery(e.target.value); setCursor(0); setIsEntering(false); }} />
              <kbd className="jump-search__esc">Esc</kbd>
            </div>
            <div className={`jump-results${isEntering ? ' is-entering' : ''}`} role="listbox" aria-label="Available commands" id={uid}>
              {matches.map((command, index) => (
                <div key={command.id} role="option" id={uid + index} aria-selected={active === index}
                  className={`jump-option${active === index ? ' is-active' : ''}${command.tone === 'danger' ? ' is-danger' : ''}`}
                  style={isEntering ? { '--option-index': Math.min(index, 8) } : undefined}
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
