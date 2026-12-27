import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Icon from '../../components/Icon.jsx';
import { useAuthContext } from '../../contexts/AuthContext.jsx';
import { useTenant } from '../../hooks/useTenant.js';
import { useAssist } from '../assist/AssistContext.jsx';
import {
  contextualHelpTopics,
  searchHelpTopics,
  searchShortcuts,
} from './helpTopics.js';

/** Searchable local help centre. Content comes from implemented features only. */
export default function HelpCentre({ onClose }) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const titleId = useId();
  const { pathname } = useLocation();
  const { can } = useAuthContext();
  const { usingMocks } = useTenant();
  const { restartTour } = useAssist();
  const [query, setQuery] = useState('');

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
    return () => {
      if (dialog && dialog.open && typeof dialog.close === 'function') dialog.close();
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const contextual = useMemo(
    () => contextualHelpTopics(pathname, { can }),
    [pathname, can]
  );
  const results = useMemo(() => searchHelpTopics(query, { can }), [query, can]);
  const shortcuts = useMemo(() => searchShortcuts(query), [query]);
  const contextualIds = new Set(contextual.map((topic) => topic.id));
  const topics = query
    ? results
    : results.filter((topic) => !contextualIds.has(topic.id));
  const trimmed = query.trim();
  const noMatches = Boolean(trimmed) && !topics.length && !shortcuts.length;

  function clearSearch() {
    setQuery('');
    inputRef.current?.focus();
  }

  return (
    <dialog
      ref={dialogRef}
      className="assist-dialog help-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
    >
      <div className="assist-dialog__head">
        <div>
          <div className="eyebrow">Workspace help</div>
          <h2 id={titleId} className="assist-dialog__title">
            Help centre
          </h2>
          <p className="assist-dialog__subtitle">
            Local guidance built from the pages and permissions in this workspace.
          </p>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label="Close help centre"
        >
          <Icon name="x" size={17} />
        </button>
      </div>

      <div className="assist-search">
        <Icon name="search" size={16} className="assist-search__icon" />
        <input
          ref={inputRef}
          type="search"
          aria-label="Search help topics"
          placeholder="Search help topics"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query ? (
          <button type="button" className="btn btn--ghost btn--sm" onClick={clearSearch}>
            Clear
          </button>
        ) : null}
      </div>

      <div className="assist-dialog__body">
        {noMatches ? (
          <div className="state">
            <span className="state__icon state__icon--muted" aria-hidden="true">
              <Icon name="search" size={20} />
            </span>
            <strong className="state__title">No help topics match “{trimmed}”</strong>
            <span className="state__text">Try a different word, or clear the search.</span>
            <button type="button" className="btn btn--sm" onClick={clearSearch}>
              Clear search
            </button>
          </div>
        ) : null}

        {!trimmed && contextual.length ? (
          <section className="help-section" aria-labelledby="help-context-title">
            <h3 id="help-context-title" className="help-section__title">
              On this page
            </h3>
            <ul className="help-topic-list">
              {contextual.map((topic) => (
                <li key={topic.id} className="help-topic">
                  <h4 className="help-topic__title">{topic.title}</h4>
                  <p className="help-topic__body">{topic.body}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {topics.length ? (
          <section className="help-section" aria-labelledby="help-topics-title">
            <h3 id="help-topics-title" className="help-section__title">
              {trimmed ? 'Search results' : 'Help topics'}
            </h3>
            <ul className="help-topic-list">
              {topics.map((topic) => (
                <li key={topic.id} className="help-topic">
                  <div className="help-topic__meta">{topic.section}</div>
                  <h4 className="help-topic__title">{topic.title}</h4>
                  <p className="help-topic__body">{topic.body}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {shortcuts.length ? (
          <section className="help-section" aria-labelledby="help-shortcuts-title">
            <h3 id="help-shortcuts-title" className="help-section__title">
              Keyboard shortcuts
            </h3>
            <dl className="shortcut-list">
              {shortcuts.map((item) => (
                <div key={item.keys} className="shortcut-row">
                  <dt>
                    <kbd>{item.keys}</kbd>
                  </dt>
                  <dd>{item.action}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
      </div>

      <div className="assist-dialog__foot">
        <p className="assist-note">
          {usingMocks
            ? 'Demo mode: local demo data is labelled. No server notification feed is connected.'
            : 'Live mode: only confirmed backend data is shown.'}
        </p>
        <div className="assist-dialog__actions">
          <button type="button" className="btn btn--sm" onClick={restartTour}>
            <Icon name="play" size={14} />
            Restart guided tour
          </button>
          <button type="button" className="btn btn--primary btn--sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
