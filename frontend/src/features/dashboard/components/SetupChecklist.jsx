import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../../components/Icon.jsx';

function keyFor(slug) {
  return `tenantos.onboarding.${slug || 'workspace'}`;
}

function readState(slug) {
  try {
    const raw = localStorage.getItem(keyFor(slug));
    const parsed = raw ? JSON.parse(raw) : null;
    return {
      done: parsed && parsed.done && typeof parsed.done === 'object' ? parsed.done : {},
      dismissed: Boolean(parsed?.dismissed),
    };
  } catch {
    return { done: {}, dismissed: false };
  }
}

/** Optional workspace setup guide. Progress stays in this browser only. */
export default function SetupChecklist({ slug, tasks = [], tenantSearch = '' }) {
  const [state, setState] = useState(() => readState(slug));

  useEffect(() => {
    setState(readState(slug));
  }, [slug]);

  const persist = useCallback((next) => {
    setState(next);
    try {
      localStorage.setItem(keyFor(slug), JSON.stringify(next));
    } catch {
      /* storage blocked: the checklist still works for this page view */
    }
  }, [slug]);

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
    <section className="card setup-checklist" aria-labelledby="setup-checklist-title">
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
        {tasks.map((task) => {
          const done = Boolean(state.done[task.id]);
          return (
            <li key={task.id} className={`setup-item${done ? ' is-done' : ''}`}>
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
        <span className="setup-checklist__note">Saved in this browser only.</span>
        <div className="setup-checklist__actions">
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
