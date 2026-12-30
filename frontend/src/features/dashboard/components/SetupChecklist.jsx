import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../../components/Icon.jsx';
import { useAssist } from '../../assist/AssistContext.jsx';

const CHECKLIST_VERSION = 1;

function keyFor(slug, mode, userKey) {
  const tenant = String(slug || 'workspace').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'workspace';
  const account =
    String(userKey || 'anonymous').replace(/[^a-zA-Z0-9._@-]/g, '').slice(0, 80) || 'anonymous';
  const safeMode = mode === 'live' ? 'live' : 'demo';
  return `tenantos.onboarding.v${CHECKLIST_VERSION}.${safeMode}.${tenant}.${account}`;
}

function legacyKeyFor(slug) {
  return `tenantos.onboarding.${slug || 'workspace'}`;
}

function normalizeState(parsed) {
  const done = {};
  if (parsed && parsed.done && typeof parsed.done === 'object' && !Array.isArray(parsed.done)) {
    for (const [key, value] of Object.entries(parsed.done)) {
      if (/^[a-z0-9:_-]{1,40}$/i.test(key)) done[key] = Boolean(value);
    }
  }
  return { done, dismissed: Boolean(parsed?.dismissed) };
}

function readState(slug, mode, userKey, storage) {
  if (!storage) return { done: {}, dismissed: false };
  try {
    const key = keyFor(slug, mode, userKey);
    const raw = storage.getItem(key);
    if (raw) return normalizeState(JSON.parse(raw));
    // Demo mode migrates the Phase 2.5 tenant-only checklist once.
    if (mode !== 'live') {
      const legacyRaw = storage.getItem(legacyKeyFor(slug));
      if (legacyRaw) {
        const migrated = normalizeState(JSON.parse(legacyRaw));
        try {
          storage.setItem(key, JSON.stringify(migrated));
          storage.removeItem(legacyKeyFor(slug));
        } catch {
          /* keep migrated progress for this page view */
        }
        return migrated;
      }
    }
  } catch {
    /* corrupted storage falls back to defaults */
  }
  return { done: {}, dismissed: false };
}

function browserStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

/** Optional workspace setup guide. Progress stays in this browser only. */
export default function SetupChecklist({
  slug,
  tasks = [],
  tenantSearch = '',
  mode = 'demo',
  userKey = 'anonymous',
}) {
  const assist = useAssist();
  const [state, setState] = useState(() => readState(slug, mode, userKey, browserStorage()));

  useEffect(() => {
    setState(readState(slug, mode, userKey, browserStorage()));
  }, [slug, mode, userKey]);

  const persist = useCallback(
    (next) => {
      setState(next);
      try {
        browserStorage()?.setItem(keyFor(slug, mode, userKey), JSON.stringify(next));
      } catch {
        /* storage blocked: the checklist still works for this page view */
      }
    },
    [slug, mode, userKey]
  );

  if (!slug || !tasks.length || state.dismissed) return null;

  const doneCount = tasks.filter((task) => state.done[task.id]).length;

  function toggle(task) {
    persist({ ...state, done: { ...state.done, [task.id]: !state.done[task.id] } });
  }

  function reset() {
    persist({ ...state, done: {} });
  }

  function dismiss() {
    persist({ ...state, dismissed: true });
  }

  return (
    <section
      className="card setup-checklist"
      aria-labelledby="setup-checklist-title"
      data-scroll-reveal="right"
      data-spotlight-section=""
    >
      <div className="setup-checklist__head">
        <div>
          <div className="eyebrow">Get started</div>
          <h3 id="setup-checklist-title" className="setup-checklist__title">
            Workspace launch checklist
          </h3>
          <p className="setup-checklist__subtitle">
            Set up the essentials for your team. This guide is local to this browser.
          </p>
        </div>
        <span className="setup-checklist__progress" role="status" aria-live="polite">
          {doneCount} of {tasks.length} done
        </span>
      </div>

      <ul className="setup-list">
        {tasks.map((task, index) => {
          const done = Boolean(state.done[task.id]);
          return (
            <li
              key={task.id}
              className={`setup-item${done ? ' is-done' : ''}`}
              data-scroll-reveal="item"
              style={{ '--reveal-index': Math.min(index, 6) }}
            >
              <input
                type="checkbox"
                checked={done}
                onChange={() => toggle(task)}
                aria-label={`Mark ${task.label} ${done ? 'not done' : 'done'}`}
              />
              <span className="setup-item__copy">
                <span className="setup-item__label">{task.label}</span>
                <span className="setup-item__desc">{task.description}</span>
              </span>
              <Link
                className="setup-item__link"
                to={{ pathname: task.to, search: tenantSearch }}
                aria-label={`Open ${task.label}`}
              >
                Open
                <Icon name="chevronRight" size={12} />
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="setup-checklist__foot">
        <span className="setup-checklist__note">
          Saved in this browser only. Checklist ticks are local reminders, not server confirmation.
        </span>
        <div className="setup-checklist__actions">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => assist.startTour()}
          >
            <Icon name="play" size={13} />
            Start guided tour
          </button>
          {doneCount > 0 ? (
            <button type="button" className="btn btn--ghost btn--sm" onClick={reset}>
              Reset progress
            </button>
          ) : null}
          <button type="button" className="btn btn--ghost btn--sm" onClick={dismiss}>
            Hide checklist
          </button>
        </div>
      </div>
    </section>
  );
}
